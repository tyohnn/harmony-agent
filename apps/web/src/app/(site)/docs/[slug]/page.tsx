import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@os-playground/ui/components/breadcrumb";
import { ArticleHeading } from "@os-playground/ui/blocks/article-heading";
import { Card, CardDescription, CardHeader, CardTitle } from "@os-playground/ui/components/card";
import { Separator } from "@os-playground/ui/components/separator";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { ArrowLeft, ArrowRight } from "@os-playground/ui/icons";

import { docGroups, findDoc, neighbours } from "@/content/collections";
import { DOCS } from "@/content/docs";
import { DOC_BODIES } from "@/content/docs/bodies";
import { paths } from "@/lib/paths";

import { TocRail } from "../../_components/Toc";

export function generateStaticParams(): Array<{ slug: string }>
{
    return DOCS.map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata({ params }: { readonly params: Promise<{ readonly slug: string }> }): Promise<Metadata>
{
    const doc = findDoc(DOCS, (await params).slug);

    return { title: doc?.title ?? "문서", description: doc?.description };
}

/**
 * 문서 하나. tyohnn 의 docs 템플릿대로 머리에 경로 표시, 본문 머리에 묶음 이름 · 제목 · 한 줄 설명, 끝에 앞뒤 문서 카드,
 * 오른쪽에 목차 기둥이 선다.
 *
 * ⚠ 본문은 제 상자 안에서 스크롤한다(`data-toc-scroll`). 목차가 그 상자를 보고 지금 읽는 제목을 켠다.
 */
export default async function DocPage({ params }: { readonly params: Promise<{ readonly slug: string }> })
{
    const { slug } = await params;
    const doc = findDoc(DOCS, slug);

    if (doc === null)
    {
        notFound();
    }

    const Body = DOC_BODIES[doc.slug];
    const { previous, next } = neighbours(DOCS, slug);
    const groupHead = docGroups(DOCS).find((entry) => entry.group === doc.group)?.docs[0] ?? doc;

    return (
        <>
            <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
                <SidebarTrigger className="-ml-1" />
                <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-auto" />
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem className="hidden md:block">
                            <BreadcrumbLink render={<Link href={paths.docs(groupHead.slug)} />}>{doc.group}</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator className="hidden md:block" />
                        <BreadcrumbItem>
                            <BreadcrumbPage>{doc.title}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </header>
            {/*
              * [contain:inline-size]: 본문이 SidebarInset 을 화면 너비 밖으로 밀지 않게 한다(템플릿과 같다).
              * 높이는 사이트 머리와 경로 표시(h-12)를 뺀 나머지다. 머리가 둘 겹치므로 경로 표시는 템플릿(h-16)보다 낮게 둔다.
              */}
            <div data-toc-scroll className="h-[calc(100svh-var(--site-header-height)-3rem)] min-h-0 overflow-y-auto [contain:inline-size]">
                <div className="flex gap-10 px-6 pt-8 pb-16 md:px-10">
                    <article data-toc-root className="typeset typeset-tool site-article min-w-0 flex-1">
                        <ArticleHeading eyebrow={doc.group} title={doc.title} lead={doc.description} />
                        <Body />
                        <nav aria-label="앞뒤 문서" className="not-typeset site-block grid gap-3 pt-6 sm:grid-cols-2">
                            {previous === null ? <span /> : (
                                <Link href={paths.docs(previous.slug)} className="site-pager">
                                    <Card size="sm">
                                        <CardHeader>
                                            <CardDescription className="flex items-center gap-1.5"><ArrowLeft />이전</CardDescription>
                                            <CardTitle>{previous.title}</CardTitle>
                                            <CardDescription>{previous.description}</CardDescription>
                                        </CardHeader>
                                    </Card>
                                </Link>
                            )}
                            {next === null ? null : (
                                <Link href={paths.docs(next.slug)} className="site-pager site-pager-next">
                                    <Card size="sm">
                                        <CardHeader>
                                            <CardDescription className="flex items-center justify-end gap-1.5">다음<ArrowRight /></CardDescription>
                                            <CardTitle>{next.title}</CardTitle>
                                            <CardDescription>{next.description}</CardDescription>
                                        </CardHeader>
                                    </Card>
                                </Link>
                            )}
                        </nav>
                    </article>
                    <TocRail />
                </div>
            </div>
        </>
    );
}
