import { DocMarkdown } from "./DocMarkdown";
import { DocPager } from "./DocPager";
import { DocsToc } from "./DocsToc";
import type { TocEntry } from "../_lib/headings";
import { loadDoc } from "../_lib/load";
import type { DocPage } from "../_lib/nav";

type Doc = {
    readonly page: DocPage & { readonly group: string };
    readonly body: string;
    readonly toc: ReadonlyArray<TocEntry>;
};

/** 페이지 하나를 읽어 그린다 */
export async function DocArticle({ page }: { readonly page: Doc["page"] })
{
    const { body, toc } = await loadDoc(page.slug);

    return <DocArticleView doc={{ page, body, toc }} />;
}

/**
 * 페이지 하나의 가운데와 오른쪽 칸. 가운데에 그룹 이름 · 제목 · 설명 · 본문 · 이전과 다음이 서고, 넓은 화면의 오른쪽에 「이 페이지에서」가 선다.
 * 값이 오기 전(`doc` 이 없다)에는 같은 칸 · 같은 자리에 글 대신 막대가 선다.
 */
export function DocArticleView({ doc }: { readonly doc?: Doc })
{
    return (
        <div className="flex gap-12 px-6 py-10 lg:px-12">
            <article className="mx-auto w-full max-w-3xl min-w-0">
                <header className="mb-10 flex flex-col gap-2">
                    {doc === undefined
                        ? (
                            <>
                                <span className="h-5 w-24 rounded bg-muted" />
                                <span className="h-9 w-64 max-w-full rounded bg-muted sm:h-10" />
                                <span className="h-7 w-96 max-w-full rounded bg-muted" />
                            </>
                        )
                        : (
                            <>
                                <p className="text-sm font-semibold text-primary">{doc.page.group}</p>
                                <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{doc.page.title}</h1>
                                <p className="text-lg text-muted-foreground">{doc.page.description}</p>
                            </>
                        )}
                </header>
                {doc === undefined
                    ? (
                        <div className="flex flex-col gap-3">
                            <span className="h-4 w-full rounded bg-muted" />
                            <span className="h-4 w-full rounded bg-muted" />
                            <span className="h-4 w-2/3 rounded bg-muted" />
                        </div>
                    )
                    : (
                        <>
                            <DocMarkdown source={doc.body} />
                            <DocPager slug={doc.page.slug} />
                        </>
                    )}
            </article>
            <aside className="sticky top-24 hidden max-h-svh w-56 shrink-0 self-start overflow-y-auto pb-28 xl:block">
                <DocsToc entries={doc?.toc} />
            </aside>
        </div>
    );
}
