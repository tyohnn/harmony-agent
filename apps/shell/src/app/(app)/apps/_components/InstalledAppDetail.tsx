"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { PERMISSION_COPY } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { MoreActions } from "@os-playground/ui/icons";

import { AppConnection } from "@/components/apps/AppConnection";
import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { LogoTile } from "@/components/apps/LogoTile";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { refreshToolsAction, removeAppAction } from "@/app/(app)/_lib/appActions";
import { paths } from "@/lib/paths";
import { logoSrc } from "@/lib/store";

import type { InstalledAppPage } from "../_lib/loadInstalled";

import { authMeta, connectorDetail, hostOf, rowSubtitle } from "./appMeta";
import { AppDetailFrame, DetailSection, meta, MetaList, OverviewColumns } from "./detail/AppDetail";
import { AgentSection, ConnectionStates } from "./detail/Connections";
import { ConnectorSection, SkillSection } from "./detail/DetailSections";

/**
 * 설치한 앱 하나(2026-11-17, `/apps/installed/<번호>`). 스토어 · 커넥터 카탈로그 · 조직 앱의 상세가 없는 앱(붙여 넣은 매니페스트)과 슬러그를 모르는 커넥터의 연결이 쓰는
 * 앱 상세의 한 모양이다. 개요의 「커넥터」 줄은 펼쳐 둔 채로 조직 연결과 내 연결을 보이고, 「권한」 탭은 허용한 권한 · 「권한 관리」(동의 고치기와 앱이 한 일) ·
 * 에이전트 계정(조직 소유자)이다. 옛 「내 연결」 화면이 앱마다 맡던 일을 여기로 옮겼다.
 *
 * ⚠ 값은 서버가 함께 읽어 넘긴다(`apps/_lib/loadInstalled.ts`). 「도구 목록 새로고침」 · 삭제는 Server Action 이다.
 */
const BACK = { label: "내 앱", href: paths.myApps() };

export function InstalledAppDetail({ page }: { readonly page: InstalledAppPage | undefined })
{
    const router = useRouter();
    const [managing, setManaging] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    if (page === undefined)
    {
        return <ScreenFrame title="앱" back={BACK} width="content"><ErrorText>이 조직에 설치한 앱이 아니에요.</ErrorText></ScreenFrame>;
    }

    const { app, connection, mine } = page;
    const host = hostOf(app.server.url);

    const refreshTools = (): void =>
    {
        setProblem(null);
        startTransition(async () =>
        {
            const sent = await refreshToolsAction(app.id);

            setProblem(sent.ok ? null : sent.error);
        });
    };

    const remove = (): void =>
    {
        startTransition(async () =>
        {
            const sent = await removeAppAction(app.id, true);

            if (sent.ok || sent.status === 404)
            {
                router.push(paths.myApps());
            }
        });
    };

    return (
        <AppDetailFrame
            back={BACK}
            logo={<LogoTile name={app.name} src={logoSrc(app.logo)} />}
            name={app.name}
            subtitle={rowSubtitle({ publisher: host, description: app.description, fallback: host })}
            actions={(
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${app.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-44">
                        <DropdownMenuItem onClick={refreshTools}>도구 목록 새로고침</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onClick={remove}>삭제</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            notice={problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            overview={(
                <>
                    {app.description === undefined ? null : <p>{app.description}</p>}
                    <OverviewColumns
                        main={(
                            <>
                                <ConnectorSection
                                    rows={[{
                                        key: app.id,
                                        name: app.name,
                                        logo: logoSrc(app.logo),
                                        state: <AppConnection appId={app.id} appName={app.name} initial={connection} />,
                                        detail: (
                                            <div className="flex flex-col gap-2">
                                                <span>{connectorDetail(connection, host)}</span>
                                                <ConnectionStates appId={app.id} appName={app.name} org={connection} mine={mine} />
                                            </div>
                                        ),
                                        expanded: true,
                                    }]}
                                />
                                <SkillSection rows={(app.skills ?? []).map((skill) => ({ key: skill.name, name: skill.name, description: skill.description }))} />
                            </>
                        )}
                        aside={(
                            <MetaList
                                entries={[
                                    meta("안전과 접근", host),
                                    meta("인증", authMeta(connection)),
                                ]}
                            />
                        )}
                    />
                </>
            )}
            permissions={(
                <>
                    <DetailSection title="허용한 권한" action={<Button variant="outline" size="sm" onClick={() => setManaging(true)}>권한 관리</Button>}>
                        {app.granted.length === 0
                            ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">허용한 권한이 없어요.</p>
                            : <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">{app.granted.map((permission) => <li key={permission}>{PERMISSION_COPY[permission].title}</li>)}</ul>}
                    </DetailSection>
                    <AgentSection appId={app.id} appName={app.name} mine={mine} />
                </>
            )}
        >
            {managing ? <AppPermissionsDialog appId={app.id} open onOpenChange={setManaging} /> : null}
        </AppDetailFrame>
    );
}
