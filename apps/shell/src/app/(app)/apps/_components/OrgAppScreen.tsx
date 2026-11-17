"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Archive, MoreActions, Sparkles } from "@os-playground/ui/icons";

import { PendingFlatRows } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { SkillAddMenu } from "@/app/(app)/skills/_components/SkillAddMenu";
import { Row, SkillTile } from "@/app/(app)/skills/_components/SkillRows";
import { paths } from "@/lib/paths";

import type { OrgAppPage } from "../_lib/loadOrgApp";

import { orgAppSubtitle } from "./myApps";
import { ArchiveOrgAppDialog } from "./OrgAppDialogs";
import { OrgConnector } from "./OrgConnector";

/**
 * 조직 앱 하나(2026-11-16, `/apps/org/<번호>`). 이름 · 든 스킬(누르면 스킬 편집기) · 「스킬 추가」 · 커넥터 · 「보관」이 선다.
 *
 * ⚠ 조직 앱의 스킬은 구성원이 고친다(`canEditAppSkills`). 스토어 · 커넥터 · 붙여 넣은 앱의 스킬은 「앱」 목록의 줄 밑에 읽기 전용으로만 선다.
 * ⚠ **값은 서버가 함께 읽어 넘긴다**(`apps/_lib/loadOrgApp.ts`). 스킬 추가는 스킬의 만들기 창 · 업로드 화면을 그대로 쓰고 이 앱의 번호를 싣는다.
 *    보관 · 커넥터 잇기는 Server Action 이다.
 */
const BACK = { label: "앱", href: paths.apps() };

function Section({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <section aria-label={label} className="flex flex-col gap-3">
            <h2 className="text-[length:var(--ui-text-sm)] font-medium">{label}</h2>
            {children}
        </section>
    );
}

/** 조직 앱이 오기 전의 얼굴. 같은 프레임에 스킬 줄 자리가 막대로 선다 */
export function OrgAppScreenPending()
{
    return (
        <ScreenFrame title="앱" back={BACK}>
            <Section label="스킬"><ul aria-busy className="flex flex-col"><PendingFlatRows /></ul></Section>
        </ScreenFrame>
    );
}

export function OrgAppScreen({ page }: { readonly page: OrgAppPage })
{
    const router = useRouter();
    const [archiving, setArchiving] = useState<{ readonly id: string; readonly name: string } | null>(null);

    if (page.kind !== "found")
    {
        return (
            <ScreenFrame title="앱" back={BACK}>
                {page.kind === "missing"
                    ? <EmptyState title="앱을 찾을 수 없어요" action={<Button nativeButton={false} render={<Link href={paths.apps()} />}>앱 보기</Button>} />
                    : <EmptyState title="앱을 읽지 못했어요" description="새로고침해 주세요." />}
            </ScreenFrame>
        );
    }

    const { detail } = page;
    const actions = detail.archived
        ? <Badge variant="secondary">보관됨</Badge>
        : (
            <>
                <SkillAddMenu appId={detail.id} />
                {detail.canArchive
                    ? (
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${detail.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-40">
                                <DropdownMenuItem variant="destructive" onClick={() => setArchiving({ id: detail.id, name: detail.name })}><Archive aria-hidden />보관</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )
                    : null}
            </>
        );

    return (
        <ScreenFrame title={detail.name} description={orgAppSubtitle(detail.skills)} back={BACK} actions={actions}>
            <div className="flex flex-col gap-8">
                <Section label="스킬">
                    {detail.skillRows.length === 0
                        ? <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="아직 스킬이 없어요" />
                        : (
                            <ul aria-label="앱의 스킬" data-badge-size="sm" data-reveal="" className="flex flex-col">
                                {detail.skillRows.map((skill) => (
                                    <li key={skill.id} data-skill={skill.name}>
                                        <Row
                                            icon={<SkillTile />}
                                            title={<Link href={paths.skill(skill.id)} className="font-medium hover:underline">{skill.name}</Link>}
                                            tags={(
                                                <>
                                                    {skill.pending === 0 ? null : <Badge variant="secondary">{`제안 ${skill.pending}개`}</Badge>}
                                                    <Badge variant="outline">{skill.current === undefined ? "승인 전" : `v${skill.current}`}</Badge>
                                                </>
                                            )}
                                            caption={skill.description}
                                        />
                                    </li>
                                ))}
                            </ul>
                        )}
                </Section>
                <Section label="커넥터"><OrgConnector detail={detail} connection={page.connection} connectors={page.connectors} /></Section>
            </div>
            <ArchiveOrgAppDialog target={archiving} onClose={() => setArchiving(null)} onArchived={() => router.push(paths.apps())} />
        </ScreenFrame>
    );
}
