import { CHANNEL_MESSAGE_LIMIT, downwardWrite } from "@os-playground/agents";
import { Schema } from "effect";

import { sendToChannel } from "../channel-session";
import { channel, fail, NO_CHANNEL, NO_THREAD, notCoordinator, ok, reach, roleOf, roleWith, WIDER_CHANNEL, widerThanAudience } from "./channel";
import { actOnTask, projectTasks, taskActorOf } from "../tasks";
import { callIntoSession, isWorkSession, workSessionOf } from "../work-sessions";
import { defineTool, type SystemTool } from "./registry";
import { relayMark, turnOptions } from "./relay-chain";

/**
 * 말을 전하는 시스템 도구 둘(10c-4). 코디네이터는 세션 사이에서 말을 전한다. 클로드 데스크탑의 프로젝트에서 코디네이터가 하는 일과 같다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것」).
 *
 * - `thread.send`(코디네이터만): 자기 프로젝트의 이미 있는 스레드(일하는 세션, 2026-12-09 부터 뿌리 메시지 없이)에 말을 보낸다. 그 세션이 그
 *   말로 이어지고, 실행되는 중이면 대기열에 선다. 세션에는 코디네이터가 전한 말로 선다. 새 일이면 `thread.open` 을 쓴다.
 * - `coordinator.send`(스레드 세션의 에이전트): 그 채널의 코디네이터에게 말을 보낸다. 코디네이터의 채널 세션(채널마다 하나, 10c-5)에 닿고,
 *   없으면 열고, 실행되는 중이면 대기열에 선다. 코디네이터의 답은 보낸 스레드에 코디네이터의 말로 선다. 보낸 스레드에는 「코디네이터에게 전했어요」 한 줄도
 *   선다(화면이 도구의 답으로 세운다).
 *
 * ⚠ **사람의 메시지 뒤 세 번의 상한은 걷었다(2026-11-23).** 고리는 깨우는 규칙이 막는다: 위로 가는 `coordinator.send` 는 보고이고, 그 보고에
 *    코디네이터가 답한 말은 보낸 스레드에 서기만 하며 아무도 실행하지 않는다. 아래로 가는 `thread.send` 만 그 스레드의 에이전트를 실행한다.
 * ⚠ **작업 스레드에 쓰는 `thread.send` 는 아래로 가는 말이다**(2026-11-23, 도메인의 `downwardWrite`). 부모의 담당자(뿌리 작업이면 하모니)만 쓰고, 받는 이는 늘
 *    담당자다. 진행 중이면 일 시키기, `needs_input` 으로 막혔으면 그 말로 풀기(`task.unblock`)이고, 그 밖의 상태(할 일 · 끝남 · 승인 기다림)에는 보내지 않는다.
 * ⚠ `thread.send` 는 지금 대화의 청중보다 넓은 채널의 스레드에 말을 전하지 않는다(12b 의 쓰기 쪽, `widerThanAudience`). `coordinator.send` 는
 *    늘 그 스레드의 채널로 가므로 넓어지지 않는다.
 * ⚠ **전한 말의 글은 모델이 쓴 그대로 간다.** 보낸 이 · 스레드 · 사슬은 꼬리표에 싣고 받는 턴의 브리핑이 알린다. 글에 이름이나 번호를
 *    넣지 않아야 재생이 같은 말로 녹화를 찾는다.
 * ⚠ `coordinator.send` 는 입력에 녹화를 뜬 날의 DB 번호가 없어 재생에서도 처리기를 다시 호출한다(`replays`). 그래서 녹화를 재생해도
 *    지금의 채널 세션이 그 말을 받는다. `thread.send` 는 채널 · 스레드 번호를 입력으로 받아 재생에서 다시 호출하지 않는다.
 */
const text = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(CHANNEL_MESSAGE_LIMIT)).annotate({ description: "전할 말. 받는 이가 그대로 읽는다. 무엇을 왜 묻거나 맡기는지 적는다" });

/** 작업 스레드에 보내지 않는 까닭 */
const DOWNWARD_REFUSALS = {
    forbidden: "이 작업 스레드에는 부모 작업의 담당자만 말을 전할 수 있어요.",
    not_started: "아직 아무도 담당하지 않은 작업이에요. 담당한 뒤에 전해 주세요.",
    finished: "끝난 작업이에요. 다시 열거나(task_reopen) 새 작업으로 만들어 주세요.",
    approval: "사람의 승인을 기다리는 작업이에요. 사람이 승인해야 풀려요.",
} as const;

export const threadSend = defineTool({
    name: "thread.send",
    description: `코디네이터가 자기 채널의 이미 있는 스레드에서 그 스레드의 에이전트에게 말을 전한다. 그 스레드가 이 말로 이어지고, 실행되는 중이면 대기열에 선다. 스레드에는 코디네이터가 전한 말로 선다. 새 일은 thread_open 으로 연다. 받는 이의 이름(to)을 돌려준다.`,
    input: Schema.Struct({
        channel,
        thread: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "스레드의 번호. thread_open 이 돌려준 thread 이고 알림의 링크(session=…)에도 있다" }),
        text,
    }),
    access: "coordinator",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const info = await reach(input.channel, caller, config);

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        if (info.coordinator === undefined || info.coordinator.instanceId !== caller.instanceId)
        {
            return fail(notCoordinator(info.scope));
        }

        if (await widerThanAudience(info, caller, config))
        {
            return fail(WIDER_CHANNEL);
        }

        const record = await config.store.getSession(config.tenantId, input.thread);

        if (record === undefined || record.projectId !== info.scope.projectId || !isWorkSession(record) || record.instanceId === undefined)
        {
            return fail(NO_THREAD);
        }

        const target = record.instanceId;
        const tasks = record.taskId === undefined ? [] : await projectTasks(info.scope.projectId, config);
        const task = tasks.find((each) => each.id === record.taskId);
        const project = task === undefined ? undefined : await config.store.getProject(config.tenantId, task.projectId);

        // ⚠ 작업의 세션에 쓰는 말은 아래로 가는 말이다. 받는 이는 그 세션의 담당자다
        if (task !== undefined && project !== undefined)
        {
            const verdict = downwardWrite(task, taskActorOf(project, { type: "instance", instanceId: caller.instanceId }), tasks);

            if (verdict.kind === "refused")
            {
                return fail(DOWNWARD_REFUSALS[verdict.reason]);
            }

            if (verdict.kind === "unblock")
            {
                const unblocked = await actOnTask(task.id, { kind: "unblock" }, { type: "instance", instanceId: caller.instanceId }, config, { answer: input.text, sessionId: caller.sessionId });

                return unblocked.kind === "ok" ? ok({ channel: info.key, thread: record.id, unblocked: task.title }) : fail("막힘을 풀지 못했어요. task_list 로 상태를 다시 읽어 주세요.");
            }
        }

        if (target === caller.instanceId)
        {
            return fail("다른 구성원의 스레드를 선택해 주세요. 자기에게는 말을 전할 수 없어요.");
        }

        const options = await turnOptions(caller.sessionId, config);
        const sent = await callIntoSession(record.id, {
            text: input.text,
            relay: relayMark("thread.send", info.coordinator, caller),
            ...(options === undefined ? {} : { options }),
        }, config);

        return sent === undefined
            ? fail("말을 전하지 못했어요. 그 구성원인 고용한 에이전트가 남아 있는지 확인해 주세요.")
            : ok({ channel: info.key, thread: record.id, to: info.names.get(target) ?? "에이전트" });
    },
});

export const coordinatorSend = defineTool({
    name: "coordinator.send",
    description: `채널 스레드의 에이전트가 그 프로젝트의 코디네이터에게 말을 전한다. 코디네이터의 채널 세션에 닿고(없으면 열고, 실행되는 중이면 대기열), 코디네이터의 답은 이 스레드에 코디네이터의 말로 선다. 코디네이터는 다른 스레드에 전하거나 사람에게 보고하기도 한다. 다른 스레드의 도움이 필요하거나 사람이 알아야 할 것이 생겼을 때 쓰고, 이 스레드의 결과는 답으로 남긴다. 코디네이터 자신은 이 도구를 쓰지 않고 다른 스레드의 에이전트에게 thread_send 로 전한다. 받는 이의 이름(to)을 돌려준다.`,
    input: Schema.Struct({ text }),
    access: "deployment",
    readOnly: false,
    replays: true,
    run: async (input, caller, config) =>
    {
        const thread = await workSessionOf(caller.sessionId, config);

        if (thread === undefined)
        {
            // ⚠ 채널 스레드가 아니면 어느 채널의 코디네이터인지 몰라 두 역할을 함께 「코디네이터」라고 부른다
            return fail("채널 스레드의 에이전트만 코디네이터에게 말을 전할 수 있어요.");
        }

        const { info } = thread;
        const coordinator = info.coordinator;
        const role = roleOf(info.scope);

        if (coordinator === undefined)
        {
            return fail(`이 채널에는 ${roleWith(info.scope, "이")} 없어요. 결과는 스레드에 답해 주세요.`);
        }

        if (coordinator.instanceId === caller.instanceId)
        {
            return fail("다른 스레드의 에이전트에게 전해 주세요. 자기에게는 말을 전할 수 없어요.");
        }

        const from = info.roster.find((member) => member.instanceId === caller.instanceId) ?? { instanceId: caller.instanceId, name: info.names.get(caller.instanceId) ?? "에이전트" };
        const options = await turnOptions(caller.sessionId, config);
        const sent = await sendToChannel(info, {
            text: input.text,
            relay: relayMark("coordinator.send", from, caller),
            ...(options === undefined ? {} : { options }),
        }, config);

        return sent.kind === "missing"
            ? fail(`${role}에게 전하지 못했어요. ${role}인 고용한 에이전트가 남아 있는지 확인해 주세요.`)
            : ok({ channel: info.key, to: coordinator.name, sessionId: sent.sessionId, queued: sent.kind === "queued" });
    },
});

export const RELAY_TOOLS: ReadonlyArray<SystemTool> = [threadSend, coordinatorSend];
