import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { DOC_PAGES } from "./nav";
import { tocOf, type TocEntry } from "./headings";

/**
 * 문서의 본문을 읽는다. 본문은 `apps/web/content/docs/<slug>.md` 이고, 빌드할 때 한 번 읽어 쪽째 굽는다(`use cache`).
 *
 * ⚠ 요청마다 달라지는 값(쿠키 · 세션)을 읽지 않는다. 문서는 로그인 없이 누구에게나 같은 쪽이다.
 */
const CONTENT_DIR = join(process.cwd(), "content", "docs");

export const loadDoc = async (slug: string): Promise<{ readonly body: string; readonly toc: ReadonlyArray<TocEntry> }> =>
{
    "use cache";

    const body = await readFile(join(CONTENT_DIR, `${slug}.md`), "utf8");

    return { body, toc: tocOf(body) };
};

export type SearchEntry = {
    readonly slug: string;
    readonly title: string;
    readonly description: string;
    readonly group: string;
    readonly headings: ReadonlyArray<{ readonly id: string; readonly text: string }>;
};

/** 검색 창의 색인. 페이지의 제목 · 설명과 본문의 `##` 제목을 담는다 */
export const loadSearchIndex = async (): Promise<ReadonlyArray<SearchEntry>> =>
{
    "use cache";

    return Promise.all(DOC_PAGES.map(async (page) =>
    {
        const { toc } = await loadDoc(page.slug);

        return {
            slug: page.slug,
            title: page.title,
            description: page.description,
            group: page.group,
            headings: toc.filter((entry) => entry.depth === 2).map(({ id, text }) => ({ id, text })),
        };
    }));
};
