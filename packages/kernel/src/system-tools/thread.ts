import { THREAD_RESULT_LIMIT, threadTitle } from "@os-playground/agents";
import { Schema } from "effect";

import { threadOfSession } from "../channel-context";
import { completeThreadPlan } from "../plans";
import { completeThreadTask } from "../task-threads";
import { taskActorOf } from "../tasks";
import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";
import { taskRefusalText } from "./task";

/**
 * 스레드의 시스템 도구(10c-5). 채널 스레드의 에이전트가 맡은 일을 마쳤다고 판단하면 `thread.done` 으로 결과 한두 줄을 남겨 스레드를 끝낸다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」).
 *
 * - DB 에 그 스레드를 끝남으로 적는다(`closeThread`). 스레드의 대화에는 「완료했어요: 결과」 한 줄이 선다(화면이 도구의 결과로 세운다).
 * - 그 스레드와 짝지은 채널 계획의 작업은 끝남이 된다(`../plans.ts` 의 `completeThreadPlan`).
 * - 작업 스레드(2026-11-23)에서 부르면 그 작업의 완료로 센다(`completeThreadTask`, 도메인의 `transition`). 담당자만 끝내고, 끝나지 않은 자식이 있으면
 *   작업도 스레드도 끝내지 않는다. 알림은 부모의 담당자(뿌리 작업이면 하모니)에게 간다(`channel-wake.ts`).
 * - 그 턴이 끝나면 커널이 코디네이터의 채널 세션에 결과와 그 턴의 마지막 답을 알린다(`channel-wake.ts`). 도구를
 *   호출하는 때에 알리지 않는 이유는 마지막 답이 도구 뒤에 오기 때문이다.
 * - 사람에게 되묻거나 아직 하는 중인 턴(중간 턴)은 이 도구를 호출하지 않고, 코디네이터에게도 아무것도 가지 않는다.
 * - 끝난 스레드에 사람이 새 말을 남기면 다시 열린다(`channels.ts` 의 `replyInThread`).
 *
 * ⚠ 채널 스레드의 세션에만 준다(`access: "thread"`). 입력에 녹화를 뜬 날의 DB 번호가 없어 재생에서도 처리기를 다시 호출한다(`replays`). 그래서
 *    녹화를 재생해도 지금의 스레드가 끝남이 되고 코디네이터가 깨어난다.
 */
export const threadDone = defineTool({
    name: "thread.done",
    description: `채널 스레드에서 맡은 일을 마쳤을 때 결과 한두 줄로 이 스레드를 끝낸다. 스레드에 「완료했어요: 결과」가 서고, 이 턴이 끝나면 결과와 이 턴의 마지막 답이 알림으로 그 채널의 코디네이터에게 간다. 사람에게 되묻거나 아직 하는 중이면 호출하지 않는다. 끝낸 스레드에 사람이 다시 말을 남기면 다시 열린다. 결과는 ${THREAD_RESULT_LIMIT}자까지다.`,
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
            return fail("스레드의 에이전트만 스레드를 끝낼 수 있어요.");
        }

        const { root, info } = thread;
        const project = (await config.store.listProjects(config.tenantId)).find((each) => each.id === root.channel.projectId);
        const task = project === undefined ? { kind: "none" as const } : await completeThreadTask(root, taskActorOf(project, { type: "instance", instanceId: caller.instanceId }), input.result.trim(), config);

        if (task.kind === "refused")
        {
            return fail(`이 작업 스레드를 끝내지 못했어요. ${taskRefusalText(task.reason)}`);
        }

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
            ...(task.kind === "done" ? { task: { id: task.task.id, title: task.task.title, status: task.task.status } } : {}),
        });
    },
});

export const THREAD_TOOLS: ReadonlyArray<SystemTool> = [threadDone];
