"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Schema } from "effect";

import { AppPermission, consentItems, PERMISSION_COPY, readCategories } from "@os-playground/apps";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Link as LinkIcon, MoreActions, Trash } from "@os-playground/ui/icons";

import { AppConnection } from "@/components/apps/AppConnection";
import { AppConsent, ShareConversations, toggled } from "@/components/apps/AppConsent";
import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { StoreAppFiles } from "@/components/apps/StoreAppFiles";
import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { installStoreAppAction, removeAppAction } from "@/app/(app)/_lib/appActions";
import { paths } from "@/lib/paths";
import { logoSrc, type StoreAppView } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";
import { useNowOnce } from "@/lib/useNow";

import { authMeta, connectorDetail, dateLabel, hostOf, isNewListing, rowSubtitle } from "../../_components/appMeta";
import { EntryGrid } from "../../_components/AppsIndex";
import { AppDetailFrame, DetailSection, meta, MetaList, OverviewColumns } from "../../_components/detail/AppDetail";
import { AgentSection, ConnectionStates } from "../../_components/detail/Connections";
import { ConnectorSection, SkillSection } from "../../_components/detail/DetailSections";
import { storeEntries } from "../../_components/storeEntries";
import type { StoreAppPage } from "../../_lib/loadApps";

/**
 * 스토어의 앱 하나(7c-4, 2026-11-17 에 앱 상세의 한 모양 `AppDetailFrame` 으로 옮겼다). 머리(로고 · 이름 · 「만든 곳 · 한 줄 설명」 · `···` · 설치)와
 * 탭 셋(개요 · 권한 · 파일)이다. 개요는 설명 · 예시 프롬프트, 본문 칸의 「커넥터」(앱의 서버와 조직 전체 연결) · 「스킬」, 오른쪽 칸의 만든 곳 · 안전과 접근 ·
 * 인증 · 분류 · 버전 · 게시일, 맨 밑의 「관련 앱」이다. 권한 탭은 설치 전이면 동의 스위치 · 대화 공유, 설치 뒤면 허용한 권한과 「권한 관리」다.
 *
 * ⚠ 주소의 `?then=open` 이 있으면(딥링크로 왔으면) 설치한 뒤 「앱 열기」로 이어 간다.
 * ⚠ 동의 스위치는 권한 탭에 서고 설치 단추는 머리에 선다. 둘이 같은 상태(`useInstall`)를 쓰므로 다른 탭에 가 있어도 켠 것만 허용해 설치한다.
 * ⚠ **앱 · 연결 · 스킬 사용 현황 · 관련 앱은 서버가 함께 읽어 넘긴다**(`StoreAppPage`, `apps/_lib/loadApps.ts`). 설치 · 업데이트 · 삭제는 Server Action 이다.
 * ⚠ 스킬로 들어온 상세(`?from=skills`)는 「← 스킬」로 돌아가고, 오른쪽 칸에 이 조직의 최근 30일 사용 현황이 선다.
 */

const isPermission = Schema.is(AppPermission);

const permissionsOf = (row: StoreAppView): ReadonlyArray<AppPermission> => row.read.permissions.filter(isPermission);

function useInstall(row: StoreAppView)
{
    const router = useRouter();
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set(permissionsOf(row)));
    const [share, setShare] = useState(false);
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const updating = row.installed?.outdated === true;

    const install = (): void =>
    {
        // ⚠ 딥링크로 왔으면(`?then=open`) 설치한 뒤 「앱 열기」로 옮겨 가므로 서버가 다시 그리지 않는다
        const opening = new URLSearchParams(window.location.search).get("then") === "open";

        setError(null);
        startTransition(async () =>
        {
            const sent = await installStoreAppAction(row.listing.slug, [...chosen], updating ? undefined : share, opening);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            if (opening)
            {
                router.push(paths.openApp(row.listing.slug));
            }
        });
    };

    return { chosen, setChosen, share, setShare, saving, error, updating, install };
}

type InstallState = ReturnType<typeof useInstall>;

/** 권한 탭(설치 전 · 업데이트): 요청하는 권한마다의 동의와 대화 공유. 단추는 머리의 「조직에 설치하기」 */
function Consent({ row, state }: { readonly row: StoreAppView; readonly state: InstallState })
{
    const requested = permissionsOf(row);
    const { chosen, setChosen, share, setShare, saving, updating } = state;

    return (
        <section aria-label="설치" className="flex flex-col gap-4">
            {updating
                && row.installed !== undefined && row.installed.addedPermissions.length > 0
                ? <p className="text-[length:var(--ui-text-sm)]">새 권한이 있어요. 허용하면 업데이트할 수 있어요.</p>
                : null}
            {requested.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">요청하는 권한이 없어요.</p>
                : <AppConsent items={consentItems({ permissions: requested }, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
            {updating ? null : <ShareConversations checked={share} disabled={saving} onChange={setShare} />}
        </section>
    );
}

/** 권한 탭(설치 뒤): 앱이 요청하는 권한과 「권한 관리」(허용한 것 바꾸기 · 앱이 한 일) */
function Permissions({ row, onManage }: { readonly row: StoreAppView; readonly onManage: () => void })
{
    const permissions = permissionsOf(row);

    return (
        <section aria-label="요청하는 권한" className="flex flex-col items-start gap-3 text-[length:var(--ui-text-sm)]">
            {permissions.length === 0
                ? <p className="text-muted-foreground">요청하는 권한이 없어요.</p>
                : <ul className="flex flex-col gap-1">{permissions.map((permission) => <li key={permission}>{PERMISSION_COPY[permission].title}</li>)}</ul>}
            <Button variant="outline" onClick={onManage}>권한 관리</Button>
        </section>
    );
}

function UsageMeta({ value }: { readonly value: number | undefined })
{
    return <span>{value ?? "—"}<span className="ml-1 text-muted-foreground">최근 30일</span></span>;
}

function Overview({ page, skillsMode }: { readonly page: StoreAppPage; readonly skillsMode: boolean })
{
    const { row, connection, usage } = page;
    const { read: app } = row;
    const host = hostOf(app.server.url);
    const categories = readCategories(app);
    const connectable = row.installed !== undefined && !row.installed.outdated;
    const related = storeEntries({ apps: page.related, connectors: [], logoOf: (entry) => logoSrc(entry.logo), hrefOf: { app: paths.app, connector: paths.connector } }).slice(0, 4);

    return (
        <>
            {app.description === undefined && app.longDescription === undefined
                ? null
                : <div className="flex flex-col gap-2">{app.longDescription === undefined ? <p>{app.description}</p> : <p>{app.longDescription}</p>}</div>}
            {app.prompts.length === 0
                ? null
                : (
                    <section aria-labelledby="app-prompts" className="flex flex-col gap-2">
                        <h2 id="app-prompts" className="font-medium">예시 프롬프트</h2>
                        <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">{app.prompts.map((prompt) => <li key={prompt}>「{prompt}」</li>)}</ul>
                    </section>
                )}
            <OverviewColumns
                main={(
                    <>
                        <ConnectorSection
                            rows={[{
                                key: app.server.name,
                                name: app.server.name,
                                logo: logoSrc(row.logo),
                                state: connectable
                                    ? <AppConnection appId={row.listing.slug} appName={app.displayName} initial={connection} />
                                    : <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">조직에 설치한 뒤에 연결해요.</span>,
                                detail: (
                                    <div className="flex flex-col gap-2">
                                        <span>{connectorDetail(connectable ? connection : undefined, host)}</span>
                                        {connectable ? <ConnectionStates appId={row.listing.slug} appName={app.displayName} org={connection} mine={page.mine} /> : null}
                                    </div>
                                ),
                            }]}
                        />
                        <SkillSection rows={app.skills.map((skill) => ({ key: skill.name, name: skill.name, description: skill.description }))} />
                    </>
                )}
                aside={(
                    <MetaList
                        entries={[
                            meta("만든 곳", row.publisherName),
                            meta("안전과 접근", host),
                            meta("인증", connectable ? authMeta(connection) : undefined),
                            meta("분류", (categories.length === 0 && app.category !== undefined ? [app.category] : categories).join(" · ")),
                            meta("버전", app.version),
                            meta("게시일", dateLabel(row.listing.publishedAt)),
                            skillsMode ? meta("사용한 사람", <UsageMeta value={usage?.adopters} />) : undefined,
                            skillsMode ? meta("실행 횟수", <UsageMeta value={usage?.runs} />) : undefined,
                            app.privacyPolicyUrl === undefined ? undefined : meta("개인정보", <a href={app.privacyPolicyUrl} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">개인정보 처리방침</a>),
                            meta("문의", app.supportEmail),
                        ]}
                    />
                )}
            />
            {related.length === 0 ? null : <DetailSection title="관련 앱"><EntryGrid label="관련 앱" entries={related} /></DetailSection>}
        </>
    );
}

/** 머리 오른쪽의 `···`. 링크 복사가 늘 서고, 설치한 뒤면 앱 열기 · 구분선 아래 빨간 삭제가 선다. 권한은 권한 탭에 선다 */
function DetailMenu({ row, settled, onRemove }: { readonly row: StoreAppView; readonly settled: boolean; readonly onRemove: () => void })
{
    const router = useRouter();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${row.read.displayName} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(window.location.href).catch(() => undefined)}><LinkIcon aria-hidden />링크 복사</DropdownMenuItem>
                {settled
                    ? (
                        <>
                            <DropdownMenuItem onClick={() => router.push(paths.openApp(row.listing.slug))}>앱 열기</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={onRemove}><Trash aria-hidden />삭제</DropdownMenuItem>
                        </>
                    )
                    : null}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Detail({ page }: { readonly page: StoreAppPage })
{
    const router = useRouter();
    const { row } = page;
    const { read: app } = row;
    const install = useInstall(row);
    const skillsMode = useSearchParams().get("from") === "skills";
    const now = useNowOnce();
    const [, startTransition] = useTransition();
    const [managing, setManaging] = useState(false);
    const [removing, setRemoving] = useState(false);
    const settled = row.installed !== undefined && !row.installed.outdated;

    return (
        <AppDetailFrame
            back={skillsMode ? { label: "스킬", href: paths.skills("store") } : { label: "앱", href: paths.apps() }}
            logo={<LogoTile name={app.displayName} src={logoSrc(row.logo)} />}
            name={app.displayName}
            subtitle={rowSubtitle({ publisher: row.publisherName, description: app.description, fallback: "" })}
            badges={(
                <>
                    {skillsMode && isNewListing(row.listing.publishedAt, now) ? <Badge variant="secondary">신규</Badge> : null}
                    {row.installed?.outdated === true ? <Badge variant="outline">업데이트 있음</Badge> : null}
                </>
            )}
            actions={(
                <>
                    <DetailMenu row={row} settled={settled} onRemove={() => setRemoving(true)} />
                    {settled ? null : <Button disabled={install.saving} onClick={install.install}>{install.updating ? "업데이트하기" : skillsMode ? "추가" : "조직에 설치하기"}</Button>}
                </>
            )}
            notice={install.error === null ? null : <ErrorText size="sm">{install.error}</ErrorText>}
            overview={<Overview page={page} skillsMode={skillsMode} />}
            permissions={settled
                ? <><Permissions row={row} onManage={() => setManaging(true)} /><AgentSection appId={row.listing.slug} appName={app.displayName} mine={page.mine} /></>
                : <Consent row={row} state={install} />}
            files={<StoreAppFiles slug={row.listing.slug} appName={app.displayName} />}
        >
            {managing ? <AppPermissionsDialog appId={row.listing.slug} open onOpenChange={setManaging} /> : null}
            <AlertDialog open={removing} onOpenChange={setRemoving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{`「${app.displayName}」 앱을 삭제할까요?`}</AlertDialogTitle>
                        <AlertDialogDescription>이 조직의 에이전트가 더는 이 앱을 쓰지 못해요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                setRemoving(false);
                                startTransition(async () =>
                                {
                                    const sent = await removeAppAction(row.listing.slug, true);

                                    // ⚠ 그사이 다른 창에서 삭제했으면(404) 목록으로 가는 것이 맞다
                                    if (sent.ok || sent.status === 404)
                                    {
                                        router.push(paths.apps());
                                    }
                                });
                            }}
                        >
                            삭제
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppDetailFrame>
    );
}

export function StoreAppDetail({ page }: { readonly page: StoreAppPage | undefined })
{
    if (page === undefined)
    {
        return <ScreenFrame title="앱" back={{ label: "앱", href: paths.apps() }} width="content"><ErrorText>이 앱을 찾을 수 없어요.</ErrorText></ScreenFrame>;
    }

    return <Detail page={page} />;
}
