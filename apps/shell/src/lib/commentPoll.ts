/**
 * 화면 댓글을 다시 읽는 간격(2026-11-11, 6단계). 댓글은 세션의 사건이 아니라(모델 · 앱의 웹훅에 가지 않는다) 사건의 흐름으로 밀어 주지 않고,
 * 보는 동안 창이 몇 초마다 다시 읽는다. 서버를 여럿 띄워도 장부만 읽으면 되어 그대로 돈다.
 *
 * ⚠ 탭이 가려졌거나 세션에 선 앱 화면이 없으면 읽지 않는다. 보지 않는 동안 창구를 두드리지 않는다. 읽기가 거절되면(볼 수 없게 된 세션) 멈춘다.
 */
export const COMMENT_POLL_MS = 4_000;

export const commentPollMs = ({ visible, widgets, refused = false }: { readonly visible: boolean; readonly widgets: number; readonly refused?: boolean }): number | undefined =>
    (visible && widgets > 0 && !refused ? COMMENT_POLL_MS : undefined);

/** 다시 읽기를 멈출 실패인가. 볼 수 없게 된 세션(401 · 403 · 404)이다. 네트워크 · 서버의 실패는 다시 읽는다 */
export const refusedRead = (status: number | undefined): boolean => status === 401 || status === 403 || status === 404;

/**
 * 댓글 층이 선 화면의 등록 수. 같은 화면을 여러 자리(대화 안 · 크게 보기 · 사이드 패널)가 함께 등록할 수 있어 화면마다 수를 센다.
 * 0 이 된 화면은 지운다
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
 * 버전 창구의 답으로 스레드 목록을 다시 읽을지 정한다(2026-11-11). 몇 초마다 묻는 것은 가벼운 버전이고, 목록은 버전이 아는 것과 다를 때만 읽는다.
 *
 * ⚠ 처음 받은 버전(아는 것이 없을 때)도 다시 읽는다. 세션을 열 때의 읽기와 첫 버전 사이에 단 댓글을 놓치지 않는다. 버전은 목록보다 먼저 물어서,
 *    그사이 바뀐 것은 읽은 목록에 들거나 다음 버전이 다시 달라 읽힌다.
 */
export const versionChanged = (known: string | undefined, got: string): boolean => known !== got;

/** 다시 읽은 뒤 알게 된 버전. 읽기가 실패하면 아는 버전을 그대로 두어 다음 물음에 다시 읽는다 */
export const knownVersion = (known: string | undefined, got: string, reloaded: boolean): string | undefined => (reloaded ? got : known);
