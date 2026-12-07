import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { DocArticle, DocArticlePending } from "../_components/DocArticle";
import { DOC_PAGES, HOME_SLUG, pageOf } from "../_lib/nav";

type Params = Promise<{ slug: string }>;

/** 차례의 페이지를 모두 미리 굽는다. 첫 페이지는 `/docs` 에 서므로 뺀다 */
export function generateStaticParams(): Array<{ slug: string }>
{
    return DOC_PAGES.filter((page) => page.slug !== HOME_SLUG).map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: { readonly params: Params }): Promise<Metadata>
{
    const page = pageOf([(await params).slug]);

    return page === undefined ? {} : { title: page.title, description: page.description };
}

export default function DocPageRoute({ params }: { readonly params: Params })
{
    return (
        <Suspense fallback={<DocArticlePending />}>
            <DocLoader params={params} />
        </Suspense>
    );
}

async function DocLoader({ params }: { readonly params: Params })
{
    const page = pageOf([(await params).slug]);

    if (page === undefined)
    {
        notFound();
    }

    return <DocArticle page={page} />;
}
