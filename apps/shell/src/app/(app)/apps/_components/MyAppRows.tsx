"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { cn } from "@os-playground/ui/lib/utils";
import { Archive, CircleCheck, MoreActions, Trash } from "@os-playground/ui/icons";

import { KeyDialog, startConnection } from "@/components/apps/AppConnection";
import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { LogoTile } from "@/components/apps/LogoTile";
import { disconnectAppAction } from "@/app/(app)/_lib/connectionActions";
import { removeAppAction } from "@/app/(app)/_lib/appActions";
import type { InstalledApp } from "@/lib/installedApps";
import { paths } from "@/lib/paths";
import { logoSrc } from "@/lib/store";

import type { InstalledAppRow } from "../_lib/loadApps";

import { rowActionOf, type MyAppRow, type RowAction } from "./myApps";
import { ArchiveOrgAppDialog } from "./OrgAppDialogs";

/**
 * 「앱」의 설치한 줄(2026-11-17, 실물 Claude 의 플러그인 줄): 로고 · 이름(스토어 · 카탈로그에서 받은 앱이면 확인 표시) · 회색 「무엇이 들었나 · 출처」 ·
 * 오른쪽 끝의 `···`. 첫 화면의 「내 앱」과 모두 보기(`/apps/mine`)가 함께 쓴다.
 *
 * ⚠ 할 일이 있는 줄에만 배지 하나와 단추 하나가 선다(`rowActionOf`): 확인이 필요해요는 「로그인 만료」와 「다시 연결」, 꺼짐은 「연결하기」.
 *    단추는 조직 전체 연결을 로그인(OAuth)으로 시작하고(`startConnection`), 키만 받는 앱이면 API 키 창을 연다. 「API 키 넣기」 · 「연결 끊기」는 `···` 에 선다.
 * ⚠ 조직 앱은 이름이 앱의 페이지로 가고 `···` 에 「보관」이 선다(삭제하지 않는다). 그 밖의 앱은 `···` 에 권한 · 삭제가 선다.
 *    허용한 권한은 `···` › 「권한」 창과 상세의 권한 탭에서 보고, 앱에 든 스킬은 상세의 「스킬」에서 본다.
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

function RowMenu({ row, action, onKey, onManage, onRemove, onArchive }: {
    readonly row: Row;
    readonly action: RowAction;
    readonly onKey: () => void;
    readonly onManage: () => void;
    readonly onRemove: () => void;
    readonly onArchive: () => void;
})
{
    const router = useRouter();
    const [, startTransition] = useTransition();
    const connection = (
        <>
            {action.keyLabel === undefined ? null : <DropdownMenuItem onClick={onKey}>{action.keyLabel}</DropdownMenuItem>}
            {action.disconnect ? <DropdownMenuItem onClick={() => startTransition(async () => { await disconnectAppAction(row.id, undefined); })}>연결 끊기</DropdownMenuItem> : null}
        </>
    );

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${row.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
                {row.origin === "org"
                    ? (
                        <>
                            <DropdownMenuItem onClick={() => router.push(paths.orgApp(row.id))}>열기</DropdownMenuItem>
                            {connection}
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
                            {connection}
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
    const app: InstalledApp | undefined = row.installed?.app;
    const action = rowActionOf(row.standing, row.installed?.connection);
    const [keying, setKeying] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | undefined>(undefined);

    const act = (): void =>
    {
        if (action.button?.via === "key")
        {
            setKeying(true);

            return;
        }

        setBusy(true);
        setError(undefined);
        void startConnection(row.id).then((failed) =>
        {
            if (failed !== undefined)
            {
                setBusy(false);
                setError(failed);
            }
        });
    };

    return (
        <li
            data-app={row.id}
            data-standing={row.standing}
            className={cn("flex items-center gap-3 py-3", look === "attention" ? "rounded-xl bg-muted/60 px-4" : "-mx-2 rounded-lg px-2 hover:bg-muted/40")}
        >
            <LogoTile name={row.name} src={logoSrc(app?.logo)} />
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">{nameOf(row)}{row.verified ? <VerifiedMark /> : null}</span>
                <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.line}</span>
                {error === undefined ? null : <span role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{error}</span>}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-2">
                {action.badge === undefined ? null : <span className="text-[length:var(--ui-text-xs)] font-medium text-warning">{action.badge}</span>}
                {action.button === undefined ? null : <Button variant="secondary" size="sm" disabled={busy} aria-label={`${row.name} ${action.button.label}`} onClick={act}>{action.button.label}</Button>}
                <RowMenu row={row} action={action} onKey={() => setKeying(true)} onManage={onManage} onRemove={onRemove} onArchive={onArchive} />
            </span>
            {action.keyLabel === undefined && action.button?.via !== "key" ? null : <KeyDialog appId={row.id} appName={row.name} open={keying} onOpenChange={setKeying} onSaved={() => undefined} />}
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
