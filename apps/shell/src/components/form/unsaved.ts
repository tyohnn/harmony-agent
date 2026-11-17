/**
 * 저장하지 않은 변경 사항의 문 지키기. 어느 안쪽 링크 누름을 가로챌지 정하는 순수 규칙과, 확인 다이얼로그의 상태 전이를 둔다.
 *
 * ⚠ 가로채는 것은 같은 출처의 다른 화면으로 가는 왼쪽 클릭뿐이다. 새 탭(`target` · 수정 키) · 다운로드 · 같은 화면의 해시 이동은 보내 준다.
 */
export interface ClickFacts
{
    readonly dirty: boolean;
    /** 눌린 `<a>` 의 `href` 속성 값(원문) */
    readonly href: string | null;
    readonly target: string | null;
    readonly download: boolean;
    readonly button: number;
    readonly modified: boolean;
    readonly defaultPrevented: boolean;
    /** 지금 화면의 주소 */
    readonly current: URL;
}

/** 가로챌 목적지(경로 + 질의 + 해시)를 돌려준다. 가로채지 않으면 `undefined` 다 */
export const interceptedDestination = (facts: ClickFacts): string | undefined =>
{
    if (!facts.dirty || facts.defaultPrevented || facts.href === null || facts.download || facts.modified || facts.button !== 0)
    {
        return undefined;
    }

    if (facts.target !== null && facts.target !== "" && facts.target !== "_self")
    {
        return undefined;
    }

    let destination: URL;

    try
    {
        destination = new URL(facts.href, facts.current);
    }
    catch
    {
        return undefined;
    }

    if (destination.origin !== facts.current.origin)
    {
        return undefined;
    }

    // 같은 화면의 해시 이동은 떠나는 것이 아니다
    if (destination.pathname === facts.current.pathname && destination.search === facts.current.search)
    {
        return undefined;
    }

    return `${destination.pathname}${destination.search}${destination.hash}`;
};

/** 확인 다이얼로그의 상태. 가로챈 목적지가 있으면 다이얼로그가 열려 있다 */
export interface GuardState
{
    readonly pending: string | null;
}

export type GuardAction = { readonly kind: "ask"; readonly href: string } | { readonly kind: "stay" } | { readonly kind: "leave" };

export const GUARD_IDLE: GuardState = { pending: null };

export const guardReducer = (state: GuardState, action: GuardAction): GuardState =>
{
    switch (action.kind)
    {
        case "ask":
            // 이미 묻는 중이면 처음 가로챈 목적지를 지킨다
            return state.pending === null ? { pending: action.href } : state;
        case "stay":
        case "leave":
            return GUARD_IDLE;
    }
};
