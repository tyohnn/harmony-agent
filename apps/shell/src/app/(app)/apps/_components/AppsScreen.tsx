"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PERMISSION_COPY } from "@os-playground/apps";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Archive, Blocks, MoreActions, Plus, Trash } from "@os-playground/ui/icons";

import { AppConnection } from "@/components/apps/AppConnection";
import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { AppSkillList } from "@/components/apps/AppSkillList";
import { LogoTile } from "@/components/apps/LogoTile";
import { MyConnectors } from "@/components/apps/MyConnectors";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { ErrorText } from "@/components/screen/ErrorText";
import { removeAppAction } from "@/app/(app)/_lib/appActions";
import { SkillReviewQueue } from "@/app/(app)/skills/_components/SkillReviewQueue";
import type { InstalledApp } from "@/lib/installedApps";
import { paths } from "@/lib/paths";
import { AppSkillView, logoSrc } from "@/lib/store";

import type { InstalledAppRow } from "../_lib/loadApps";
import type { AppsData } from "../_lib/loadAppsPage";

import { InstallDialog } from "./InstallDialog";
import { myAppRows, type MyAppRow } from "./myApps";
import { ArchiveOrgAppDialog, CreateOrgAppDialog } from "./OrgAppDialogs";

/**
 * 「앱」의 내 항목(2026-11-16). 설치하는 단위는 앱 하나라, 설치한 것을 한 목록으로 보인다: 조직 앱(커넥터 없는 것도) · 커넥터 · 스토어 앱 · 붙여 넣은 앱
 * (`docs/decisions/2026-11-16-설치하는-단위는-앱-하나이고-조직이-만든-스킬은-조직-앱에-든다.md`). 차례와 회색 글은 `myApps.ts` 가 짓는다.
 *
 * ⚠ 줄은 아이콘 · 이름 · 회색 글 · 연결 · `···` 이다. 조직 앱이 아닌 앱은 `···` 에 권한과 삭제가 서고, 조직 앱은 그 앱의 페이지로 가는 이름과 「보관」이 선다
 *    (조직 앱은 삭제하지 않고 보관한다). 커넥터를 이은 조직 앱만 연결이 선다.
 * ⚠ 스토어 · 커넥터 · 붙여 넣은 앱에 든 스킬은 줄 밑에 **읽기 전용**으로 접어 둔다. 앱 개발자만 고친다. 조직이 고치는 스킬은 조직 앱의 페이지에 선다.
 * ⚠ 목록 아래에 스킬의 심사 대기(심사자에게만)와 「내 연결」(커넥터 표 · 앱 연결)이 선다. 옛 사용자 지정 › 스킬 · 커넥터의 내 항목을 옮긴 것이다.
 * ⚠ **값은 서버가 함께 읽어 넘긴다**(`apps/_lib/loadAppsPage.ts`). 설치 · 삭제 · 만들기 · 보관은 Server Action 이고 끝나면 서버가 다시 그린다.
 */
type Mine = Extract<AppsData, { readonly kind: "mine" }>;

/** 앱에 든 스킬. 앱 개발자가 패키지에 넣은 것이라 고치는 단추 없이 이름과 설명만 보인다 */
function AppSkills({ skills }: { readonly skills: ReadonlyArray<AppSkillView> })
{
    return (
        <section aria-label="앱의 스킬" className="flex flex-col gap-1 pt-1 text-[length:var(--ui-text-sm)]">
            <span className="text-muted-foreground">앱 개발자만 고칠 수 있어요.</span>
            <AppSkillList skills={skills} />
        </section>
    );
}

function RowShell({ id, logo, title, subtitle, granted, trailing, children }: {
    readonly id: string;
    readonly logo: ReactNode;
    readonly title: ReactNode;
    readonly subtitle: string;
    readonly granted?: InstalledApp["granted"] | undefined;
    readonly trailing: ReactNode;
    readonly children?: ReactNode;
})
{
    return (
        <li data-app={id} className="flex flex-col gap-2 border-b py-3 last:border-b-0">
            <div className="flex items-center gap-3">
                {logo}
                <span className="flex min-w-0 flex-col">
                    {title}
                    <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{subtitle}</span>
                    {granted === undefined || granted.length === 0
                        ? null
                        : <span aria-label="허용한 권한" className="mt-1 flex flex-wrap gap-1">{granted.map((permission) => <Badge key={permission} variant="outline">{PERMISSION_COPY[permission].title}</Badge>)}</span>}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1">{trailing}</span>
            </div>
            {children}
        </li>
    );
}

/** 조직 앱의 줄. 이름이 앱의 페이지로 가고, 커넥터를 이었으면 조직 전체 연결이 선다 */
function OrgRow({ row, onArchive }: { readonly row: Extract<MyAppRow<InstalledAppRow>, { readonly kind: "org" }>; readonly onArchive: () => void })
{
    const router = useRouter();
    const installed = row.installed;

    return (
        <RowShell
            id={row.id}
            logo={<LogoTile name={row.name} src={logoSrc(installed?.app.logo)} />}
            title={<Link href={paths.orgApp(row.id)} className="font-medium hover:underline">{row.name}</Link>}
            subtitle={row.subtitle}
            trailing={(
                <>
                    {installed === undefined ? null : <AppConnection appId={row.id} appName={row.name} initial={installed.connection} label="조직 전체" />}
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${row.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-40">
                            <DropdownMenuItem onClick={() => router.push(paths.orgApp(row.id))}>열기</DropdownMenuItem>
                            {row.org.canArchive
                                ? (
                                    <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem variant="destructive" onClick={onArchive}><Archive aria-hidden />보관</DropdownMenuItem>
                                    </>
                                )
                                : null}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            )}
        />
    );
}

/** 설치한 앱의 줄. 오른쪽에 조직 전체 연결과 `···` 메뉴(권한 · 삭제)가 서고, 든 스킬은 줄 밑에 접어 둔다 */
function InstalledRow({ row, onManage, onRemove }: { readonly row: Extract<MyAppRow<InstalledAppRow>, { readonly kind: "installed" }>; readonly onManage: () => void; readonly onRemove: () => void })
{
    const { app, connection } = row.installed;

    return (
        <RowShell
            id={app.id}
            logo={<LogoTile name={app.name} src={logoSrc(app.logo)} />}
            title={<span className="font-medium">{app.name}</span>}
            subtitle={row.subtitle}
            granted={app.granted}
            trailing={(
                <>
                    <AppConnection appId={app.id} appName={app.name} initial={connection} label="조직 전체" />
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${app.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-40">
                            <DropdownMenuItem onClick={onManage}>권한</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={onRemove}><Trash aria-hidden />삭제</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            )}
        >
            {app.skills === undefined || app.skills.length === 0
                ? null
                : (
                    <details className="pl-12 text-[length:var(--ui-text-sm)]">
                        <summary className="cursor-pointer text-muted-foreground">{`스킬 ${app.skills.length}`}</summary>
                        <AppSkills skills={app.skills} />
                    </details>
                )}
        </RowShell>
    );
}

function Section({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <section aria-label={label} className="flex flex-col gap-3">
            <h2 className="text-[length:var(--ui-text-sm)] font-medium">{label}</h2>
            {children}
        </section>
    );
}

export function AppsScreen({ toolbar, data }: { readonly toolbar?: ReactNode; readonly data: Mine })
{
    const [installing, setInstalling] = useState(false);
    const [creating, setCreating] = useState(false);
    const [managing, setManaging] = useState<string | null>(null);
    const [removing, setRemoving] = useState<InstalledApp | null>(null);
    const [archiving, setArchiving] = useState<{ readonly id: string; readonly name: string } | null>(null);
    const [, startTransition] = useTransition();

    const remove = (target: InstalledApp): void =>
    {
        startTransition(async () =>
        {
            await removeAppAction(target.id, false);
        });
    };

    const rows = data.apps === undefined ? undefined : myAppRows(data.apps, data.orgApps ?? []);
    const actions = (
        <>
            <Button variant="outline" onClick={() => setInstalling(true)}>앱 설치</Button>
            <Button onClick={() => setCreating(true)}><Plus data-icon="inline-start" aria-hidden />앱 만들기</Button>
        </>
    );

    return (
        <ScreenFrame title="앱" toolbar={toolbar} actions={actions}>
            <div className="flex flex-col gap-8">
                {rows === undefined
                    ? <ErrorText>앱 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                    : rows.length === 0
                        ? <EmptyState media={<Blocks className="size-6" aria-hidden />} title="아직 설치한 앱이 없어요" />
                        : (
                            <ul aria-label="설치한 앱" data-reveal="" className="flex flex-col">
                                {rows.map((row) => (row.kind === "org"
                                    ? <OrgRow key={row.id} row={row} onArchive={() => setArchiving({ id: row.id, name: row.name })} />
                                    : <InstalledRow key={row.id} row={row} onManage={() => setManaging(row.id)} onRemove={() => setRemoving(row.installed.app)} />))}
                            </ul>
                        )}
                {data.orgApps === undefined ? <ErrorText size="sm">조직 앱을 읽지 못했어요. 새로고침해 주세요.</ErrorText> : null}
                <SkillReviewQueue rows={data.queue} />
                <Section label="내 연결"><MyConnectors view={data.connections} /></Section>
            </div>
            <InstallDialog open={installing} onOpenChange={setInstalling} />
            <CreateOrgAppDialog open={creating} onOpenChange={setCreating} />
            <ArchiveOrgAppDialog target={archiving} onClose={() => setArchiving(null)} />
            {managing === null ? null : <AppPermissionsDialog appId={managing} open onOpenChange={(open) => setManaging(open ? managing : null)} />}
            <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{`「${removing?.name ?? ""}」 앱을 삭제할까요?`}</AlertDialogTitle>
                        <AlertDialogDescription>이 조직의 에이전트가 더는 이 앱을 쓰지 못해요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                const target = removing;

                                setRemoving(null);

                                if (target !== null)
                                {
                                    remove(target);
                                }
                            }}
                        >
                            삭제하기
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </ScreenFrame>
    );
}
