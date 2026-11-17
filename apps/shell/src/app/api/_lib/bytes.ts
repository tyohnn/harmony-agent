/**
 * 바이트를 내주는 창구가 함께 붙이는 헤더(드라이브의 받기 · 스킬 버전의 파일).
 *
 * ⚠ 모든 응답에 `nosniff` 와 샌드박스 CSP 를 붙인다. 업로드한 HTML 이 셸의 쿠키로 실행되지 못하게 한다.
 */
export const SAFE_HEADERS = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'", "Cache-Control": "private, no-store" };

/** `Content-Disposition` 의 파일 이름. 한글 이름은 RFC 5987 의 `filename*` 로 담는다 */
export const disposition = (kind: "inline" | "attachment", path: string): string =>
{
    const name = path.split("/").at(-1) ?? path;
    const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");

    return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
};
