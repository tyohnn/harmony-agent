import { CHANNEL_MESSAGE_LIMIT, downwardWrite, sameChannel, type Callable } from "@os-playground/agents";
import { Schema } from "effect";

import { threadOfSession, threadSessions } from "../channel-context";
import { sendToChannel } from "../channel-session";
import { callIntoThread } from "../channels";
import { channel, fail, NO_CHANNEL, NO_THREAD, notCoordinator, ok, reach, roleOf, roleWith, WIDER_CHANNEL, widerThanAudience } from "./channel";
import { actOnTask, projectTasks, taskActorOf } from "../tasks";
import { defineTool, type SystemTool } from "./registry";
import { relayMark, turnOptions } from "./relay-chain";

/**
 * 말을 전하는 시스템 도구 둘(10c-4). 코디네이터는 세션 사이에서 말을 전한다. 클로드 데스크탑의 프로젝트에서 코디네이터가 하는 일과 같다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것」).
 *
 * - `thread.send`(코디네이터만): 자기 채널의 이미 있는 스레드에서 그 스레드의 에이전트에게 말을 보낸다. 그 (스레드, 에이전트) 세션이 그
 *   말로 이어지고, 실행되는 중이면 대기열에 선다. 스레드에는 코디네이터가 전한 말로 선다. 새 일이면 `thread.open` 을 쓴다.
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

/** 이름이나 고용한 에이전트 번호로 구성원을 찾는다 */
const named = (roster: ReadonlyArray<Callable>, name: string): Callable | undefined =>
    roster.find((member) => member.name === name.trim() || member.instanceId === name.trim());

export const threadSend = defineTool({
    name: "thread.send",
    description: `코디네이터가 자기 채널의 이미 있는 스레드에서 그 스레드의 에이전트에게 말을 전한다. 그 (스레드, 에이전트) 세션이 이 말로 이어지고, 실행되는 중이면 대기열에 선다. 스레드에는 코디네이터가 전한 말로 선다. member 를 비우면 그 스레드에서 마지막으로 답한 다른 에이전트에게 간다. 새 일은 thread_open 으로 연다. 받는 이의 이름(to)과 세션을 돌려준다.`,
    input: Schema.Struct({
        channel,
        thread: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "스레드의 뿌리 메시지 번호. 받은 말의 브리핑과 일지의 링크(thread=…)에 있다" }),
        member: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "말을 받을 에이전트 구성원의 이름. 비우면 그 스레드에서 마지막으로 답한 다른 에이전트다" })),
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

        const root = await config.store.getChannelMessage(config.tenantId, input.thread);

        if (root === undefined || !sameChannel(root.channel, info.scope))
        {
            return fail(NO_THREAD);
        }

        const tasks = await projectTasks(info.scope.projectId, config);
        const task = tasks.find((each) => each.threadId === root.id);
        const project = task === undefined ? undefined : (await config.store.listProjects(config.tenantId)).find((each) => each.id === task.projectId);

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

                return unblocked.kind === "ok" ? ok({ channel: info.key, thread: root.id, unblocked: task.title }) : fail("막힘을 풀지 못했어요. task_list 로 상태를 다시 읽어 주세요.");
            }
        }

        // ⚠ 받는 이를 선택하지 않으면 그 스레드에서 마지막으로 연 다른 에이전트의 세션이다. 코디네이터 자신의 세션은 건너뛴다
        const answering = (await threadSessions(root.id, config)).flatMap((session) => (session.instanceId === undefined || session.instanceId === caller.instanceId ? [] : [session.instanceId]));
        // ⚠ 작업 스레드면 받는 이는 늘 담당자다. 다른 에이전트를 멘션해도 그 에이전트는 실행되지 않는다
        const assignee = task?.assignee?.type === "instance" ? task.assignee.instanceId : undefined;
        const member = assignee !== undefined ? info.roster.find((each) => each.instanceId === assignee) : input.member === undefined ? info.roster.find((each) => each.instanceId === answering.at(-1)) : named(info.roster, input.member);

        if (member === undefined)
        {
            return fail(input.member === undefined
                ? "그 스레드에 답하는 다른 에이전트가 없어요. 받을 구성원의 이름을 알려 주세요."
                : `그 구성원을 찾지 못했어요. 이 채널의 에이전트 구성원은 ${info.roster.map((each) => each.name).join(" · ") || "아직 없어요"}예요.`);
        }

        if (member.instanceId === caller.instanceId)
        {
            return fail("다른 구성원을 선택해 주세요. 자기에게는 말을 전할 수 없어요.");
        }

        const options = await turnOptions(caller.sessionId, config);
        const sent = await callIntoThread(root.id, member.instanceId, {
            text: input.text,
            relay: relayMark("thread.send", info.coordinator, caller),
            ...(options === undefined ? {} : { options }),
        }, config);

        switch (sent.kind)
        {
            case "continued":
            case "started":
                return ok({ channel: info.key, thread: root.id, to: member.name, sessionId: sent.sessionId });
            case "invalid":
                return fail("전할 말이 비었거나 너무 길어요. 2만 자 안으로 적어 주세요.");
            default:
                return fail("말을 전하지 못했어요. 그 구성원인 고용한 에이전트가 남아 있는지 확인해 주세요.");
        }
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
        const thread = await threadOfSession(caller.sessionId, config);

        if (thread === undefined)
        {
            // ⚠ 채널 스레드가 아니면 어느 채널의 코디네이터인지 몰라 두 역할을 함께 「코디네이터」라고 부른다
            return fail("채널 스레드의 에이전트만 코디네이터에게 말을 전할 수 있어요.");
        }

        const { info, root } = thread;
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
            relay: relayMark("coordinator.send", from, caller, root.id),
            ...(options === undefined ? {} : { options }),
        }, config);

        return sent.kind === "missing"
            ? fail(`${role}에게 전하지 못했어요. ${role}인 고용한 에이전트가 남아 있는지 확인해 주세요.`)
            : ok({ channel: info.key, to: coordinator.name, sessionId: sent.sessionId, queued: sent.kind === "queued" });
    },
});

export const RELAY_TOOLS: ReadonlyArray<SystemTool> = [threadSend, coordinatorSend];
