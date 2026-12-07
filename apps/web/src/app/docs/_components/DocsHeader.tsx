import Link from "next/link";
import { Suspense } from "react";

import { BookOpen, ExternalLink } from "@os-playground/ui/icons";

import type { SearchEntry } from "../_lib/load";
import { DocSearch, DocSearchButton } from "./DocSearch";
import { DocsMobileNav } from "./DocsMobileNav";

/** 문서의 머리. 왼쪽에 이름, 가운데에 검색, 오른쪽에 창으로 가는 길이 선다. 굴려도 위에 붙어 있다 */
export function DocsHeader({ index }: { readonly index: Promise<ReadonlyArray<SearchEntry>> })
{
    return (
        <header className="sticky top-0 z-10 border-b border-border bg-background/80 backdrop-blur">
            <div className="flex h-14 items-center gap-4 px-4 lg:px-6">
                <DocsMobileNav />
                <Link href="/docs" className="flex shrink-0 items-center gap-2 font-semibold text-foreground">
                    <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                        <BookOpen aria-hidden className="size-4" />
                    </span>
                    <span>harmonybot</span>
                    <span className="rounded-md border border-border px-1.5 py-0.5 text-xs font-medium text-muted-foreground">Docs</span>
                </Link>
                <div className="flex flex-1 justify-center">
                    <Suspense fallback={<DocSearchButton />}>
                        <DocSearch index={index} />
                    </Suspense>
                </div>
                <Link href="/" className="hidden shrink-0 items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground sm:flex">
                    앱으로 가기
                    <ExternalLink aria-hidden className="size-3.5" />
                </Link>
            </div>
        </header>
    );
}
