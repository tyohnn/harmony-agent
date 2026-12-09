/**
 * 마크다운의 그림(`![alt](src)`)을 어떻게 그릴지(2026-11-23, 보안 리뷰). 모델의 답 · 작업의 브리프처럼 남이 쓴 글의 그림은 보는 사람의 브라우저가
 * 열자마자 그 주소로 요청을 보낸다. 바깥 주소면 드라이브 · 앱의 바깥 판정을 지나지 않고 「누가 언제 열었는지」가 그 주소로 샌다.
 *
 * ⚠ 그림으로 그리는 것은 이 창의 경로(같은 출처) · `data:image/` · `blob:` 뿐이다. 바깥 주소는 누르면 여는 링크 글로 바꾼다.
 * ⚠ 같은 출처의 절대 주소(`https://이-창/…`)도 링크로 둔다. 서버가 그릴 때는 창의 출처를 몰라 브라우저와 다르게 그리면 화면이 어긋난다.
 */
export type MarkdownImage =
    | { readonly kind: "image"; readonly src: string; readonly alt: string }
    | { readonly kind: "link"; readonly href: string; readonly text: string }
    | { readonly kind: "text"; readonly text: string };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export const markdownImage = (src: string | undefined, alt: string): MarkdownImage =>
{
    if (src === undefined || src.trim() === "")
    {
        return { kind: "text", text: alt };
    }

    if (/^data:/i.test(src))
    {
        return /^data:image\//i.test(src) ? { kind: "image", src, alt } : { kind: "text", text: alt };
    }

    if (/^blob:/i.test(src))
    {
        return { kind: "image", src, alt };
    }

    if (SCHEME.test(src) || src.startsWith("//"))
    {
        return { kind: "link", href: src, text: alt === "" ? src : alt };
    }

    return { kind: "image", src, alt };
};
