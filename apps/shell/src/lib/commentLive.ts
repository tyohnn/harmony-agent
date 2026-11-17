/**
 * 화면 댓글이 바뀌었다는 신호를 받는 규칙(2026-11-12). 다른 사람이 단 댓글과 에이전트의 답은 세션 단위 신호(`GET /api/sessions/[id]/comments/changes`, SSE)가 알리고,
 * 신호에는 새 버전과 스레드 줄이 담겨 오고 브라우저가 그대로 둔다(`commentsFrameOf`). 시계로 창구를 다시 호출하지 않는다(`.claude/rules/data-fetching.md`).
 * 신호마다 `router.refresh()` 로 세션 화면 전체를 다시 그리거나 받은 쪽이 따로 창구를 호출하지 않는 이유: 턴이 끝난 직후 서버가 다시 그리는 요청들과 연결 · 서버를 두고 다퉈
 *    에이전트의 답이 몇 초 늦게 섰다(e2e 에서 측정한 값).
 *
 * ⚠ 탭이 가려졌거나 세션에 선 앱 화면이 없으면 신호를 받지 않는다. 보지 않는 동안 흐름을 열어 두지 않는다. 다시 보이면 연결이 새로 열리고, 열자마자 서버가
 *    그린 값의 버전과 비교해 그사이 바뀐 것을 알린다.
 * ⚠ **댓글 모드를 켠 동안만 받는다**(`commenting`). 스레드는 댓글 모드에서만 핀 · 목록 · 스레드 칸으로 보이므로 꺼 둔 동안 흐름을 열 이유가 없다. 흐름 하나는
 *    HTTP/1.1 에서 주소(호스트)당 6개뿐인 연결 하나를 길게 차지하므로(탭마다 셸 · 세션 이벤트의 흐름이 이미 둘이다) 필요한 때만 연다. 켜면 열자마자 비교해 그사이 바뀐 것을 알린다.
 * ⚠ 버전이 없으면(읽지 못한 세션 · 볼 수 없는 세션) 구독하지 않는다.
 */
export const liveWanted = ({ visible, widgets, commenting, version }: { readonly visible: boolean; readonly widgets: number; readonly commenting: boolean; readonly version: string | undefined }): boolean =>
    visible && widgets > 0 && commenting && version !== undefined;

/**
 * 댓글 층이 선 화면의 등록 수. 같은 화면을 여러 위치(대화 안 · 크게 보기 · 사이드 패널)가 함께 등록할 수 있어 화면마다 수를 센다.
 * 0 이 된 화면은 삭제한다
 */
export const withWatch = (current: ReadonlyMap<string, number>, toolUseId: string, delta: 1 | -1): ReadonlyMap<string, number> =>
{
    const next = new Map(current);
    const count = (current.get(toolUseId) ?? 0) + delta;

    if (count > 0)
    {
        next.set(toolUseId, count);
    }
    else
    {
        next.delete(toolUseId);
    }

    return next;
};

/** 댓글 층이 하나라도 선 화면의 수 */
export const watchCount = (current: ReadonlyMap<string, number>): number => current.size;

/**
 * 턴이 끝난 뒤 에이전트의 답을 기다리는 시간(ms). 커널은 턴이 끝났다는 이벤트를 낸 뒤에 답을 스레드에 단다(`turns.ts` 의 턴 끝).
 * 답이 달리면 신호가 알리고, 이 시간이 지나도 답이 없으면 그 턴은 답하지 못한 것이다. 「답이 없다」는 이벤트가 아니라 이벤트가 없는 것이라 한 번의 기한으로만 판정한다.
 */
export const ANSWER_WAIT_MS = 7_300;

/**
 * 에이전트를 멘션한 스레드의 처지(2b). 호출한 스레드가 없으면 `none`, 턴이 실행되는 중이면 `answering`(「…가 답하는 중이에요」),
 * 턴이 끝났는데 답이 아직이면 기한 안에는 `settling`(아무것도 보이지 않는다), 기한이 지나면 `gave-up`(「…가 답하지 못했어요」)이다.
 *
 * ⚠ 답이 달리면 `awaiting` 이 꺼져(마지막 댓글이 에이전트의 것이다) 어느 처지든 `none` 으로 돌아온다. 실패하거나 멈춘 턴은 답을 달지 않는다.
 */
export type AnswerState = "none" | "answering" | "settling" | "gave-up";

export const answerState = ({ awaiting, busy, waited }: { readonly awaiting: boolean; readonly busy: boolean; readonly waited: boolean }): AnswerState =>
{
    if (!awaiting)
    {
        return "none";
    }

    if (busy)
    {
        return "answering";
    }

    return waited ? "gave-up" : "settling";
};
