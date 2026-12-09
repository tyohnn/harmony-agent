/**
 * DOCX 를 docx-preview 로 쪽 모양의 HTML 로 그린다.
 *
 * ⚠ 문서에 든 HTML 조각(`altChunk`)은 그리지 않는다. 그 조각은 프레임 안에서 다시 iframe 으로 서는데, 미리 보기에 남의 HTML 을 실행할 이유가 없다.
 * ⚠ 링크는 누르지 못하게 한다. 문서가 적은 주소(`javascript:` 도 될 수 있다)로 프레임이 옮겨 가면 미리 보기가 사라지고, 프레임 안에서 그 주소가 실행된다.
 *    `href` 는 삭제해 두고 주소는 툴팁으로만 보인다.
 */
export const renderDocx = async (bytes: ArrayBuffer, container: HTMLElement): Promise<void> =>
{
    const { renderAsync } = await import("docx-preview");
    const styles = document.createElement("div");

    container.append(styles);
    await renderAsync(bytes, container, styles, {
        inWrapper: true,
        ignoreLastRenderedPageBreak: true,
        renderAltChunks: false,
        renderComments: false,
        renderChanges: false,
        useBase64URL: false,
        experimental: false,
    });

    for (const link of Array.from(container.querySelectorAll("a[href]")))
    {
        const href = link.getAttribute("href") ?? "";

        link.removeAttribute("href");

        if (!href.startsWith("#") && href !== "")
        {
            link.setAttribute("title", href);
        }
    }
};
