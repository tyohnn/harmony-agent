"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PERMISSION_COPY } from "@os-playground/apps";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { cn } from "@os-playground/ui/lib/utils";
import { Archive, CircleCheck, MoreActions, Trash } from "@os-playground/ui/icons";

import { AppConnection } from "@/components/apps/AppConnection";
import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { AppSkillList } from "@/components/apps/AppSkillList";
import { LogoTile } from "@/components/apps/LogoTile";
import { disconnectAppAction } from "@/app/(app)/_lib/connectionActions";
import { removeAppAction } from "@/app/(app)/_lib/appActions";
import type { InstalledApp } from "@/lib/installedApps";
import { paths } from "@/lib/paths";
import { logoSrc } from "@/lib/store";

import type { InstalledAppRow } from "../_lib/loadApps";

import type { MyAppRow } from "./myApps";
import { ArchiveOrgAppDialog } from "./OrgAppDialogs";

/**
 * 「앱」의 설치한 줄(2026-11-17, 실물 Claude 의 플러그인 줄): 로고 · 이름(스토어 · 카탈로그에서 받은 앱이면 확인 표시) · 회색 「무엇이 들었나 · 출처」 ·
 * 오른쪽의 형편과 단추 · `···`. 첫 화면의 「내 앱」과 모두 보기(`/apps/mine`)가 함께 쓴다.
 *
 * ⚠ 켜진 줄에는 연결 단추가 서지 않는다. 연결이 끝났거나(확인이 필요해요) 아직 연결하지 않은(꺼짐) 줄에만 조직 전체 연결의 배지와 단추가 서고,
 *    연결된 줄의 「연결 끊기」는 `···` 에 선다(조직 전체 연결을 맺고 끊을 수 있는 사람에게만).
 * ⚠ 조직 앱은 이름이 앱의 페이지로 가고 `···` 에 「보관」이 선다(삭제하지 않는다). 그 밖의 앱은 `···` 에 권한 · 삭제가 선다.
 * ⚠ 스토어 · 커넥터 · 붙여 넣은 앱에 든 스킬은 줄 밑에 읽기 전용으로 접어 둔다. 앱 개발자만 고친다.
 */
type Row = MyAppRow<InstalledAppRow>;

export type RowLook = "plain" | "attention";

function VerifiedMark()
{
    return <CircleCheck role="img" aria-label="확인된 앱" className="size-3.5 shrink-0 text-muted-foreground" />;
}

function nameOf(row: Row): ReactNode
{
    if (row.origin === "org")
    {
        return <Link href={paths.orgApp(row.id)} className="truncate font-medium hover:underline">{row.name}</Link>;
    }

    const kind = row.installed.app.kind;

    return kind === "listing" || kind === "version"
        ? <Link href={paths.app(row.id)} className="truncate font-medium hover:underline">{row.name}</Link>
        : <span className="truncate font-medium">{row.name}</span>;
}

/** 연결을 끊을 수 있는 켜진 줄인가. 조직 전체 연결이 연결됨이고 맺고 끊을 수 있는 사람이어야 한다 */
const disconnectable = (row: Row): boolean =>
{
    const info = row.installed?.connection;

    return row.standing === "on" && info !== undefined && info.protected && info.state === "connected" && info.manageable !== false;
};

function RowMenu({ row, onManage, onRemove, onArchive }: { readonly row: Row; readonly onManage: () => void; readonly onRemove: () => void; readonly onArchive: () => void })
{
    const router = useRouter();
    const [, startTransition] = useTransition();
    const disconnect = disconnectable(row)
        ? <DropdownMenuItem onClick={() => startTransition(async () => { await disconnectAppAction(row.id, undefined); })}>연결 끊기</DropdownMenuItem>
        : null;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${row.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
                {row.origin === "org"
                    ? (
                        <>
                            <DropdownMenuItem onClick={() => router.push(paths.orgApp(row.id))}>열기</DropdownMenuItem>
                            {disconnect}
                            {row.org.canArchive
                                ? (
                                    <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem variant="destructive" onClick={onArchive}><Archive aria-hidden />보관</DropdownMenuItem>
                                    </>
                                )
                                : null}
                        </>
                    )
                    : (
                        <>
                            <DropdownMenuItem onClick={onManage}>권한</DropdownMenuItem>
                            {disconnect}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={onRemove}><Trash aria-hidden />삭제</DropdownMenuItem>
                        </>
                    )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function AppRow({ row, look, onManage, onRemove, onArchive }: { readonly row: Row; readonly look: RowLook; readonly onManage: () => void; readonly onRemove: () => void; readonly onArchive: () => void })
{
    const installed = row.installed;
    const app: InstalledApp | undefined = installed?.app;
    const granted = row.origin === "installed" ? row.installed.app.granted : [];
    const skills = row.origin === "installed" ? row.installed.app.skills ?? [] : [];

    return (
        <li
            data-app={row.id}
            data-standing={row.standing}
            className={cn("flex flex-col gap-2 py-3", look === "attention" ? "rounded-xl bg-muted/60 px-4" : "-mx-2 rounded-lg px-2 hover:bg-muted/40")}
        >
            <div className="flex items-center gap-3">
                <LogoTile name={row.name} src={logoSrc(app?.logo)} />
                <span className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5">{nameOf(row)}{row.verified ? <VerifiedMark /> : null}</span>
                    <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.line}</span>
                    {granted.length === 0
                        ? null
                        : <span aria-label="허용한 권한" className="mt-1 flex flex-wrap gap-1">{granted.map((permission) => <Badge key={permission} variant="outline">{PERMISSION_COPY[permission].title}</Badge>)}</span>}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1">
                    {row.standing === "on" || installed === undefined ? null : <AppConnection appId={row.id} appName={row.name} initial={installed.connection} label="조직 전체" />}
                    <RowMenu row={row} onManage={onManage} onRemove={onRemove} onArchive={onArchive} />
                </span>
            </div>
            {skills.length === 0
                ? null
                : (
                    <details className="pl-12 text-[length:var(--ui-text-sm)]">
                        <summary className="cursor-pointer text-muted-foreground">{`스킬 ${skills.length}`}</summary>
                        <section aria-label="앱의 스킬" className="flex flex-col gap-1 pt-1">
                            <span className="text-muted-foreground">앱 개발자만 고칠 수 있어요.</span>
                            <AppSkillList skills={skills} />
                        </section>
                    </details>
                )}
        </li>
    );
}

/** 설치한 줄의 목록과 그 줄들이 여는 창(권한 · 삭제 · 보관) */
export function MyAppList({ label, rows, look = "plain", footer }: { readonly label: string; readonly rows: ReadonlyArray<Row>; readonly look?: RowLook; readonly footer?: ReactNode })
{
    const [managing, setManaging] = useState<string | null>(null);
    const [removing, setRemoving] = useState<{ readonly id: string; readonly name: string } | null>(null);
    const [archiving, setArchiving] = useState<{ readonly id: string; readonly name: string } | null>(null);
    const [, startTransition] = useTransition();

    return (
        <>
            <ul aria-label={label} data-reveal="" className={cn("flex flex-col", look === "attention" ? "gap-2" : "divide-y divide-border")}>
                {rows.map((row) => (
                    <AppRow
                        key={row.id}
                        row={row}
                        look={look}
                        onManage={() => setManaging(row.id)}
                        onRemove={() => setRemoving({ id: row.id, name: row.name })}
                        onArchive={() => setArchiving({ id: row.id, name: row.name })}
                    />
                ))}
            </ul>
            {footer}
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
                                    startTransition(async () =>
                                    {
                                        await removeAppAction(target.id, false);
                                    });
                                }
                            }}
                        >
                            삭제하기
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
