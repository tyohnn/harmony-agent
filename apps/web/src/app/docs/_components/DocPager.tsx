import Link from "next/link";

import { ArrowLeft, ArrowRight } from "@os-playground/ui/icons";

import { docHref, neighbours, type DocPage } from "../_lib/nav";

/** 본문 끝의 「이전 · 다음」 카드 */
export function DocPager({ slug }: { readonly slug: string })
{
    const { previous, next } = neighbours(slug);

    return (
        <nav aria-label="이전과 다음 문서" className="mt-16 grid gap-3 border-t border-border pt-8 sm:grid-cols-2">
            {previous === undefined ? <span /> : <PagerCard page={previous} direction="previous" />}
            {next === undefined ? null : <PagerCard page={next} direction="next" />}
        </nav>
    );
}

function PagerCard({ page, direction }: { readonly page: DocPage; readonly direction: "previous" | "next" })
{
    const next = direction === "next";

    return (
        <Link
            href={docHref(page.slug)}
            className={next
                ? "group flex flex-col items-end gap-1 rounded-xl border border-border p-4 text-right transition-colors hover:border-primary sm:col-start-2"
                : "group flex flex-col items-start gap-1 rounded-xl border border-border p-4 transition-colors hover:border-primary"}
        >
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                {next ? null : <ArrowLeft aria-hidden className="size-3" />}
                {next ? "다음" : "이전"}
                {next ? <ArrowRight aria-hidden className="size-3" /> : null}
            </span>
            <span className="font-medium text-foreground group-hover:text-primary">{page.title}</span>
        </Link>
    );
}
