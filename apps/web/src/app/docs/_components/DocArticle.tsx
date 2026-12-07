import { DocMarkdown } from "./DocMarkdown";
import { DocPager } from "./DocPager";
import { DocsToc } from "./DocsToc";
import { loadDoc } from "../_lib/load";
import type { DocPage } from "../_lib/nav";

/**
 * 페이지 하나의 가운데와 오른쪽 칸. 가운데에 그룹 이름 · 제목 · 설명 · 본문 · 이전과 다음이 서고, 넓은 화면의 오른쪽에 「이 페이지에서」가 선다.
 */
export async function DocArticle({ page }: { readonly page: DocPage & { readonly group: string } })
{
    const { body, toc } = await loadDoc(page.slug);

    return (
        <div className="flex gap-12 px-6 py-10 lg:px-12">
            <article className="mx-auto w-full max-w-3xl min-w-0">
                <header className="mb-10 flex flex-col gap-2">
                    <p className="text-sm font-semibold text-primary">{page.group}</p>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{page.title}</h1>
                    <p className="text-lg text-muted-foreground">{page.description}</p>
                </header>
                <DocMarkdown source={body} />
                <DocPager slug={page.slug} />
            </article>
            <aside className="sticky top-24 hidden max-h-svh w-56 shrink-0 self-start overflow-y-auto pb-28 xl:block">
                <DocsToc entries={toc} />
            </aside>
        </div>
    );
}

/** 페이지를 기다리는 동안의 얼굴. 같은 칸에 제목과 본문 자리만 막대로 둔다 */
export function DocArticlePending()
{
    return (
        <div className="flex gap-12 px-6 py-10 lg:px-12">
            <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-3">
                <div className="h-4 w-24 rounded bg-muted" />
                <div className="h-10 w-64 rounded bg-muted" />
                <div className="h-5 w-96 max-w-full rounded bg-muted" />
            </div>
            <div className="hidden w-56 shrink-0 xl:block" />
        </div>
    );
}
