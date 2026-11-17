import { describeCall } from "./describe";
import { shownTodos } from "./tasks";
import type { Call, SessionView, Turn } from "./view";

/**
 * 세션이 지금 무엇을 하는지. 실행 중 표시의 문구다(화면 사진, 2026-11-05).
 *
 * ⚠ **실행 중 표시는 두 모양이다.** 도구가 실행되면 「Showing the deployment's memory files 32분 23초 ▸」처럼 도구의 설명 뒤에
 *    걸린 시간을 적고(`tool`), 모델이 생각하면 「32분 48초 · 19.5k 토큰 · 생각 중」처럼 걸린 시간과 토큰 뒤에 무엇을 하는지
 *    적는다(`status`).
 * ⚠ 펼칠 표(▸)는 도구의 설명이 있을 때만 단다. 설명 없이 실행되는 명령은 실물이 「실행 중 명령어」로 보이고 ▸ 가 없었다.
 *    설명 없이 실행되는 다른 도구는 사진에 없어서 도구 이름과 대상(`Read(README.md)`)으로 보인다. 추측이다.
 * ⚠ 실행되는 호출은 이번 턴(사람의 마지막 메시지 뒤)에서만 찾는다. 지난 턴에 답을 받지 못한 호출이 다음 턴에 보이면 안 된다.
 */
export type Activity =
    | { readonly kind: "tool"; readonly label: string; readonly more: boolean }
    | { readonly kind: "status"; readonly label: string };

const RUNNING_COMMAND = "실행 중 명령어";

/** 이번 턴의 줄. 사람의 마지막 메시지 뒤에 선 것들이다 */
const thisTurn = (view: SessionView): ReadonlyArray<Turn> =>
{
    const start = view.turns.reduce((last, turn, index) => (turn.kind === "said" ? index : last), -1);

    return view.turns.slice(start + 1);
};

const callsOf = (turns: ReadonlyArray<Turn>): ReadonlyArray<Call> => turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []));

const toolActivity = (call: Call): Activity =>
{
    const description = call.input["description"];

    if (typeof description === "string" && description !== "")
    {
        return { kind: "tool", label: description, more: true };
    }

    return { kind: "tool", label: call.name === "Bash" ? RUNNING_COMMAND : describeCall(call.name, call.input), more: false };
};

export const currentActivity = (view: SessionView): Activity =>
{
    if (view.status === "waiting")
    {
        return { kind: "status", label: "승인을 기다리는 중" };
    }

    const running = callsOf(thisTurn(view)).filter((call) => call.status === "running").at(-1);

    if (running !== undefined)
    {
        return toolActivity(running);
    }

    return { kind: "status", label: shownTodos(view.todos).find((todo) => todo.status === "in_progress")?.activeForm ?? "생각 중" };
};

/** 실행 중 표시의 문구만 필요할 때 쓴다 */
export const activityLabel = (view: SessionView): string => currentActivity(view).label;

/**
 * 이번 턴에 모델이 쓴 토큰의 추정. 실행 중 표시의 「19.5k 토큰」이다.
 *
 * ⚠ **추정이다.** 실물의 수는 이번 턴에 모델이 내보낸 토큰으로 보인다(30분 넘게 실행된 턴이 19.5k 였다. 추측이다).
 *    그런데 이벤트에는 턴 중간의 출력 토큰이 오지 않는다. `context.measured` 는 모델 호출 한 번이 읽은 문맥의 크기라서
 *    이번 턴의 수가 아니고, `session.finished` 의 출력 토큰은 턴이 끝나야 온다. 그래서 이번 턴에 모델이 쓴 텍스트(답의 텍스트와
 *    도구 호출의 입력)의 글자 수를 4 로 나눠 추정한다. 생각(thinking)의 텍스트는 이벤트에 오지 않아 빠지므로 실물보다 작게 나온다.
 * ⚠ 이벤트가 출력 토큰을 담게 되면(`message_delta` 의 `usage.output_tokens`) 이 추정을 그 수로 바꾼다.
 */
export const turnTokens = (view: SessionView): number =>
{
    const characters = thisTurn(view).reduce((sum, turn) =>
    {
        if (turn.kind === "replied")
        {
            return sum + turn.text.length;
        }

        return turn.kind === "calls" ? sum + turn.calls.reduce((inner, call) => inner + JSON.stringify(call.input).length, 0) : sum;
    }, 0);

    return Math.round(characters / 4);
};
