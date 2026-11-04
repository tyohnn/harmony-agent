import { shownTodos } from "./tasks";
import type { SessionView } from "./view";

/**
 * 세션이 지금 무엇을 하는지. 도는 중 표시의 글이다.
 *
 * ⚠ 도는 중 표시는 실물처럼 도는 도구 호출의 설명(`description`)을 보인다(화면 사진: 「Running all checks and e2e on committed …」).
 *    설명이 없으면 진행 중인 작업의 진행형을, 그것도 없으면 「생각 중」을 보인다.
 */
export const activityLabel = (view: SessionView): string =>
{
    if (view.status === "waiting")
    {
        return "승인을 기다리는 중";
    }

    const running = view.turns
        .flatMap((turn) => (turn.kind === "calls" ? turn.calls : []))
        .filter((call) => call.status === "running")
        .at(-1);
    const description = running?.input["description"];

    if (typeof description === "string" && description !== "")
    {
        return description;
    }

    return shownTodos(view.todos).find((todo) => todo.status === "in_progress")?.activeForm ?? "생각 중";
};
