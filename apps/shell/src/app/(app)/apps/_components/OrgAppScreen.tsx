"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Archive, MoreActions } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { SkillAddMenu } from "@/app/(app)/skills/_components/SkillAddMenu";
import { paths } from "@/lib/paths";
import { useViewer } from "@/lib/useViewer";

import type { OrgAppPage } from "../_lib/loadOrgApp";

import { authMeta, dateLabel, hostOf } from "./appMeta";
import { AppDetailFrame, AppDetailPending, meta, MetaList, OverviewColumns } from "./detail/AppDetail";
import { AgentSection } from "./detail/Connections";
import { SkillSection } from "./detail/DetailSections";
import { orgAppSubtitle, orgSource } from "./myApps";
import { ArchiveOrgAppDialog } from "./OrgAppDialogs";
import { OrgConnector } from "./OrgConnector";

/**
 * 조직 앱 하나(2026-11-16, `/apps/org/<번호>`, 2026-11-17 에 앱 상세의 한 모양으로 옮겼다). 머리(로고 · 이름 · 「우리 조직 · 조직 앱 · 스킬 N개」 · `···` 의 보관)와
 * 개요 하나다: 본문 칸의 「커넥터」(이은 커넥터와 조직 전체 연결, 잇지 않았으면 소유자에게 「커넥터 연결하기」) · 「스킬」(누르면 스킬 편집기, 머리의 「스킬 추가」),
 * 오른쪽 칸의 만든 곳 · 안전과 접근 · 인증 · 만든 날.
 *
 * ⚠ 조직 앱의 스킬은 구성원이 고친다(`canEditAppSkills`). 스토어 · 커넥터 · 붙여 넣은 앱의 스킬은 읽기 전용이다.
 * ⚠ **값은 서버가 함께 읽어 넘긴다**(`apps/_lib/loadOrgApp.ts`). 스킬 추가는 스킬의 만들기 창 · 업로드 화면을 그대로 쓰고 이 앱의 번호를 싣는다.
 *    보관 · 커넥터 잇기는 Server Action 이다.
 */
const BACK = { label: "앱", href: paths.apps() };

/** 조직 앱이 오기 전의 얼굴. 앱 상세의 한 모양에 값 자리만 막대로 선다 */
export function OrgAppScreenPending()
{
    return <AppDetailPending back={BACK} />;
}

export function OrgAppScreen({ page }: { readonly page: OrgAppPage })
{
    const router = useRouter();
    const viewer = useViewer();
    const [archiving, setArchiving] = useState<{ readonly id: string; readonly name: string } | null>(null);

    if (page.kind !== "found")
    {
        return (
            <ScreenFrame title="앱" back={BACK} width="content">
                {page.kind === "missing"
                    ? <EmptyState title="앱을 찾을 수 없어요" action={<Button nativeButton={false} render={<Link href={paths.apps()} />}>앱 보기</Button>} />
                    : <EmptyState title="앱을 읽지 못했어요" description="새로고침해 주세요." />}
            </ScreenFrame>
        );
    }

    const { detail, connection, connectors } = page;
    const attached = connectors?.find((row) => row.connector.id === detail.connectorId);
    const source = orgSource(detail.createdBy, viewer);

    return (
        <AppDetailFrame
            back={BACK}
            logo={<LogoTile name={detail.name} src={attached?.connector.logo} />}
            name={detail.name}
            subtitle={`${source} · ${orgAppSubtitle(detail.skills)}`}
            badges={detail.archived ? <Badge variant="secondary">보관됨</Badge> : null}
            actions={detail.archived || !detail.canArchive
                ? undefined
                : (
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${detail.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-40">
                            <DropdownMenuItem variant="destructive" onClick={() => setArchiving({ id: detail.id, name: detail.name })}><Archive aria-hidden />보관</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            overview={(
                <OverviewColumns
                    main={(
                        <>
                            <OrgConnector detail={detail} connection={connection} connectors={connectors} mine={page.mine} />
                            <SkillSection
                                label="앱의 스킬"
                                action={detail.archived ? undefined : <SkillAddMenu appId={detail.id} />}
                                rows={detail.skillRows.map((skill) => ({
                                    key: skill.id,
                                    name: skill.name,
                                    description: skill.description,
                                    href: paths.skill(skill.id),
                                    tags: (
                                        <>
                                            {skill.pending === 0 ? null : <Badge variant="secondary">{`제안 ${skill.pending}개`}</Badge>}
                                            <Badge variant="outline">{skill.current === undefined ? "승인 전" : `v${skill.current}`}</Badge>
                                        </>
                                    ),
                                }))}
                            />
                        </>
                    )}
                    aside={(
                        <MetaList
                            entries={[
                                meta("만든 곳", source),
                                meta("안전과 접근", attached === undefined ? "없음" : hostOf(attached.connector.url)),
                                meta("인증", detail.connected ? authMeta(connection) : "필요 없음"),
                                meta("만든 날", dateLabel(detail.createdAt)),
                            ]}
                        />
                    )}
                />
            )}
            {...(page.mine?.agents === undefined ? {} : { permissions: <AgentSection appId={detail.id} appName={detail.name} mine={page.mine} /> })}
        >
            <ArchiveOrgAppDialog target={archiving} onClose={() => setArchiving(null)} onArchived={() => router.push(paths.apps())} />
        </AppDetailFrame>
    );
}
