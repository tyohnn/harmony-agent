import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { DocsHeader } from "./_components/DocsHeader";
import { DocsNav } from "./_components/DocsNav";
import { DocsNavList } from "./_components/DocsNavList";
import { loadSearchIndex } from "./_lib/load";

export const metadata: Metadata = {
    title: { default: "개발자 문서", template: "%s · 개발자 문서" },
    description: "Harmony OS · Higgs · Orbital 의 개념과 쓰는 법",
};

/**
 * 개발자 문서의 틀(Mintlify 모양). 위에 머리, 왼쪽에 차례, 가운데에 페이지가 선다. 셸(`(app)`) 밖이라 로그인 없이 열리고,
 * 프록시도 지나지 않는다(`proxy.ts` 의 matcher).
 *
 * ⚠ 검색 색인은 약속째 넘기고 잎이 `use()` 로 읽는다. 레이아웃에서 기다리지 않는다(`.claude/rules/screens.md`).
 */
export default function DocsLayout({ children }: { readonly children: ReactNode })
{
    return (
        <div className="min-h-svh bg-background">
            <DocsHeader index={loadSearchIndex()} />
            <div className="mx-auto flex max-w-screen-2xl">
                <aside className="sticky top-14 hidden max-h-svh w-64 shrink-0 self-start overflow-y-auto border-r border-border px-4 pt-8 pb-24 lg:block">
                    <Suspense fallback={<DocsNavList />}>
                        <DocsNav />
                    </Suspense>
                </aside>
                <main className="min-w-0 flex-1">{children}</main>
            </div>
        </div>
    );
}
