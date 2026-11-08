import { THREAD_RESULT_LIMIT, threadTitle } from "@os-playground/agents";
import { Schema } from "effect";

import { threadOfSession } from "../channel-context";
import { completeThreadPlan } from "../plans";
import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";

/**
 * 스레드의 시스템 도구(10c-5). 채널 스레드의 에이전트가 맡은 일을 마쳤다고 판단하면 `thread.done` 으로 결과 한두 줄을 남겨 스레드를 끝낸다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」).
 *
 * - 장부에 그 스레드를 끝남으로 적는다(`closeThread`). 스레드의 대화에는 「완료했어요: 결과」 한 줄이 선다(화면이 도구의 결과로 세운다).
 * - 그 스레드와 짝지은 채널 계획의 작업은 끝남이 된다(`../plans.ts` 의 `completeThreadPlan`).
 * - 그 차례가 끝나면 커널이 코디네이터의 채널 세션에 결과와 그 차례의 마지막 답을 알린다(`channel-wake.ts`). 도구를
 *   부르는 때에 알리지 않는 까닭은 마지막 답이 도구 뒤에 오기 때문이다.
 * - 사람에게 되묻거나 아직 하는 중인 차례(중간 차례)는 이 도구를 부르지 않고, 코디네이터에게도 아무것도 가지 않는다.
 * - 끝난 스레드에 사람이 새 말을 남기면 다시 열린다(`channels.ts` 의 `replyInThread`).
 *
 * ⚠ 채널 스레드의 세션에만 준다(`access: "thread"`). 입력에 녹취를 뜬 날의 장부 번호가 없어 재생에서도 처리기를 다시 부른다(`replays`). 그래서
 *    녹취를 재생해도 지금의 스레드가 끝남이 되고 코디네이터가 깨어난다.
 */
export const threadDone = defineTool({
    name: "thread.done",
    description: `채널 스레드나 DM 스레드에서 맡은 일을 마쳤을 때 결과 한두 줄로 이 스레드를 끝낸다. 스레드에 「완료했어요: 결과」가 서고, 이 차례가 끝나면 결과와 이 차례의 마지막 답이 알림으로 간다(채널 스레드는 그 채널의 코디네이터에게, DM 스레드는 그 DM 에). 사람에게 되묻거나 아직 하는 중이면 부르지 않는다. 끝낸 스레드에 사람이 다시 말을 남기면 다시 열린다. 결과는 ${THREAD_RESULT_LIMIT}자까지다.`,
    input: Schema.Struct({
        result: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(THREAD_RESULT_LIMIT)).annotate({ description: "결과 한두 줄. 무엇을 마쳤고 결과물이 어디 있는지 적는다" }),
    }),
    access: "thread",
    readOnly: false,
    replays: true,
    run: async (input, caller, config) =>
    {
        const thread = await threadOfSession(caller.sessionId, config);

        if (thread === undefined)
        {
            // ⚠ DM 스레드는 끝남을 장부의 표가 아니라 이 호출의 결과로 읽는다(`@os-playground/session` 의 `threadDone`). 알림은 그 차례가 끝날 때 커널이 보낸다
            const record = await config.store.getSession(config.tenantId, caller.sessionId);

            return record?.header.dmThread === undefined
                ? fail("스레드의 에이전트만 스레드를 끝낼 수 있어요.")
                : ok({ thread: caller.sessionId, title: record.header.dmThread.title, result: input.result.trim() });
        }

        const { root, info } = thread;
        const closure = await config.store.closeThread(config.tenantId, { messageId: root.id, at: new Date().toISOString(), by: { type: "instance", instanceId: caller.instanceId }, result: input.result.trim() });

        if (closure === undefined)
        {
            return fail("스레드를 끝내지 못했어요. 그 스레드가 남아 있는지 확인해 주세요.");
        }

        const completed = await completeThreadPlan(root.id, { type: "instance", instanceId: caller.instanceId }, config);

        return ok({
            thread: root.id,
            title: threadTitle(root.text, info.roster.map((member) => member.name)),
            result: closure.result,
            ...(completed.length === 0 ? {} : { completedPlan: completed.map((item) => item.title) }),
        });
    },
});

export const THREAD_TOOLS: ReadonlyArray<SystemTool> = [threadDone];
