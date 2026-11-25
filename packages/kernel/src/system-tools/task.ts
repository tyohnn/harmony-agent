import { BLOCK_KINDS, channelKey, channelOfKey, TASK_TEXT_LIMITS, type ChannelScope, type Task, type TaskAction } from "@os-playground/agents";
import { Schema } from "effect";

import type { ChannelInfo } from "../channel-context";
import type { KernelConfig } from "../config";
import { actOnTask, createProjectTask, projectTasks, withReadiness, type TaskOutcome, type TaskRefusal } from "../tasks";
import { channel, fail, NO_CHANNEL, ok, reach, WIDER_CHANNEL, widerThanAudience } from "./channel";
import { defineTool, type SystemTool, type ToolCaller, type ToolInput, type ToolOutcome } from "./registry";

/**
 * 프로젝트 보드의 작업 도구(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「도구」). `plan.view` · `plan.update` 를 갈음한다.
 *
 * - `task.list`(읽기): 프로젝트의 작업 트리. 작업마다 상태 · 담당자 · 담당 후보 · 앞선 작업 · 기다림 · 막힘 · 결과 · 작업 스레드.
 * - `task.create`: 뿌리는 하모니만, 자식은 부모의 담당자만 만든다. `thread` 를 주면 이미 있는 스레드를 작업으로 올린다(그 스레드의 에이전트가 담당자).
 * - `task.claim` · `task.release` · `task.block` · `task.unblock` · `task.complete` · `task.fail` · `task.cancel` · `task.reopen`: 판정은 도메인의 `transition` 이다.
 *   에이전트가 담당하면 커널이 하모니의 이름으로 작업 스레드를 열고 그 아래 그 에이전트의 세션이 브리프로 실행된다. 막히거나 끝나면 부모의 담당자(뿌리면 하모니)에게 보고가 간다.
 *
 * ⚠ 모든 에이전트의 세션에 준다(`deployment`). 하는 쪽이 하모니인지는 그 프로젝트의 코디네이터인지로 커널이 정한다(`taskActorOf`).
 * ⚠ 쓰는 도구는 채널 도구와 같은 청중 규칙(`widerThanAudience`)을 지난다. 읽기는 구성원이고 그 세션의 청중이 볼 수 있는 프로젝트만 읽는다(`reach`).
 * ⚠ 도구의 답은 모델이 사람에게 옮기는 글이라 해요체로 쓴다.
 */
const REFUSALS: Readonly<Record<TaskRefusal | "conflict" | "missing", string>> = {
    wrong_status: "지금 작업 상태에서는 할 수 없어요. task_list 로 상태를 확인해 주세요.",
    forbidden: "담당자, 부모 작업의 담당자(뿌리 작업이면 하모니), 사람만 할 수 있어요.",
    waiting: "앞선 작업이 아직 끝나지 않아 담당할 수 없어요.",
    candidate: "다른 에이전트가 담당 후보인 작업이에요.",
    busy: "이미 진행 중인 작업이 3개예요. 하나를 끝내거나 담당을 해제한 뒤 담당해 주세요.",
    reason_missing: "막는 이유를 적어 주세요.",
    result_missing: "결과를 한 줄로 적어 주세요.",
    result_multiline: "결과는 한 줄로 적어 주세요.",
    too_long: "제목 · 브리프 · 결과가 너무 길어요. 줄여서 다시 해 주세요.",
    open_children: "끝나지 않은 하위 작업이 있어요. 하위 작업을 끝내거나 취소한 뒤 완료해 주세요.",
    parent_missing: "그 부모 작업을 찾지 못했어요. task_list 로 번호를 확인해 주세요.",
    too_deep: "작업 트리는 4단계까지예요.",
    too_many_children: "작업 하나의 하위 작업은 15개까지예요.",
    too_many_tasks: "프로젝트 하나의 작업은 300개까지예요.",
    foreign_need: "앞선 작업은 같은 프로젝트의 작업만 가리킬 수 있어요.",
    cycle: "서로를 기다리게 돼요. 앞선 작업을 다시 골라 주세요.",
    candidate_missing: "담당 후보는 이 프로젝트의 에이전트 구성원이어야 해요. agent_list 로 이름을 확인해 주세요.",
    thread_missing: "그 스레드를 찾지 못했어요. 이 프로젝트의 스레드만 작업으로 올릴 수 있어요.",
    thread_taken: "그 스레드는 이미 다른 작업의 스레드예요.",
    thread_closed: "새 작업으로 만들어 주세요. 끝난 스레드는 작업으로 올릴 수 없어요.",
    conflict: "그사이 작업이 바뀌었어요. task_list 로 다시 읽고 다시 해 주세요.",
    missing: "그 작업을 찾지 못했어요. task_list 로 번호를 확인해 주세요.",
};

/** 거절의 이유를 모델이 읽을 글로 옮긴다. 모르는 이유면 영문 코드를 싣지 않고 다시 읽으라고만 알린다(모델이 사람에게 옮기는 글이다) */
export const taskRefusalText = (reason: string): string => (reason in REFUSALS ? REFUSALS[reason as keyof typeof REFUSALS] : "지금은 할 수 없어요. task_list 로 상태를 다시 읽어 주세요.");

const taskId = Schema.String.check(Schema.isMinLength(1)).annotate({ description: "작업 번호(task_list · task_create 의 답)" });

/** 모든 작업 도구의 설명 끝에 붙인다(2026-11-23, 2단계가 넘긴 것). 번호는 화면과 도구가 쓰는 값이라 사람에게 옮기면 읽히지 않는다 */
const NO_IDS = " 작업 번호는 사람에게 말하지 않고 제목으로 부른다.";

const nameOf = (info: ChannelInfo, id: string): string => info.names.get(id) ?? id;

/** 작업 한 줄. 번호는 화면이 쓰는 값이라 사람에게 말하지 않고 제목으로 호출한다 */
const line = (task: Task, info: ChannelInfo, tasks: ReadonlyArray<Task>): Readonly<Record<string, unknown>> =>
{
    const ready = withReadiness(task, tasks);

    return {
        id: task.id,
        title: task.title,
        status: task.status,
        depth: task.depth,
        ...(task.parentId === undefined ? {} : { parent: task.parentId }),
        ...(task.brief === "" ? {} : { brief: task.brief }),
        ...(task.assignee === undefined ? {} : { assignee: nameOf(info, task.assignee.type === "user" ? task.assignee.userId : task.assignee.instanceId) }),
        ...(task.candidateId === undefined ? {} : { candidate: nameOf(info, task.candidateId) }),
        ...(task.needs.length === 0 ? {} : { needs: task.needs }),
        ...(ready.waitingOn === undefined ? {} : { waitingOn: ready.waitingOn }),
        ...(task.block === undefined ? {} : { block: task.block }),
        ...(task.result === undefined ? {} : { result: task.result }),
        ...(task.threadId === undefined ? {} : { thread: task.threadId }),
        ...(task.dueAt === undefined ? {} : { dueAt: task.dueAt }),
    };
};

/** 호출한 세션이 선 프로젝트. 채널 세션이면 그 채널, 스레드 세션이면 그 스레드의 채널이다 */
const ownProject = async (caller: ToolCaller, config: KernelConfig): Promise<ChannelScope | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, caller.sessionId);

    if (record?.header.channel !== undefined)
    {
        return channelOfKey(record.header.channel.key);
    }

    const root = record?.threadId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, record.threadId);

    return root?.channel;
};

/** 모델이 넘긴 프로젝트(비우면 이 세션의 프로젝트)를 구성원이고 청중이 볼 수 있는 프로젝트로 찾는다 */
const projectFor = async (key: string | undefined, caller: ToolCaller, config: KernelConfig): Promise<ChannelInfo | undefined> =>
{
    const scope = key === undefined ? await ownProject(caller, config) : channelOfKey(key);

    return scope === undefined ? undefined : reach(channelKey(scope), caller, config);
};

const answer = async (outcome: TaskOutcome, info: ChannelInfo, config: KernelConfig): Promise<ToolOutcome> =>
{
    switch (outcome.kind)
    {
        case "ok":
        {
            const tasks = await projectTasks(outcome.task.projectId, config);
            // ⚠ 작업 감시자가 그사이 그 할 일을 맡겼을 수 있다. 지금의 작업으로 답한다(3단계)
            const now = tasks.find((task) => task.id === outcome.task.id) ?? outcome.task;

            return ok({ task: line(now, info, tasks), ...(outcome.thread === undefined ? {} : { thread: outcome.thread.messageId }) });
        }
        case "refused":
            return fail(taskRefusalText(outcome.reason));
        default:
            return fail(REFUSALS[outcome.kind]);
    }
};

export const taskList = defineTool({
    name: "task.list",
    description: `프로젝트의 보드(작업 트리)를 읽는다. 작업마다 번호 · 제목 · 상태(todo · in_progress · blocked · done · failed · canceled) · 깊이 · 부모 · 브리프 · 담당자 · 담당 후보 · 앞선 작업 · 기다리는 작업(waitingOn) · 막힘 · 결과 · 작업 스레드가 있다. channel 을 비우면 이 세션의 프로젝트다.${NO_IDS}`,
    input: Schema.Struct({ channel: Schema.optionalKey(channel) }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const info = await projectFor(input.channel, caller, config);

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        const tasks = await projectTasks(info.scope.projectId, config);

        return ok({ channel: info.key, name: info.name, tasks: tasks.map((task) => line(task, info, tasks)) });
    },
});

/** 쓰는 도구의 문. 그 작업의 프로젝트를 찾고 청중보다 넓지 않은지 잰다 */
const writable = async (id: string, caller: ToolCaller, config: KernelConfig): Promise<{ readonly info: ChannelInfo } | { readonly refusal: string }> =>
{
    const task = await config.store.getTask(config.tenantId, id);
    const info = task === undefined ? undefined : await reach(`project:${task.projectId}`, caller, config);

    if (info === undefined)
    {
        return { refusal: REFUSALS.missing };
    }

    return (await widerThanAudience(info, caller, config)) ? { refusal: WIDER_CHANNEL } : { info };
};

export const taskCreate = defineTool({
    name: "task.create",
    description: `프로젝트의 보드에 작업을 만든다. parent 를 비우면 뿌리 작업(목표)이고 하모니만 만든다. parent 를 주면 그 아래 자식 작업이고 부모의 담당자만 만든다. 새 작업은 할 일(todo)로 선다. needs 는 이 작업이 기다리는 같은 프로젝트의 작업이고, candidate 는 담당 후보(그 에이전트와 사람만 담당한다)다. thread 를 주면 이미 있는 스레드를 작업으로 올린다: 그 스레드가 작업 스레드가 되고 그 스레드의 에이전트가 담당자가 되어 진행 중으로 선다. 트리는 4단계, 자식은 15개, 프로젝트의 작업은 300개까지다. 담당 후보가 있거나 자식 작업인 할 일은 앞선 작업이 끝나 준비되면 커널이 그 후보나 쉬고 있는 에이전트에게 맡긴다. 만든 작업을 돌려준다.${NO_IDS}`,
    input: Schema.Struct({
        channel: Schema.optionalKey(channel),
        title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(TASK_TEXT_LIMITS.title)).annotate({ description: "작업 한 줄. 명령형으로 적는다(「카피 쓰기」)" }),
        brief: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(TASK_TEXT_LIMITS.brief)).annotate({ description: "브리프. 무엇을 왜 하는지, 끝난 모양, 참고할 파일. 작업 스레드의 뿌리 글이 된다" })),
        parent: Schema.optionalKey(taskId.annotate({ description: "부모 작업 번호. 비우면 뿌리 작업이다" })),
        needs: Schema.optionalKey(Schema.Array(taskId).annotate({ description: "이 작업이 기다리는 앞선 작업의 번호들" })),
        candidate: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "담당 후보. 이 프로젝트의 에이전트 구성원의 이름" })),
        thread: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "작업으로 올릴 이미 있는 스레드의 뿌리 메시지 번호" })),
    }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const info = await projectFor(input.channel, caller, config);

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        if (await widerThanAudience(info, caller, config))
        {
            return fail(WIDER_CHANNEL);
        }

        const candidate = input.candidate === undefined ? undefined : info.roster.find((member) => member.name === input.candidate?.trim() || member.instanceId === input.candidate?.trim());

        if (input.candidate !== undefined && candidate === undefined)
        {
            return fail(REFUSALS.candidate_missing);
        }

        const outcome = await createProjectTask(info.scope.projectId, {
            title: input.title,
            ...(input.brief === undefined ? {} : { brief: input.brief }),
            ...(input.parent === undefined ? {} : { parentId: input.parent }),
            ...(input.needs === undefined ? {} : { needs: input.needs }),
            ...(candidate === undefined ? {} : { candidateId: candidate.instanceId }),
            ...(input.thread === undefined ? {} : { threadId: input.thread }),
            sessionId: caller.sessionId,
        }, { type: "instance", instanceId: caller.instanceId }, config);

        return answer(outcome, info, config);
    },
});

/** 작업 하나에 동작 하나를 하는 도구 */
const acting = <Input extends ToolInput>(spec: {
    readonly name: string;
    readonly description: string;
    readonly input: Input;
    readonly task: (input: Input["Type"]) => string;
    readonly action: (input: Input["Type"]) => TaskAction;
    readonly answer?: (input: Input["Type"]) => string | undefined;
}): SystemTool =>
    defineTool({
        name: spec.name,
        description: `${spec.description}${NO_IDS}`,
        input: spec.input,
        access: "deployment",
        readOnly: false,
        run: async (input, caller, config) =>
        {
            const id = spec.task(input);
            const gate = await writable(id, caller, config);

            if ("refusal" in gate)
            {
                return fail(gate.refusal);
            }

            const reply = spec.answer?.(input);
            const outcome = await actOnTask(id, spec.action(input), { type: "instance", instanceId: caller.instanceId }, config, { sessionId: caller.sessionId, ...(reply === undefined ? {} : { answer: reply }) });

            return answer(outcome, gate.info, config);
        },
    });

const line2000 = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(TASK_TEXT_LIMITS.result));

export const TASK_TOOLS: ReadonlyArray<SystemTool> = [
    taskList,
    taskCreate,
    acting({
        name: "task.claim",
        description: "할 일을 담당해 진행 중으로 만든다. 앞선 작업이 모두 완료되어야 하고, 담당 후보가 정해진 작업은 그 에이전트만 담당한다. 에이전트 하나가 진행하는 작업은 3개까지다(막힌 작업은 세지 않는다). 하모니가 아닌 에이전트가 담당하면 커널이 하모니의 이름으로 그 작업의 스레드를 열고(뿌리 글은 제목과 브리프) 그 아래에서 이 에이전트의 새 세션이 브리프로 실행된다. 일은 그 작업 스레드의 세션에서 하고, 이 세션에서는 담당했다고만 답한다. 작업과 작업 스레드를 돌려준다.",
        input: Schema.Struct({ task: taskId }),
        task: (input) => input.task,
        action: () => ({ kind: "claim" }),
    }),
    acting({
        name: "task.release",
        description: "담당한 작업을 내려놓아 할 일로 돌린다. 담당자만 한다.",
        input: Schema.Struct({ task: taskId }),
        task: (input) => input.task,
        action: () => ({ kind: "release" }),
    }),
    acting({
        name: "task.block",
        description: "담당한 작업을 이유와 함께 막는다. needs_input 은 답이 필요할 때, awaiting_approval 은 사람의 승인이 필요할 때다. 막아도 담당은 그대로이고, 부모의 담당자(뿌리 작업이면 하모니)에게 보고가 간다. 풀리면 이 작업 스레드에서 이어서 실행된다. 담당자만 한다.",
        input: Schema.Struct({
            task: taskId,
            kind: Schema.Literals(BLOCK_KINDS).annotate({ description: "needs_input(답이 필요함) · awaiting_approval(사람의 승인이 필요함)" }),
            reason: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(TASK_TEXT_LIMITS.reason)).annotate({ description: "무엇이 막혔고 무엇이 있으면 풀리는지" }),
        }),
        task: (input) => input.task,
        action: (input) => ({ kind: "block", block: { kind: input.kind, reason: input.reason } }),
    }),
    acting({
        name: "task.unblock",
        description: "needs_input 으로 막힌 작업을 풀고 answer 를 담당자에게 보낸다. 담당자가 그 작업 스레드에서 이어서 실행된다. 부모의 담당자(뿌리 작업이면 하모니)만 하고, awaiting_approval 은 사람만 푼다.",
        input: Schema.Struct({ task: taskId, answer: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(TASK_TEXT_LIMITS.brief)).annotate({ description: "담당자에게 줄 답. 막힌 이유에 답한다" })) }),
        task: (input) => input.task,
        action: () => ({ kind: "unblock" }),
        answer: (input) => input.answer,
    }),
    acting({
        name: "task.complete",
        description: "담당한 작업을 결과 한 줄과 함께 완료한다. 끝나지 않은 자식이 있으면 완료하지 못한다(완료는 담당자의 검토다). 작업 스레드가 끝나고 이 턴이 끝나면 부모의 담당자(뿌리 작업이면 하모니)에게 알림이 간다. 작업 스레드에서는 thread_done 도 이 작업의 완료로 센다. 담당자만 한다.",
        input: Schema.Struct({ task: taskId, result: line2000.annotate({ description: "결과 한 줄. 무엇을 마쳤고 결과물이 어디 있는지" }) }),
        task: (input) => input.task,
        action: (input) => ({ kind: "complete", result: input.result }),
    }),
    acting({
        name: "task.fail",
        description: "담당한 작업을 실패로 끝낸다. 이유 한 줄을 남긴다. 부모의 담당자(뿌리 작업이면 하모니)에게 알림이 간다. 담당자만 한다.",
        input: Schema.Struct({ task: taskId, result: Schema.optionalKey(line2000.annotate({ description: "실패한 이유 한 줄" })) }),
        task: (input) => input.task,
        action: (input) => ({ kind: "fail", ...(input.result === undefined ? {} : { result: input.result }) }),
    }),
    acting({
        name: "task.cancel",
        description: "끝나지 않은 작업을 취소한다. 부모의 담당자(뿌리 작업이면 하모니)만 한다. 취소한 작업을 기다리던 작업은 그대로 기다리므로 앞선 작업을 다시 정한다.",
        input: Schema.Struct({ task: taskId }),
        task: (input) => input.task,
        action: () => ({ kind: "cancel" }),
    }),
    acting({
        name: "task.reopen",
        description: "끝난 작업(완료 · 실패 · 취소)을 다시 열어 할 일로 돌린다. 부모의 담당자(뿌리 작업이면 하모니)만 한다.",
        input: Schema.Struct({ task: taskId }),
        task: (input) => input.task,
        action: () => ({ kind: "reopen" }),
    }),
];
