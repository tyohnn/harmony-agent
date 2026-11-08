import { Schema } from "effect";

import { openThreadFromDm } from "../dm-threads";
import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";

/**
 * DM 의 시스템 도구(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * - `dm.thread`: DM 에서 파일과 도구를 오래 쓰는 일을 스레드로 맡긴다. 같은 배포 · 같은 사람 · 같은 자리의 세션을 브리프를 첫 말로 열고 곧바로
 *   돌아온다. DM 은 그동안 계속 대화한다. 스레드의 에이전트가 `thread.done` 으로 끝내면 그 차례가 끝날 때 DM 에 알림이 온다.
 *
 * ⚠ DM 세션에만 준다(`access: "dm"`). 스레드는 DM 과 청중이 같아서 더 넓은 자리에 쓰는 일이 아니라 묻지 않는다(`widens` 가 없다).
 * ⚠ 재생에서는 처리기를 다시 부르지 않는다. 녹취를 뜬 날의 스레드가 지금 장부에 다시 서면 안 된다.
 */
export const dmThread = defineTool({
    name: "dm.thread",
    description: "DM 에서 파일과 도구를 오래 쓰는 일을 스레드로 맡긴다. 같은 에이전트의 새 세션을 brief 를 첫 말로 열고 곧바로 돌아온다. 짧은 물음에는 쓰지 않고 이 대화에서 바로 답한다. 스레드가 끝나면 결과와 마지막 답이 이 DM 에 알림으로 온다.",
    input: Schema.Struct({
        title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({ description: "스레드의 한 줄 제목" }),
        brief: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)).annotate({ description: "위임장. 무엇을 왜 하는지, 끝난 모양, 참고할 파일을 적는다" }),
    }),
    access: "dm",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const opened = await openThreadFromDm(caller.sessionId, input, config);

        return opened === "missing" ? fail("DM 에서만 스레드를 열 수 있어요.") : ok({ thread: opened.id, title: input.title.trim() });
    },
});

export const DM_TOOLS: ReadonlyArray<SystemTool> = [dmThread];
