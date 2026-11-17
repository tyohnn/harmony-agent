"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { cn } from "@os-playground/ui/lib/utils";
import { CircleCheck, MoreActions } from "@os-playground/ui/icons";

import { KeyDialog, startConnection } from "@/components/apps/AppConnection";
import { LogoTile } from "@/components/apps/LogoTile";
import { disconnectAppAction } from "@/app/(app)/_lib/connectionActions";
import { refreshToolsAction, removeAppAction } from "@/app/(app)/_lib/appActions";
import { logoSrc } from "@/lib/store";

import type { InstalledAppRow } from "../_lib/loadApps";

import { rowActionOf, type MyAppRow, type RowAction } from "./myApps";
import { ArchiveOrgAppDialog } from "./OrgAppDialogs";

/**
 * 「앱」의 설치한 줄(2026-11-17, 실물 Claude 의 플러그인 줄): 로고 · 이름(누르면 그 앱의 상세, 스토어 · 카탈로그에서 받은 앱이면 확인 표시) ·
 * 회색 「무엇이 들었나 · 출처」 · 오른쪽 끝의 `···`. 첫 화면의 「내 앱」과 모두 보기(`/apps/mine`)가 함께 쓴다.
 *
 * ⚠ 할 일이 있는 줄에만 배지 하나와 단추 하나가 선다(`rowActionOf`): 확인이 필요해요는 「로그인 만료」와 「다시 연결」, 비활성화는 「연결하기」.
 *    단추는 조직 전체 연결을 로그인(OAuth)으로 시작하고(`startConnection`), 키만 받는 앱이면 API 키 창을 연다.
 * ⚠ 커넥터가 든 앱의 `···` 는 실물 Claude 의 차례다: 「도구 목록 새로고침」 · (키를 받는 커넥터면 「API 키 넣기 / 바꾸기」) · 구분선 · 「연결 끊기」(연결됐고 끊을 수 있을 때) ·
 *    「삭제」(조직 앱은 「보관」). 스킬만 든 앱은 「열기」와 「보관 / 삭제」뿐이다. 권한 · 내 연결 · 에이전트 계정은 앱의 상세에서 본다.
 * ⚠ 줄 사이의 선은 줄의 테두리가 아니라 따로 그린 1px 선이다. 끝이 둥글지 않고 이름의 칸에서 시작하며, 마지막 줄 뒤와 마우스를 올린 줄의 위아래에는 서지 않는다.
 */
type Row = MyAppRow<InstalledAppRow>;

export type RowLook = "plain" | "attention";

/** 줄 사이의 선. 이름의 칸(가장자리 8px + 로고 36px + 틈 12px)에서 시작해 오른쪽 끝까지 곧게 선다 */
export const ROW_SEPARATOR = "after:pointer-events-none after:absolute after:right-2 after:bottom-0 after:left-14 after:h-px after:bg-border after:content-[''] last:after:hidden hover:after:hidden [&:has(+li:hover)]:after:hidden";

function VerifiedMark()
{
    return <CircleCheck role="img" aria-label="확인된 앱" className="size-3.5 shrink-0 text-muted-foreground" />;
}

const hasConnector = (row: Row): boolean => row.content === "connector" || row.content === "both";

function RowMenu({ row, action, onKey, onRemove, onArchive, onProblem }: {
    readonly row: Row;
    readonly action: RowAction;
    readonly onKey: () => void;
    readonly onRemove: () => void;
    readonly onArchive: () => void;
    readonly onProblem: (problem: string | undefined) => void;
})
{
    const router = useRouter();
    const [, startTransition] = useTransition();
    const leave = row.origin === "org"
        ? (row.org.canArchive ? <DropdownMenuItem variant="destructive" onClick={onArchive}>보관</DropdownMenuItem> : null)
        : <DropdownMenuItem variant="destructive" onClick={onRemove}>삭제</DropdownMenuItem>;

    const refreshTools = (): void =>
    {
        onProblem(undefined);
        startTransition(async () =>
        {
            const sent = await refreshToolsAction(row.id);

            onProblem(sent.ok ? undefined : sent.error);
        });
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${row.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                {hasConnector(row)
                    ? (
                        <>
                            <DropdownMenuItem onClick={refreshTools}>도구 목록 새로고침</DropdownMenuItem>
                            {action.keyLabel === undefined ? null : <DropdownMenuItem onClick={onKey}>{action.keyLabel}</DropdownMenuItem>}
                            <DropdownMenuSeparator />
                            {action.disconnect ? <DropdownMenuItem onClick={() => startTransition(async () => { await disconnectAppAction(row.id, undefined); })}>연결 끊기</DropdownMenuItem> : null}
                            {leave}
                        </>
                    )
                    : (
                        <>
                            <DropdownMenuItem onClick={() => router.push(row.href)}>열기</DropdownMenuItem>
                            {leave}
                        </>
                    )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function AppRow({ row, look, onRemove, onArchive }: { readonly row: Row; readonly look: RowLook; readonly onRemove: () => void; readonly onArchive: () => void })
{
    const action = rowActionOf(row.standing, row.installed?.connection);
    const [keying, setKeying] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | undefined>(undefined);

    const act = (): void =>
    {
        if (action.button?.via === "key")
        {
            setKeying(true);

            return;
        }

        setBusy(true);
        setProblem(undefined);
        void startConnection(row.id).then((failed) =>
        {
            if (failed !== undefined)
            {
                setBusy(false);
                setProblem(failed);
            }
        });
    };

    return (
        <li
            data-app={row.id}
            data-standing={row.standing}
            className={cn("relative flex items-center gap-3 py-3", look === "attention" ? "rounded-xl bg-muted/60 px-4" : cn("-mx-2 rounded-lg px-2 hover:bg-muted/40", ROW_SEPARATOR))}
        >
            <LogoTile name={row.name} src={logoSrc(row.installed?.app.logo)} />
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                    <Link href={row.href} className="truncate font-medium hover:underline">{row.name}</Link>
                    {row.verified ? <VerifiedMark /> : null}
                </span>
                <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.line}</span>
                {problem === undefined ? null : <span role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{problem}</span>}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-2">
                {action.badge === undefined ? null : <span className="text-[length:var(--ui-text-xs)] font-medium text-warning">{action.badge}</span>}
                {action.button === undefined ? null : <Button variant="secondary" size="sm" disabled={busy} aria-label={`${row.name} ${action.button.label}`} onClick={act}>{action.button.label}</Button>}
                <RowMenu row={row} action={action} onKey={() => setKeying(true)} onRemove={onRemove} onArchive={onArchive} onProblem={setProblem} />
            </span>
            {action.keyLabel === undefined && action.button?.via !== "key" ? null : <KeyDialog appId={row.id} appName={row.name} open={keying} onOpenChange={setKeying} onSaved={() => undefined} />}
        </li>
    );
}

/** 설치한 줄의 목록과 그 줄들이 여는 창(삭제 · 보관) */
export function MyAppList({ label, rows, look = "plain", footer }: { readonly label: string; readonly rows: ReadonlyArray<Row>; readonly look?: RowLook; readonly footer?: ReactNode })
{
    const [removing, setRemoving] = useState<{ readonly id: string; readonly name: string } | null>(null);
    const [archiving, setArchiving] = useState<{ readonly id: string; readonly name: string } | null>(null);
    const [, startTransition] = useTransition();

    return (
        <>
            <ul aria-label={label} data-reveal="" className={cn("flex flex-col", look === "attention" ? "gap-2" : "")}>
                {rows.map((row) => (
                    <AppRow
                        key={row.id}
                        row={row}
                        look={look}
                        onRemove={() => setRemoving({ id: row.id, name: row.name })}
                        onArchive={() => setArchiving({ id: row.id, name: row.name })}
                    />
                ))}
            </ul>
            {footer}
            <ArchiveOrgAppDialog target={archiving} onClose={() => setArchiving(null)} />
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
