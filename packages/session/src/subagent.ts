import type { SessionEvent } from "./events";

/**
 * 하위 에이전트 하나의 이벤트만 선택해, 그 에이전트가 이 세션의 주인인 것처럼 칸을 떼어 돌려준다. 백그라운드 작업 사이드 패널에서
 * 하위 에이전트 줄을 누르면 한 겹 들어가는 페이지가 이것을 `fold` 로 접어 그린다(2026-11-05 화면 사진).
 */
export const subagentEvents = (events: ReadonlyArray<SessionEvent>, toolUseId: string): ReadonlyArray<SessionEvent> =>
    events.flatMap((event): Array<SessionEvent> =>
    {
        if (!("parentToolUseId" in event) || event.parentToolUseId !== toolUseId)
        {
            return [];
        }

        const { parentToolUseId: _parent, ...own } = event;

        return [own];
    });
