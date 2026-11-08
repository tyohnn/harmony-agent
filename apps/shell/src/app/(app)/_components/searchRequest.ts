"use client";

/**
 * 맨 위 띠의 검색칸이 사이드바의 검색 창(⌘K)을 여는 부름. 창과 목록은 사이드바(`SideNav`)가 갖는다.
 *
 * ⚠ 사이드바가 아직 받을 준비가 안 됐을 때(목록이 오기 전) 누른 것도 잃지 않는다. 부름을 남겨 두고, 사이드바가 서자마자
 *    `takeSearchRequest` 로 꺼내 창을 연다.
 */
const EVENT = "shell-search";

let requested = false;

export const requestSearch = (): void =>
{
    requested = true;
    window.dispatchEvent(new Event(EVENT));
};

/** 남은 부름이 있었으면 `true` 이고, 부름을 지운다 */
export const takeSearchRequest = (): boolean =>
{
    const was = requested;

    requested = false;

    return was;
};

/** 부름을 받는다. 받을 때마다 남은 부름을 지운다. 끊는 함수를 돌려준다 */
export const onSearchRequest = (open: () => void): (() => void) =>
{
    const listener = (): void =>
    {
        takeSearchRequest();
        open();
    };

    window.addEventListener(EVENT, listener);

    return () => window.removeEventListener(EVENT, listener);
};
