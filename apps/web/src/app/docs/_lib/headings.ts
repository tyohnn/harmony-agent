/**
 * 문서 본문의 제목에서 앵커와 「이 페이지에서」 목차를 짓는다. 본문을 그리는 쪽(`DocMarkdown`)과 목차가 같은 함수로 앵커를 지어야
 * 목차를 누르면 그 제목으로 간다.
 */
export type TocEntry = {
    readonly id: string;
    readonly text: string;
    readonly depth: 2 | 3;
};

/** 제목의 글을 앵커로 바꾼다. 한글 · 영문 · 숫자는 남기고, 띄어쓰기는 `-` 로, 나머지 기호는 지운다 */
export const slugify = (text: string): string =>
    text
        .trim()
        .toLowerCase()
        .replace(/`/g, "")
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");

/**
 * 같은 이름의 제목이 둘 이상이면 뒤의 것에 `-2` · `-3` 을 붙인다. 문서 하나를 그리는 동안 하나를 만들어 차례로 부른다.
 */
export const anchorMaker = (): ((text: string) => string) =>
{
    const seen = new Map<string, number>();

    return (text) =>
    {
        const base = slugify(text) || "section";
        const count = (seen.get(base) ?? 0) + 1;

        seen.set(base, count);

        return count === 1 ? base : `${base}-${count}`;
    };
};

/** 인라인 마크다운(링크 · 굵게 · 코드)을 걷어 사람이 읽는 글만 남긴다 */
export const plainHeading = (text: string): string =>
    text
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, "$1")
        .replace(/`([^`]*)`/g, "$1")
        .trim();

/**
 * 본문의 `##` · `###` 제목을 차례로 읽는다. 펜스 코드(```) 안의 `#` 줄은 제목이 아니다.
 * `#` 하나짜리 제목은 페이지의 제목이 따로 서므로 목차에 넣지 않지만, 앵커의 차례를 맞추려고 함께 센다.
 */
export const tocOf = (markdown: string): ReadonlyArray<TocEntry> =>
{
    const anchor = anchorMaker();
    const entries: Array<TocEntry> = [];
    let fence: string | undefined;

    for (const line of markdown.split("\n"))
    {
        const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);

        if (fenceMatch !== null)
        {
            const marker = fenceMatch[1] ?? "";

            if (fence === undefined)
            {
                fence = marker;
            }
            else if (marker.startsWith(fence))
            {
                fence = undefined;
            }

            continue;
        }

        if (fence !== undefined)
        {
            continue;
        }

        const heading = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);

        if (heading === null)
        {
            continue;
        }

        const depth = (heading[1] ?? "").length;
        const text = plainHeading(heading[2] ?? "");
        const id = anchor(text);

        if (depth === 2 || depth === 3)
        {
            entries.push({ id, text, depth });
        }
    }

    return entries;
};
