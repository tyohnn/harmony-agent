/**
 * 앱 목록의 줄과 앱 상세의 헤더에 서는 회색 한 줄의 텍스트. 화면이 따로 이어 붙이지 않고 여기서 한 번만 짓는다.
 *
 * ⚠ 비어 있는 칸은 건너뛴다. 이어 붙인 점(·)이 맨 앞이나 맨 뒤에 남지 않는다.
 */
const DOT = " · ";

const present = (parts: ReadonlyArray<string | undefined>): ReadonlyArray<string> => parts.filter((part): part is string => part !== undefined && part.trim() !== "");

/** 목록 줄의 회색 텍스트: 「만든 곳 · 설명」. 둘 다 없으면 서버 주소를 보인다 */
export const rowSubtitle = (input: { readonly publisher?: string | undefined; readonly description?: string | undefined; readonly fallback: string }): string =>
{
    const parts = present([input.publisher, input.description]);

    return parts.length === 0 ? input.fallback : parts.join(DOT);
};

/** 상세 헤더의 회색 텍스트: 「만든 곳 · 버전 · 스킬 N」 */
export const detailSubtitle = (input: { readonly publisher: string; readonly version: string; readonly skills: number }): string =>
    present([input.publisher, `버전 ${input.version}`, input.skills === 0 ? undefined : `스킬 ${input.skills}`]).join(DOT);

/** 탭 이름. 셀 것이 없으면 숫자를 붙이지 않는다 */
export const tabLabel = (name: string, count: number): string => (count === 0 ? name : `${name} ${count}`);

/** 서버 주소에서 호스트만 뽑는다. 주소가 아니면 받은 문자열을 그대로 낸다 */
export const hostOf = (url: string): string =>
{
    try
    {
        return new URL(url).host;
    }
    catch
    {
        return url;
    }
};

/** 스킬로 들어온 상세 헤더의 회색 텍스트: 「만든 곳에서 · 버전 · Skills N개 · 3분 전 업데이트됨」. `updated` 는 지금 시각을 모를 때 빈 문자열이다 */
export const skillDetailSubtitle = (input: { readonly publisher: string; readonly version: string; readonly skills: number; readonly updated: string }): string =>
    present([`${input.publisher}에서`, input.version, input.skills === 0 ? undefined : `스킬 ${input.skills}개`, input.updated === "" ? undefined : `${input.updated} 업데이트됨`]).join(DOT);

/** 게시한 지 이레가 안 됐으면 새 것이다. 시각을 모르면(`now` 가 0) 아니다 */
export const NEW_DAYS = 7;

export const isNewListing = (publishedAt: string, now: number): boolean =>
{
    const at = Date.parse(publishedAt);

    return now !== 0 && !Number.isNaN(at) && now - at < NEW_DAYS * 24 * 60 * 60 * 1000;
};
