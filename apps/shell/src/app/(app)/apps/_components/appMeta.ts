/**
 * 앱 목록의 줄과 앱 상세의 머리에 서는 회색 한 줄의 글. 화면이 따로 이어 붙이지 않고 여기서 한 번만 짓는다.
 *
 * ⚠ 비어 있는 칸은 건너뛴다. 이어 붙인 점(·)이 맨 앞이나 맨 뒤에 남지 않는다.
 */
const DOT = " · ";

const present = (parts: ReadonlyArray<string | undefined>): ReadonlyArray<string> => parts.filter((part): part is string => part !== undefined && part.trim() !== "");

/** 목록 줄의 회색 글: 「만든 곳 · 설명」. 둘 다 없으면 서버 주소를 보인다 */
export const rowSubtitle = (input: { readonly publisher?: string | undefined; readonly description?: string | undefined; readonly fallback: string }): string =>
{
    const parts = present([input.publisher, input.description]);

    return parts.length === 0 ? input.fallback : parts.join(DOT);
};

/** 서버 주소에서 호스트만 뽑는다. 주소가 아니면 받은 글을 그대로 낸다 */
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

/** 상세 오른쪽 칸의 「인증」. 연결 상태를 읽지 못했으면 칸을 세우지 않는다(`undefined`) */
export const authMeta = (info: { readonly protected: boolean; readonly method?: "api_key"; readonly methods?: ReadonlyArray<"oauth" | "api_key"> } | undefined): string | undefined =>
{
    if (info === undefined)
    {
        return undefined;
    }

    if (!info.protected)
    {
        return "필요 없음";
    }

    const methods = info.methods ?? (info.method === "api_key" ? ["api_key"] : ["oauth"]);

    // ⚠ 실물 Claude 의 「Sign-in required」처럼 무엇이 필요한지 문장으로 적는다(화면 글 리뷰 2026-11-17: OAuth 는 업계 약어)
    return methods.includes("oauth") ? (methods.includes("api_key") ? "로그인 또는 API 키 필요" : "로그인 필요") : "API 키 필요";
};

/** ISO 시각의 날짜만 「2026년 11월 16일」로 적는다. 시간대에 따라 날이 바뀌지 않게 글의 앞 열 자만 읽는다. 날짜가 아니면 `undefined` 다 */
export const dateLabel = (iso: string): string | undefined =>
{
    const found = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);

    return found === null ? undefined : `${found[1]}년 ${Number(found[2])}월 ${Number(found[3])}일`;
};
