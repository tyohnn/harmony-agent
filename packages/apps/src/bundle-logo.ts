/**
 * 앱 패키지의 로고(스토어의 앱 탭 · 설치한 앱). 패키지의 `plugin.json` 이 가리키는 그림 한 장을 버전에 담는다.
 *
 * ⚠ 받는 것은 PNG · JPEG · WebP · SVG 이고 256KB 까지다. 형식은 이름이 아니라 바이트의 헤더로 구분한다.
 * ⚠ SVG 는 스크립트 · `foreignObject` · 이벤트 속성 · `javascript:` · 바깥 주소 · 엔티티 선언이 있으면 받지 않는다. 셸은 로고를 `<img>` 로만
 *    그리고, 창구도 샌드박스 CSP 를 걸어 내보낸다. 거르는 것은 그 위에 한 겹 더한 것이다.
 */
export type LogoType = "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";

/** 버전에 담는 로고. 바이트는 base64 로 둔다 */
export interface BundleLogo
{
    readonly contentType: LogoType;
    readonly base64: string;
}

/** 로고 한 장의 크기 한도(바이트) */
export const LOGO_LIMIT = 256 * 1024;

export type LogoCheck = { readonly ok: true; readonly contentType: LogoType } | { readonly ok: false; readonly reason: string };

const startsWith = (bytes: Uint8Array, head: ReadonlyArray<number>, at = 0): boolean => head.every((byte, index) => bytes[at + index] === byte);

const ascii = (text: string): ReadonlyArray<number> => [...text].map((char) => char.charCodeAt(0));

const UNSAFE_SVG = /<script|<foreignObject|<!ENTITY|\son[a-z]+\s*=|javascript:|(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/)/i;

const svgOf = (bytes: Uint8Array): LogoCheck | undefined =>
{
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);

    if (!/<svg[\s>]/i.test(text))
    {
        return undefined;
    }

    return UNSAFE_SVG.test(text)
        ? { ok: false, reason: "로고 SVG 에 스크립트나 바깥 주소가 있어요. 그림만 남겨 주세요." }
        : { ok: true, contentType: "image/svg+xml" };
};

/** 로고의 바이트를 검사한다. 헤더로 형식을 구분하고, 크기와 SVG 의 안전을 본다 */
export const checkLogo = (bytes: Uint8Array): LogoCheck =>
{
    if (bytes.byteLength === 0)
    {
        return { ok: false, reason: "로고 파일이 비어 있어요." };
    }

    if (bytes.byteLength > LOGO_LIMIT)
    {
        return { ok: false, reason: "로고가 너무 커요(256KB 까지)." };
    }

    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    {
        return { ok: true, contentType: "image/png" };
    }

    if (startsWith(bytes, [0xff, 0xd8, 0xff]))
    {
        return { ok: true, contentType: "image/jpeg" };
    }

    if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8))
    {
        return { ok: true, contentType: "image/webp" };
    }

    return svgOf(bytes) ?? { ok: false, reason: "로고는 PNG · JPEG · WebP · SVG 여야 해요." };
};

/**
 * 화면이 그릴 로고의 위치. 셸의 정적 파일(운영 카탈로그의 svgl 로고)이거나, 스토어 목록의 버전에 담긴 로고다.
 * 커널은 주소를 짓지 않고 위치만 넘기며, 셸이 주소로 바꾼다.
 */
export type AppLogo =
    | { readonly kind: "file"; readonly path: string }
    | { readonly kind: "listing"; readonly slug: string; readonly versionId: string };
