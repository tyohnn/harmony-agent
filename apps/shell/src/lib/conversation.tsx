import type { ConversationTurn } from "@os-playground/blocks/conversation";
import type { ToolCall } from "@os-playground/blocks/tool-calls";
import { approvalItems, approvalTitle, describeCall, formatInput, type Call, type Decision, type SessionView } from "@os-playground/session";

/**
 * 세션의 화면 상태를 대화 블록의 줄로 옮긴다.
 *
 * ⚠ **답한 승인은 줄로 세우지 않는다.** 승인 카드는 늘 단추를 그리므로 답한 뒤에도 남기면 다시 누를 수 있어 보인다.
 *    답의 결과는 그 도구 줄의 상태(돎 · 거부)가 보인다.
 * ⚠ 모델이 Bash 에 적은 `description` 이 있으면 그것을 줄의 제목으로 쓴다. 클로드 코드도 그렇게 보인다.
 */
const toToolCall = (call: Call): ToolCall =>
{
    const intent = call.input["description"];

    return {
        id: call.id,
        name: call.name,
        label: describeCall(call.name, call.input),
        ...(typeof intent === "string" && intent !== "" ? { intent } : {}),
        status: call.status,
        input: formatInput(call.input),
        ...(call.output === undefined ? {} : { output: call.output }),
    };
};

export const toConversation = (
    view: SessionView,
    respond: (requestId: string, decision: Decision) => void,
    answering: boolean,
): ReadonlyArray<ConversationTurn> =>
    view.turns.flatMap((turn): ReadonlyArray<ConversationTurn> =>
    {
        switch (turn.kind)
        {
            case "said":
                return [{ kind: "said", id: turn.id, body: turn.text }];
            case "replied":
                return [{ kind: "replied", id: turn.id, body: <p className="whitespace-pre-wrap">{turn.text}</p> }];
            case "calls":
                return [{ kind: "calls", id: turn.id, calls: turn.calls.map(toToolCall) }];
            case "approval":
                return turn.decision !== undefined
                    ? []
                    : [{
                        kind: "approval",
                        id: turn.id,
                        title: approvalTitle(turn.toolName, turn.input),
                        items: approvalItems(turn.input),
                        onApprove: () => respond(turn.requestId, "allow"),
                        onReject: () => respond(turn.requestId, "deny"),
                        pending: answering,
                    }];
            case "changes":
            case "notice":
                return [];
        }
    });

const STATUS_NOTE: Readonly<Record<SessionView["status"], string>> = {
    starting: "여는 중",
    running: "일하는 중",
    waiting: "승인을 기다려요",
    finished: "끝났어요",
    failed: "멈췄어요",
};

export const statusNote = (view: SessionView): string => STATUS_NOTE[view.status];

const count = new Intl.NumberFormat("ko-KR");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** 끝난 세션의 한 줄. 클로드 코드가 끝에 보이는 비용 · 시간 · 토큰을 따른다 */
export const resultLine = (view: SessionView): string | undefined =>
{
    const result = view.result;

    if (result === undefined)
    {
        return undefined;
    }

    return [
        view.model,
        `${result.turns}턴`,
        `${(result.durationMs / 1000).toFixed(1)}초`,
        usd.format(result.costUsd),
        `입력 ${count.format(result.inputTokens)} 토큰`,
        `출력 ${count.format(result.outputTokens)} 토큰`,
    ].filter((part) => part !== undefined).join(" · ");
};
