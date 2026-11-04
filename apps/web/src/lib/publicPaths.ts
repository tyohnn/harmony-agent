/**
 * 로그인하지 않아도 보이는 주소. 미들웨어(`middleware.ts`)가 이 판정으로 로그인하지 않은 사람을 로그인 화면으로 보낸다.
 *
 * ⚠ **안내이지 자물쇠가 아니다.** 데이터는 조회마다 관문(`appRead` · `appAction`)이 지킨다. 그래도 셸 안쪽 화면이 공개로 답하면
 *    틀이 로그인 없이 그려지므로, 판정을 순수 함수로 두고 단위 테스트로 잰다.
 */
// 뒤의 셋은 검색 엔진과 AI 가 읽는 파일이다(`app/robots.ts` · `app/sitemap.ts` · `app/llms.txt/route.ts`)
const PUBLIC_PATHS = ["/login", "/no-access", "/auth", "/blog", "/docs", "/changelog", "/privacy", "/terms", "/robots.txt", "/sitemap.xml", "/llms.txt"];

/** 모듈이 내는 공개 화면. 코어의 목록과 갈라 두어 모듈을 떼면 그 줄만 걷힌다 */
const MODULE_PUBLIC_PATHS: ReadonlyArray<string> = [
];

/**
 * 로그인하지 않아도 보이는 자리. 첫 화면(`/`)과 블로그 · 문서 · 새 소식, 개인정보 처리방침 · 이용약관이 공개다.
 * ⚠ 뿌리 주소는 정확히 `/` 만 공개다. 앞마디로 대조하면 모든 주소가 공개가 된다.
 * ⚠ 셸 안쪽 화면과 겹치는 앞마디를 더하면 그 화면이 로그인 없이 열린다. `publicPaths.test.ts` 가 막는다.
 */
export const isPublic = (pathname: string): boolean =>
    pathname === "/" || [...PUBLIC_PATHS, ...MODULE_PUBLIC_PATHS].some((path) => pathname === path || pathname.startsWith(`${path}/`));
