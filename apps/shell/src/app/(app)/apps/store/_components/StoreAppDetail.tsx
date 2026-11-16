"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Schema } from "effect";

import { AppPermission, consentItems, PERMISSION_COPY, readCategories } from "@os-playground/apps";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Info, Link, MoreActions, Trash } from "@os-playground/ui/icons";

import { AppConnection } from "@/components/apps/AppConnection";
import { AppConsent, ShareConversations, toggled } from "@/components/apps/AppConsent";
import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { AppSkillList } from "@/components/apps/AppSkillList";
import { StoreAppFiles } from "@/components/apps/StoreAppFiles";
import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { installStoreAppAction, removeAppAction } from "@/app/(app)/_lib/appActions";
import type { ConnectionInfo } from "@/components/apps/connection";
import { paths } from "@/lib/paths";
import { logoSrc, type StoreAppView } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";

import { since } from "@/app/(app)/agents/_components/labels";
import { useNowOnce } from "@/lib/useNow";

import { detailSubtitle, hostOf, isNewListing, skillDetailSubtitle, tabLabel } from "../../_components/appMeta";
import type { StoreAppPage } from "../../_lib/loadApps";

/**
 * 스토어의 앱 하나(7c-4). 머리(아이콘 · 이름 · 「만든 곳 · 버전 · 스킬 N」)와 밑줄 탭 넷(개요 · 내용 · 스킬 · 커넥터)이다. 개요에는 설명 · 예시 프롬프트 ·
 * 동의가 서고, 오른쪽 버전에 「커넥터와 도구」가 선다. 설치 전이면 머리 오른쪽에 「조직에 설치하기」, 설치 뒤면 `···`(앱 열기 · 권한 · 삭제)가 선다.
 * 새 버전이 권한을 더 청하면 「업데이트하기」가 그 권한의 동의를 다시 묻는다.
 *
 * ⚠ 주소의 `?then=open` 이 있으면(딥링크로 왔으면) 설치한 뒤 「앱 열기」로 이어 간다.
 * ⚠ 동의 스위치는 개요 탭에 서고 설치 단추는 머리에 선다. 둘이 같은 상태(`useInstall`)를 쓰므로 다른 탭에 가 있어도 켠 것만 허용해 설치한다.
 * ⚠ **앱 · 연결 · 스킬 사용 현황은 서버가 함께 읽어 넘긴다**(`StoreAppPage`, `apps/_lib/loadApps.ts`). 설치 · 업데이트 · 삭제는 Server Action 이고(2026-11-12),
 *    설치한 자리에 머물면 서버가 다시 그리고 「앱 열기」로 이어 가거나 앱 목록으로 가면 옮겨 간다.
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

/** 요청하는 권한마다의 동의와 대화 공유. 단추는 머리의 「조직에 설치하기」 */
function Consent({ row, state }: { readonly row: StoreAppView; readonly state: InstallState })
{
    const requested = permissionsOf(row);
    const { chosen, setChosen, share, setShare, saving, error, updating } = state;

    return (
        <section aria-label="설치" className="flex flex-col gap-4">
            {updating
                && row.installed !== undefined && row.installed.addedPermissions.length > 0
                ? <p className="text-[length:var(--ui-text-sm)]">새 권한이 있어요. 허용하면 업데이트할 수 있어요.</p>
                : null}
            {requested.length === 0
                ? null
                : <AppConsent items={consentItems({ permissions: requested }, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
            {updating ? null : <ShareConversations checked={share} disabled={saving} onChange={setShare} />}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </section>
    );
}

function PermissionList({ row }: { readonly row: StoreAppView })
{
    const permissions = permissionsOf(row);

    return permissions.length === 0
        ? <span className="text-muted-foreground">요청하는 권한이 없어요.</span>
        : <ul className="flex flex-col gap-1">{permissions.map((permission) => <li key={permission}>{PERMISSION_COPY[permission].title}</li>)}</ul>;
}

/** 개요 탭 오른쪽 버전. 앱이 데이터를 보내는 서비스를 로고 줄로 보인다 */
function ConnectorsAside({ row }: { readonly row: StoreAppView })
{
    const { read: app } = row;

    return (
        <aside aria-label="커넥터와 도구" className="flex flex-col gap-3 self-start rounded-xl border px-4 py-4 text-[length:var(--ui-text-sm)]">
            <h2 className="font-medium">커넥터와 도구</h2>
            <p className="flex items-center gap-1 text-muted-foreground">다른 서비스로 데이터를 보낼 수 있어요<Info className="size-4 shrink-0" aria-label="다른 서비스로 데이터를 보낼 수 있어요" /></p>
            <div className="flex items-center gap-2">
                <LogoTile name={app.server.name} src={logoSrc(row.logo)} />
                <span className="min-w-0 truncate">{hostOf(app.server.url)}</span>
            </div>
        </aside>
    );
}

/** 스킬 개요의 수치 칸: 도입률 · 활동(이 조직의 최근 30일). 호출 기록이 없으면 0 이 아니라 「—」다 */
function UsageStats({ usage }: { readonly usage: { readonly adopters: number; readonly runs: number } | undefined })
{
    const values = [usage?.adopters, usage?.runs];

    return (
        <dl aria-label="사용 현황" className="grid grid-cols-2 divide-x text-center text-[length:var(--ui-text-sm)]">
            {[["사용한 사람", "최근 30일"], ["실행 횟수", "최근 30일"]].map(([title, unit], index) => (
                <div key={title} className="flex flex-col items-center gap-1 py-4">
                    <dt className="text-muted-foreground">{title}</dt>
                    <dd className="text-[length:var(--ui-text-lg)]">{values[index] ?? "—"}</dd>
                    <dd className="text-muted-foreground">{unit}</dd>
                </div>
            ))}
        </dl>
    );
}

function Overview({ row, install, skillsMode, usage }: { readonly row: StoreAppView; readonly install: InstallState | null; readonly skillsMode: boolean; readonly usage?: { readonly adopters: number; readonly runs: number } | undefined })
{
    const { read: app } = row;
    const categories = readCategories(app);

    return (
        <div className={skillsMode ? "flex flex-col gap-6 pt-6" : "grid gap-6 pt-6 md:grid-cols-[minmax(0,1fr)_16rem]"}>
            <div className="flex min-w-0 flex-col gap-6">
                {skillsMode ? <UsageStats usage={usage} /> : null}
                {app.description === undefined ? null : <p>{app.description}</p>}
                {app.longDescription === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{app.longDescription}</p>}
                {categories.length === 0 && app.category === undefined
                    ? null
                    : (
                        <section aria-label="카테고리" className="flex flex-col gap-2">
                            {skillsMode ? <h2 className="text-[length:var(--ui-text-sm)] text-muted-foreground">카테고리</h2> : null}
                            <div className="flex flex-wrap gap-2">{(categories.length === 0 && app.category !== undefined ? [app.category] : categories).map((category) => <Badge key={category} variant="secondary">{category}</Badge>)}</div>
                        </section>
                    )}
                {install === null ? null : <Consent row={row} state={install} />}
                {app.prompts.length === 0
                    ? null
                    : (
                        <section aria-labelledby="app-prompts" className="flex flex-col gap-2">
                            <h2 id="app-prompts" className="font-medium">예시 프롬프트</h2>
                            <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">{app.prompts.map((prompt) => <li key={prompt}>「{prompt}」</li>)}</ul>
                        </section>
                    )}
            </div>
            {skillsMode ? null : <ConnectorsAside row={row} />}
        </div>
    );
}

/** 내용 탭: 정보(주소 · 권한 · 문의)와 파일(스킬마다의 SKILL.md) */
function Contents({ row }: { readonly row: StoreAppView })
{
    const { read: app } = row;

    return (
        <div className="flex flex-col gap-6 pt-6 text-[length:var(--ui-text-sm)]">
            <Card className="gap-3 px-4 py-4">
                <h2 className="font-medium">정보</h2>
                <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2">
                    <dt className="text-muted-foreground">버전</dt>
                    <dd>{app.version}</dd>
                    <dt className="text-muted-foreground">주소</dt>
                    <dd><code className="break-all">{app.server.url}</code></dd>
                    <dt className="text-muted-foreground">요청하는 권한</dt>
                    <dd><PermissionList row={row} /></dd>
                    {app.privacyPolicyUrl === undefined ? null : <><dt className="text-muted-foreground">개인정보</dt><dd><a href={app.privacyPolicyUrl} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">개인정보 처리방침</a></dd></>}
                    {app.supportEmail === undefined ? null : <><dt className="text-muted-foreground">문의</dt><dd>{app.supportEmail}</dd></>}
                </dl>
            </Card>
            <section aria-label="파일" className="flex flex-col gap-2">
                <h2 className="font-medium">파일</h2>
                {app.skills.length === 0
                    ? <span className="text-muted-foreground">스킬 파일이 없어요.</span>
                    : <ul className="flex flex-col gap-1">{app.skills.map((skill) => <li key={skill.name}><code>{`skills/${skill.name}/SKILL.md`}</code></li>)}</ul>}
            </section>
        </div>
    );
}

function Skills({ row, skillsMode }: { readonly row: StoreAppView; readonly skillsMode: boolean })
{
    const { skills } = row.read;

    return (
        <section aria-label="스킬" className="flex flex-col gap-3 pt-6">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">/로 호출하거나 에이전트가 알아서 써요.</p>
            {skills.length === 0 ? <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 앱에는 스킬이 없어요.</span> : <AppSkillList skills={skills} />}
        </section>
    );
}

/** 커넥터 탭: 이 앱이 쓰는 커넥터(앱의 서버)와 연결 상태. 설치하기 전에는 연결할 수 없다 */
function Connectors({ row, connection }: { readonly row: StoreAppView; readonly connection: ConnectionInfo | undefined })
{
    const { read: app } = row;
    const connectable = row.installed !== undefined && !row.installed.outdated;

    return (
        <section aria-label="연결" className="flex flex-col gap-3 pt-6">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 앱이 쓰는 커넥터예요. 하나씩 연결해야 써요.</p>
            <div className="flex items-center gap-3 border-b py-3">
                <LogoTile name={app.server.name} src={logoSrc(row.logo)} />
                <span className="font-medium">{app.server.name}</span>
                <span className="ml-auto text-[length:var(--ui-text-sm)]">
                    {connectable
                        ? <AppConnection appId={row.listing.slug} appName={app.displayName} initial={connection} />
                        : <span className="text-muted-foreground">조직에 설치한 뒤에 연결해요.</span>}
                </span>
            </div>
        </section>
    );
}

/** 설치한 뒤 머리 오른쪽의 `···`. 앱 열기 · 권한은 위, 삭제는 구분선 아래 맨 끝의 빨간 글이다 */
function InstalledMenu({ row, onPermissions, onRemove }: { readonly row: StoreAppView; readonly onPermissions: () => void; readonly onRemove: () => void })
{
    const router = useRouter();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label={`${row.read.displayName} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuItem onClick={() => router.push(paths.openApp(row.listing.slug))}>앱 열기</DropdownMenuItem>
                <DropdownMenuItem onClick={onPermissions}>권한</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={onRemove}><Trash aria-hidden />삭제</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Detail({ page }: { readonly page: StoreAppPage })
{
    const router = useRouter();
    const { row, connection, usage } = page;
    const { read: app } = row;
    const install = useInstall(row);
    const search = useSearchParams();
    const skillsMode = search.get("from") === "skills";
    const [tab, setTab] = useState(search.get("tab") === "skills" ? "skills" : "overview");
    const now = useNowOnce();
    const [copied, setCopied] = useState(false);
    const [, startTransition] = useTransition();
    const [managing, setManaging] = useState(false);
    const [removing, setRemoving] = useState(false);
    const settled = row.installed !== undefined && !row.installed.outdated;
    const installAction = <Button disabled={install.saving} onClick={install.install}>{install.updating ? "업데이트하기" : skillsMode ? "추가" : "조직에 설치하기"}</Button>;
    const copyLink = (
        <Button type="button" variant="ghost" onClick={() => void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true)).catch(() => undefined)}>
            <Link data-icon="inline-start" aria-hidden />{copied ? "복사했어요" : "링크 복사"}
        </Button>
    );
    const main = settled ? <InstalledMenu row={row} onPermissions={() => setManaging(true)} onRemove={() => setRemoving(true)} /> : installAction;

    return (
        <ScreenFrame
            title={app.displayName}
            {...(skillsMode ? { back: { label: "스킬", href: paths.skills("store") } } : {})}
            actions={skillsMode ? <>{copyLink}{main}</> : main}
        >
            <div className="-mt-3 flex items-center gap-3">
                <LogoTile name={app.displayName} src={logoSrc(row.logo)} />
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                    {skillsMode
                        ? skillDetailSubtitle({ publisher: row.publisherName, version: app.version, skills: app.skills.length, updated: since(row.listing.publishedAt, now) })
                        : detailSubtitle({ publisher: row.publisherName, version: app.version, skills: app.skills.length })}
                </span>
                {skillsMode && isNewListing(row.listing.publishedAt, now) ? <Badge variant="secondary">신규</Badge> : null}
                {row.installed?.outdated === true ? <Badge variant="outline">업데이트 있음</Badge> : null}
            </div>
            <Tabs value={tab} onValueChange={setTab}>
                <TabsList variant="line">
                    <TabsTrigger value="overview">개요</TabsTrigger>
                    <TabsTrigger value="contents">내용</TabsTrigger>
                    <TabsTrigger value="skills">{tabLabel("스킬", app.skills.length)}</TabsTrigger>
                    {skillsMode ? null : <TabsTrigger value="connectors">커넥터</TabsTrigger>}
                </TabsList>
                <TabsContent value="overview"><Overview row={row} install={settled ? null : install} skillsMode={skillsMode} usage={usage} /></TabsContent>
                <TabsContent value="contents">{skillsMode ? <StoreAppFiles slug={row.listing.slug} appName={app.displayName} /> : <Contents row={row} />}</TabsContent>
                <TabsContent value="skills"><Skills row={row} skillsMode={skillsMode} /></TabsContent>
                {skillsMode ? null : <TabsContent value="connectors"><Connectors row={row} connection={connection} /></TabsContent>}
            </Tabs>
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
                                        router.push(paths.apps("mine"));
                                    }
                                });
                            }}
                        >
                            삭제
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </ScreenFrame>
    );
}

export function StoreAppDetail({ page }: { readonly page: StoreAppPage | undefined })
{
    if (page === undefined)
    {
        return <ScreenFrame title="앱"><ErrorText>이 앱을 찾을 수 없어요.</ErrorText></ScreenFrame>;
    }

    return <Detail page={page} />;
}
