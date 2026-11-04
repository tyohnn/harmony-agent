import { SidebarInset, SidebarProvider } from "@os-playground/ui/components/sidebar";

import { docGroups } from "@/content/collections";
import { DOCS } from "@/content/docs";
import { paths } from "@/lib/paths";

import "../site.css";
import { SITE_HEADER_HEIGHT, SiteHeader } from "../_components/SiteHeader";
import { DocsSidebar } from "./_components/DocsSidebar";

/**
 * 문서의 틀. 위에 공개 화면의 머리(`SiteHeader`)가 서고, 그 아래에 tyohnn 의 docs 템플릿(shadcn sidebar-01)이 선다.
 * 왼쪽 사이드바, 오른쪽에 경로 표시와 본문과 목차 기둥이다. 머리와 사이드바를 함께 세우는 짜임은 shadcn sidebar-16 을 따른다.
 * 경로 표시와 본문은 문서마다 달라서 페이지(`[slug]/page.tsx`)가 그린다.
 */
const GROUPS = docGroups(DOCS).map(({ group, docs }) => ({
    group,
    docs: docs.map((doc) => ({ title: doc.title, href: paths.docs(doc.slug) })),
}));

export default function DocsLayout({ children }: { readonly children: React.ReactNode })
{
    return (
        <div className={SITE_HEADER_HEIGHT}>
            <SidebarProvider className="flex-col">
                <SiteHeader current={paths.docs()} />
                <div className="flex flex-1">
                    <DocsSidebar groups={GROUPS} />
                    <SidebarInset>{children}</SidebarInset>
                </div>
            </SidebarProvider>
        </div>
    );
}
