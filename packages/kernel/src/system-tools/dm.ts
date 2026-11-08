import { Schema } from "effect";

import { openThreadFromDm } from "../dm-threads";
import { fail, ok } from "./channel";
import { liveIn } from "../registry";
import { relayMark, relayOrStop } from "./relay-chain";
import { defineTool, type SystemTool } from "./registry";

/**
 * DM 의 시스템 도구(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * - `dm.thread`: DM 에서 파일과 도구를 오래 쓰는 일을 스레드로 맡긴다. 같은 배포 · 같은 사람 · 같은 자리의 세션을 브리프를 첫 말로 열고 곧바로
 *   돌아온다. DM 은 그동안 계속 대화한다. 스레드의 에이전트가 `thread.done` 으로 끝내면 그 차례가 끝날 때 DM 에 알림이 온다.
 *
 * ⚠ DM 세션에만 준다(`access: "dm"`). 스레드는 DM 과 청중이 같아서 더 넓은 자리에 쓰는 일이 아니라 묻지 않는다(`widens` 가 없다).
 * ⚠ **사람이 말한 차례에서만 연다**(보안 리뷰 2026-11-08). 스레드 끝 알림으로 시스템이 깨운 DM 차례에서 열 수 있으면 스레드 끝 → DM 깨우기 →
 *    새 스레드의 고리가 사람의 말 없이 끝없이 돈다.
 * ⚠ 브리프는 전한 말의 꼬리표(`relay`)를 달고 가서 사람의 말로 적히지 않는다. 사슬은 말 전하기와 같이 센다(`relayOrStop`).
 * ⚠ 재생에서는 처리기를 다시 부르지 않는다. 녹취를 뜬 날의 스레드가 지금 장부에 다시 서면 안 된다.
 */
export const dmThread = defineTool({
    name: "dm.thread",
    description: "DM 에서 파일과 도구를 오래 쓰는 일을 스레드로 맡긴다. 같은 에이전트의 새 세션을 brief 를 첫 말로 열고 곧바로 돌아온다. 짧은 물음에는 쓰지 않고 이 대화에서 바로 답한다. 사람이 말한 차례에서만 열 수 있다. 스레드가 끝나면 결과와 마지막 답이 이 DM 에 알림으로 온다. 결과의 스레드 번호는 화면이 쓰는 값이라 사람에게 말하지 않고 제목으로 부른다.",
    input: Schema.Struct({
        title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({ description: "스레드의 한 줄 제목" }),
        brief: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)).annotate({ description: "위임장. 무엇을 왜 하는지, 끝난 모양, 참고할 파일을 적는다" }),
    }),
    access: "dm",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        // ⚠ 도는 차례의 사건은 아직 장부에 다 오르지 않았을 수 있어 메모리의 세션을 먼저 본다
        const live = await liveIn(config, caller.sessionId);
        const events = live === undefined ? (await config.store.readEvents(caller.sessionId)).map((entry) => entry.event) : live.events.map((timed) => timed.event);
        const said = [...events].reverse().find((event) => event.kind === "user.said");

        if (said?.kind !== "user.said" || said.by === undefined)
        {
            return fail("사람이 말한 차례에서만 스레드를 열 수 있어요. 결과는 이 대화의 답으로 남겨 주세요.");
        }

        const step = await relayOrStop(caller, config);

        if (!step.ok)
        {
            return fail(step.message);
        }

        const deployment = await config.store.getInstance(config.tenantId, caller.instanceId);
        const relay = relayMark("dm.thread", { instanceId: caller.instanceId, name: deployment?.name ?? "에이전트" }, caller, step.chain);
        const opened = await openThreadFromDm(caller.sessionId, { ...input, relay }, config);

        return opened === "missing" ? fail("DM에서만 스레드를 열 수 있어요.") : ok({ thread: opened.id, title: input.title.trim() });
    },
});

export const DM_TOOLS: ReadonlyArray<SystemTool> = [dmThread];
