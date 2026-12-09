/**
 * 마지막에 연 프로젝트(2026-11-20). 「홈」(`/sessions`)은 이 프로젝트로 가고, 없으면 그 사람의 기본 프로젝트로 간다(`nav.ts` 의 `homeLanding`).
 *
 * ⚠ **쿠키에 둔다.** 프록시(`src/proxy.ts`)가 프로젝트 화면(`/projects/<번호>`)으로 오는 이동마다 이 쿠키에 번호를 적는다. 화면은 렌더 중에 쿠키를
 *    쓰지 못하고, DB 에 두면 화면을 옮길 때마다 쓰기가 하나 는다. 브라우저마다의 편의라 잃어도 기본 프로젝트로 간다.
 * ⚠ 미리 읽기(prefetch)는 연 것이 아니라 적지 않는다(`isPrefetch`). 사이드바의 카드마다 미리 읽기가 와서 적으면 마지막 카드가 마지막에 연 프로젝트가 된다.
 * ⚠ 볼 수 없게 된 프로젝트(다른 조직 · 빠진 비공개 프로젝트)의 번호가 남아 있어도 `homeLanding` 이 목록에 없는 번호로는 가지 않는다.
 */
export const LAST_PROJECT_COOKIE = "os-last-project";

/** 쿠키를 두는 기한(초). 브라우저를 닫아도 남게 1년이다 */
export const LAST_PROJECT_MAX_AGE = 60 * 60 * 24 * 365;

/** 프로젝트 화면의 주소면 그 번호를, 아니면 `undefined` 를 돌려준다. 프로젝트 목록(`/projects`)과 그 아래의 다른 주소는 프로젝트를 연 것이 아니다 */
export const projectOfPath = (pathname: string): string | undefined =>
{
    const match = /^\/projects\/([^/]+)\/?$/.exec(pathname);

    return match?.[1] === undefined ? undefined : decodeURIComponent(match[1]);
};

/** 미리 읽기 요청인가. Next 의 라우터와 브라우저의 미리 읽기 머리를 본다 */
export const isPrefetch = (header: (name: string) => string | null): boolean =>
    header("next-router-prefetch") !== null || header("purpose") === "prefetch" || (header("sec-purpose") ?? "").includes("prefetch");
