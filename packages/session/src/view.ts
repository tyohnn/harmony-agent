import { speakerOf, type ChannelInbound, type Decision, type Relay, type SessionEvent, type SpeakerRef } from "./events";
import { personName, subjectOf } from "./names";
import { nextTodos } from "./tasks";
import { initialView, type RelayedBy, type Turn, type SessionView } from "./view-state";
import { appCalled, called, callOf, cancel, completed, hasCall, mapTurns, modelContentOf, returned, setCall, streamed, withContext } from "./view-calls";
import { driveNotices, memoryLabel, relayNotice } from "./view-notices";

export { initialView } from "./view-state";
export type { CallStatus, CallWidget, CallApp, Call, AppContext, RelayedBy, Turn, SessionStatus, SessionResult, QueuedMessage, BackgroundTask, ContextUsage, SessionView } from "./view-state";

/**
 * 이벤트를 화면 상태로 접는다. 창은 받은 이벤트를 차례대로 이 함수에 넣고, 나온 상태만 그린다.
 *
 * ⚠ **순수 함수다.** 같은 이벤트를 같은 차례로 넣으면 늘 같은 상태가 나온다. 그래서 녹화 하나로 화면의 모든 갈래를
 *    브라우저 없이 잴 수 있다.
 * ⚠ 하위 에이전트의 이벤트(`parentToolUseId` 가 있는 것)는 세션의 대화에 넣지 않는다. 그 에이전트의 페이지가 `subagentEvents` 로 따로 접는다.
 * ⚠ **`session.finished` 는 한 턴의 끝이다.** 사람이 이어 말하면(`user.said`) 세션이 다시 실행되고, 지난 턴의 실패 이유는 삭제한다.
 *    결과(`result`)는 마지막 턴의 것이다.
 * ⚠ 턴을 멈추면(`turn.interrupted`) 세션은 쉬는 상태로 돌아가고 대화에 「멈춤」 알림이 한 줄 선다. 기다리던 승인은 거둔다.
 * ⚠ **앱의 화면(`app.widget`)은 그 도구 호출에 붙는다.** 대화의 줄은 늘지 않고, 도구 호출 묶음이 제 화면을 함께 그린다.
 *    화면이 저장한 상태(`app.state`)도 그 호출의 화면에 붙고, 화면이 붙인 문맥(`app.context`)은 사람이 다음 메시지를 보낼 때까지 남는다.
 * ⚠ **에이전트가 전한 메시지(10c-4)는 보낸 에이전트의 이름을 달고 선다.** 말을 전하는 도구가 성공하면 그 호출 뒤에 「팀장에게 전했어요」
 *    한 줄이 선다. 받는 이의 이름은 도구의 답(`to`)에서 읽으므로 녹화를 재생해도 같은 줄이 선다.
 * ⚠ **코디네이터의 채널 세션(10c-5)에 사람이 채널에서 남긴 말은 남긴 사람의 이름을 달고 선다.** 스레드가 끝났다는 알림
 *    (`channel.noted`)은 그 자체로 턴이 아니라서 상태를 바꾸지 않고 대화에 한 줄만 세운다. 스레드를 끝내는 도구(`thread_done`)가 성공하면
 *    그 스레드의 대화에 「완료했어요: 결과」 한 줄이 선다.
 */

const relayedBy = (relay: Relay | undefined): { readonly relay?: RelayedBy } => (relay === undefined ? {} : { relay: { name: relay.from.name, via: relay.via } });

/**
 * 그 말을 한 사람(`speakerOf`). 승인 질문이 그 턴을 시작한 사람으로 읽는다. 코디네이터가 사람이 시작한 턴에서 맡긴 스레드의 첫 말이면 맡긴 사람이다(2026-11-19).
 * 대화의 줄이 누구의 말로 서는지는 이 값이 아니라 전한 이(`relay`) · 남긴 사람(`person`)이 정한다
 */
const speaker = (message: { readonly by?: SpeakerRef; readonly inbound?: ChannelInbound; readonly relay?: Relay }): { readonly by?: SpeakerRef } =>
{
    const by = speakerOf(message);

    return by === undefined ? {} : { by };
};

const leftBy = (inbound: ChannelInbound | undefined): { readonly person?: string } => (inbound?.person === undefined ? {} : { person: inbound.person.name });


const said = (view: SessionView, event: Extract<SessionEvent, { kind: "user.said" }>): SessionView =>
{
    const { error: _error, ...rest } = view;
    const turn: Turn = event.wake === true ? { kind: "notice", id: `wake:${view.turns.length}`, text: "끝난 스레드를 보고 다시 실행했어요" } : {
        kind: "said",
        id: `said:${view.turns.length}`,
        text: event.text,
        attachments: event.attachments ?? [],
        excerpts: event.excerpts ?? [],
        ...relayedBy(event.relay),
        ...speaker(event),
        ...leftBy(event.inbound),
    };

    return {
        ...rest,
        status: view.status === "starting" ? "starting" : "running",
        turns: [...view.turns, turn],
        appContext: [],
        queue: event.queueId === undefined ? view.queue : view.queue.filter((queued) => queued.queueId !== event.queueId),
        ...(event.options === undefined ? {} : { lastOptions: event.options }),
    };
};

const answered = (view: SessionView, requestId: string, decision: Decision): SessionView =>
{
    const approval = view.turns.find((turn) => turn.kind === "approval" && turn.requestId === requestId);
    const decided = mapTurns(view, (turn) => (turn.kind === "approval" && turn.requestId === requestId ? { ...turn, decision } : turn));
    const next = approval === undefined || approval.kind !== "approval"
        ? decided
        : setCall(decided, approval.toolUseId, (call) => ({ ...call, status: decision === "deny" ? "rejected" : "running" }));

    return { ...next, status: "running" };
};


export const reduce = (view: SessionView, event: SessionEvent): SessionView =>
{
    // ⚠ 하위 에이전트의 이벤트는 이 세션의 대화에 넣지 않는다. 그 에이전트의 페이지가 `subagentEvents` 로 따로 접는다
    if ("parentToolUseId" in event && event.parentToolUseId !== undefined)
    {
        return view;
    }

    switch (event.kind)
    {
        case "session.started":
            return {
                ...view,
                status: "running",
                sessionId: event.sessionId,
                model: event.model,
                ...(event.slashCommands === undefined ? {} : { slashCommands: event.slashCommands }),
                ...(event.mcpServers === undefined ? {} : { mcpServers: event.mcpServers }),
            };
        case "user.said":
            return said(view, event);
        case "user.queued":
            return {
                ...view,
                queue: [...view.queue, { queueId: event.queueId, text: event.text, excerpts: event.excerpts ?? [], attachments: event.attachments ?? [], ...relayedBy(event.relay), ...leftBy(event.inbound) }],
            };
        case "user.unqueued":
            return { ...view, queue: view.queue.filter((queued) => queued.queueId !== event.queueId) };
        case "assistant.delta":
            return streamed(view, event);
        case "assistant.text":
            return completed(view, event);
        case "context.measured":
            return { ...view, contextTokens: event.tokens };
        case "context.usage":
        {
            const { kind: _kind, ...usage } = event;

            return { ...view, contextUsage: usage };
        }
        case "tasks.background":
            return { ...view, background: event.tasks };
        case "memory.written":
            return { ...view, turns: [...view.turns, { kind: "notice", id: `memory:${view.turns.length}`, text: `메모리에 적었어요 · ${event.paths.map(memoryLabel).join(", ")}` }] };
        case "drive.synced":
            return driveNotices(view, event);
        case "apps.missing":
            return event.apps.length === 0 ? view : { ...view, turns: [...view.turns, { kind: "notice", id: `apps-missing:${view.turns.length}`, text: `추가하지 않은 앱은 쓰지 않았어요: ${event.apps.join(", ")}` }] };
        case "channel.briefed":
            return { ...view, turns: [...view.turns, { kind: "notice", id: `briefed:${view.turns.length}`, text: event.mode === "delta" ? "스레드에 새로 온 말을 함께 보냈어요" : event.mode === "dm" ? "DM 브리핑을 함께 보냈어요" : "채널 브리핑을 함께 보냈어요" }] };
        case "memory.loaded":
            return event.mode === "fixed" ? view : { ...view, turns: [...view.turns, { kind: "notice", id: `memory-changes:${view.turns.length}`, text: "바뀐 메모리를 함께 보냈어요" }] };
        case "channel.noted":
            return { ...view, turns: [...view.turns, { kind: "notice", id: `noted:${event.id}`, text: `${subjectOf(event.by === undefined ? event.agent : personName(event.by))} 스레드를 완료했어요: ${event.title}` }] };
        case "thread.completed":
            return { ...view, turns: [...view.turns, { kind: "notice", id: `completed:${view.turns.length}`, text: `${subjectOf(personName(event.by))} 스레드를 완료했어요` }] };
        case "task.released":
            return { ...view, turns: [...view.turns, { kind: "notice", id: `released:${event.taskId}:${view.turns.length}`, text: `「${event.title}」 작업을 할 일로 돌렸어요. ${event.reason}` }] };
        case "tool.called":
        {
            // ⚠ 앱의 도구는 `app.call` 이 호출을 먼저 세웠을 수 있다. 그때는 같은 호출을 완성된 넣은 값으로 바꾼다
            const next = hasCall(view, event.toolUseId)
                ? setCall(view, event.toolUseId, ({ inputPartial: _partial, ...call }) => ({
                    ...call,
                    name: event.name,
                    input: event.input,
                    ...(call.widget?.pending === true ? { widget: { ...call.widget, input: event.input } } : {}),
                }))
                : called(view, { id: event.toolUseId, name: event.name, input: event.input, status: "running" });

            return { ...next, todos: nextTodos(view.todos, event.name, event.input) };
        }
        case "tool.returned":
            return relayNotice(setCall(view, event.toolUseId, (call) => returned(call, event.output, event.isError)), event);
        case "permission.asked":
        {
            const asked = setCall(view, event.toolUseId, (call) => ({ ...call, status: "awaiting_approval" }));
            const opening = [...view.turns].reverse().find((each) => each.kind === "said");
            const startedBy = opening?.kind === "said" ? opening.by : undefined;
            const turn: Turn = {
                kind: "approval",
                id: `approval:${event.requestId}`,
                requestId: event.requestId,
                toolUseId: event.toolUseId,
                toolName: event.toolName,
                input: event.input,
                canAlwaysAllow: event.canAlwaysAllow === true,
                ...(event.rules === undefined ? {} : { rules: event.rules }),
                ...(startedBy === undefined ? {} : { startedBy }),
                ...(event.widening === undefined ? {} : { widening: event.widening }),
            };

            return { ...asked, status: "waiting", turns: [...asked.turns, turn] };
        }
        case "permission.answered":
            return answered(view, event.requestId, event.decision);
        case "question.asked":
        {
            const asked = setCall(view, event.toolUseId, (call) => ({ ...call, status: "awaiting_approval" }));
            const opening = [...view.turns].reverse().find((each) => each.kind === "said");
            const startedBy = opening?.kind === "said" ? opening.by : undefined;
            const turn: Turn = {
                kind: "question",
                id: `question:${event.requestId}`,
                requestId: event.requestId,
                toolUseId: event.toolUseId,
                questions: event.questions,
                ...(startedBy === undefined ? {} : { startedBy }),
            };

            return { ...asked, status: "waiting", turns: [...asked.turns, turn] };
        }
        case "question.answered":
        {
            const question = view.turns.find((turn) => turn.kind === "question" && turn.requestId === event.requestId);
            const settled = mapTurns(view, (turn) => (turn.kind === "question" && turn.requestId === event.requestId
                ? { ...turn, answers: event.answers, ...(event.skipped === true ? { skipped: true } : {}) }
                : turn));
            const next = question === undefined || question.kind !== "question" ? settled : setCall(settled, question.toolUseId, (call) => ({ ...call, status: "running" }));

            return { ...next, status: "running" };
        }
        case "hook":
            return { ...view, hooks: [...view.hooks, event.name] };
        case "sdk.other":
            return view;
        case "files.changed":
            return event.files.length === 0
                ? view
                : { ...view, turns: [...view.turns, { kind: "changes", id: `changes:${view.turns.length}`, files: event.files, patch: event.patch }] };
        case "app.widget":
        {
            const { kind: _kind, toolUseId, ...widget } = event;

            return setCall(view, toolUseId, (call) => ({ ...call, widget: { ...widget, ...(call.widget?.state === undefined ? {} : { state: call.widget.state }) } }));
        }
        case "app.state":
        {
            const stored = setCall(view, event.toolUseId, (call) => (call.widget === undefined ? call : { ...call, widget: { ...call.widget, state: event.state } }));
            const appId = callOf(view, event.toolUseId)?.widget?.appId;
            const content = modelContentOf(event.state);

            return appId === undefined ? stored : withContext(stored, { appId, toolUseId: event.toolUseId, source: "state", text: content.text, ...(content.images.length === 0 ? {} : { images: content.images }) });
        }
        case "app.context":
            return withContext(view, { appId: event.appId, toolUseId: event.toolUseId, text: event.text });
        case "app.call":
            return appCalled(view, event);
        case "app.input":
            return setCall(view, event.toolUseId, (call) => (call.inputPartial !== true
                ? call
                : { ...call, input: event.arguments, ...(call.widget?.pending === true ? { widget: { ...call.widget, input: event.arguments } } : {}) }));
        case "app.file":
            return view;
        case "turn.interrupted":
        {
            const withdrawn = view.turns
                .filter((turn) => (turn.kind !== "approval" || turn.decision !== undefined) && (turn.kind !== "question" || turn.answers !== undefined))
                .map((turn) => (turn.kind === "calls"
                    ? { ...turn, calls: turn.calls.map((call) => (call.status === "running" || call.status === "awaiting_approval" ? cancel({ ...call, status: "failed" as const }, "turn interrupted") : call)) }
                    : turn));

            return { ...view, status: "finished", background: [], turns: [...withdrawn, { kind: "notice", id: `notice:${view.turns.length}`, text: "멈췄어요" }] };
        }
        // ⚠ 끊긴 턴은 끝나지 않았다. 사람의 답을 기다리느라 멈췄으면 기다리는 중이고, 아니면 다음 조각이 이어 간다
        case "turn.sliced":
            return { ...view, status: event.reason === "approval" ? "waiting" : "running" };
        case "session.finished":
            // ⚠ 백그라운드 작업은 비우지 않는다. SDK 는 작업이 남으면 답을 끝낸 뒤에도 흐름을 열어 두고, 작업이 끝나면 빈 목록을
            //    보낸 뒤 다시 깨어 답한다(2026-11-05 녹화). 그 다음 `session.finished` 의 비용은 같은 흐름의 누계다
            return {
                ...view,
                status: event.isError ? "failed" : "finished",
                result: {
                    isError: event.isError,
                    costUsd: event.costUsd,
                    durationMs: event.durationMs,
                    turns: event.turns,
                    inputTokens: event.usage.input + event.usage.cacheRead + event.usage.cacheWrite,
                    outputTokens: event.usage.output,
                },
            };
        case "session.failed":
            return { ...view, status: "failed", background: [], error: event.message };
    }
};

export const fold = (events: ReadonlyArray<SessionEvent>): SessionView => events.reduce(reduce, initialView);

/** 사람의 답을 기다리는 질문. 없으면 `undefined` */
export const pendingApproval = (view: SessionView): Extract<Turn, { kind: "approval" }> | undefined =>
    view.turns.find((turn): turn is Extract<Turn, { kind: "approval" }> => turn.kind === "approval" && turn.decision === undefined);

/** 사람의 답을 기다리는 객관식 질문. 없으면 `undefined` */
export const pendingQuestion = (view: SessionView): Extract<Turn, { kind: "question" }> | undefined =>
    view.turns.find((turn): turn is Extract<Turn, { kind: "question" }> => turn.kind === "question" && turn.answers === undefined);

/** 턴이 실행 중인가. 실행되는 동안 보낸 메시지는 대기열로 간다 */
export const isBusy = (view: SessionView): boolean => view.status === "starting" || view.status === "running" || view.status === "waiting";
