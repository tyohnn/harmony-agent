"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { toast } from "@os-playground/ui/components/toast";
import { Key, MoreHorizontal, Plus } from "@os-playground/ui/icons";

import { DetailFrame, DetailFramePending } from "@/components/config/DetailFrame";
import { ListToolbar, ActivityPill } from "@/components/list/ListToolbar";
import { matchesQuery, type ActivityFilter } from "@/components/list/filters";
import { ResourceTable, type Column, type RowAction } from "@/components/list/ResourceTable";
import { PendingSection } from "@/components/screen/Pending";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";
import { archiveCredential, archiveVault, deleteCredential, deleteVault, vaultDetail, type CredentialRow, type VaultDetail as Detail } from "@/lib/vaultsApi";

import { since } from "../../_components/labels";
import { AddCredentialDialog } from "./AddCredentialDialog";
import { VaultNameDialog } from "./VaultNameDialog";
import { archiveCopy, archiveCredentialCopy, deleteCopy, deleteCredentialCopy } from "./vaultCopy";
import { authLabel, credentialDisplayId, subtitleOf, vaultDisplayId } from "./vaultText";

/**
 * 금고 하나. Console 의 금고 상세를 따른다: 머리(이름 · 번호 · 마지막 업데이트)와 「자격 증명 넣기」 · ⋯(이름 바꾸기 · 보관하기 · 지우기),
 * 아래에 자격 증명 표(번호 · 이름 · 인증 · 마지막 사용 · 업데이트)와 검색 · 상태.
 *
 * ⚠ 보관한 금고는 이름 옆에 「보관됨」이 붙고 「자격 증명 넣기」와 이름 바꾸기가 사라진다. 표는 읽기만 한다.
 * ⚠ 표에는 값이 오지 않는다. 값은 넣을 때 한 번 보내고 다시 볼 수 없어서, 줄에는 종류와 연결 상태만 선다.
 */
type Pending = "archive" | "delete" | null;

const archivedRow = (row: CredentialRow): boolean => row.archivedAt !== undefined;

const failed = (title: string, error: string): void =>
{
    toast.add({ title, description: error, type: "error" });
};

export function VaultDetailPending()
{
    return (
        <DetailFramePending
            crumbs={[{ label: "자격 증명 금고", href: paths.vaults() }]}
            icon={<Key className="size-6 text-muted-foreground" aria-hidden />}
            actions={<Button disabled><Plus data-icon="inline-start" aria-hidden />자격 증명 넣기</Button>}
        >
            <PendingSection blocks={2} />
        </DetailFramePending>
    );
}

export function VaultDetail({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const now = useNowOnce();
    const [detail, setDetail] = useState<Detail | null | undefined>(null);
    const [pending, setPending] = useState<Pending>(null);
    const [adding, setAdding] = useState(false);
    const [renaming, setRenaming] = useState(false);
    const [search, setSearch] = useState("");
    const [activity, setActivity] = useState<ActivityFilter>("active");

    const load = useCallback(() => void vaultDetail(id).then(setDetail), [id]);

    useEffect(() =>
    {
        load();
    }, [load]);

    if (detail === null)
    {
        return <VaultDetailPending />;
    }

    if (detail === undefined)
    {
        return <EmptyState className="h-full" title="금고를 찾을 수 없어요" action={<Button nativeButton={false} render={<Link href={paths.vaults()} />}>금고 목록 보기</Button>} />;
    }

    const { vault } = detail;
    const archived = vault.archivedAt !== undefined;
    const rows = detail.credentialList.filter((row) => (activity === "all" || !archivedRow(row)) && matchesQuery(search, row.name, [credentialDisplayId(row.id), row.id]));

    const confirm = (): void =>
    {
        const target = pending;

        setPending(null);

        if (target === "archive")
        {
            void archiveVault(id).then((sent) => (sent.ok ? load() : failed("금고를 보관하지 못했어요", sent.error)));
        }

        if (target === "delete")
        {
            void deleteVault(id).then((sent) => (sent.ok ? router.push(paths.vaults()) : failed("금고를 지우지 못했어요", sent.error)));
        }
    };

    const columns: ReadonlyArray<Column<CredentialRow>> = [
        {
            id: "name",
            header: "이름",
            className: "max-w-md",
            cell: (row) => (
                <>
                    <span className="flex items-center gap-2"><span className="font-medium">{row.name}</span>{archivedRow(row) ? <Badge variant="outline">보관됨</Badge> : null}</span>
                    {subtitleOf(row) === undefined ? null : <p className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{subtitleOf(row)}</p>}
                </>
            ),
        },
        { id: "auth", header: "인증", cell: (row) => authLabel(row) },
        { id: "used", header: "마지막 사용", className: "text-muted-foreground", cell: (row) => (row.lastUsedAt === undefined ? "없음" : since(row.lastUsedAt, now)) },
        { id: "updated", header: "업데이트", className: "text-muted-foreground", cell: (row) => since(row.updatedAt, now) },
    ];

    const actions: ReadonlyArray<RowAction<CredentialRow>> = archived
        ? []
        : [
            {
                id: "archive",
                label: "보관",
                show: (row) => !archivedRow(row),
                confirm: ([row]) => archiveCredentialCopy(row?.name ?? ""),
                run: async ([row]) =>
                {
                    const sent = row === undefined ? undefined : await archiveCredential(id, row.id);

                    if (sent !== undefined && !sent.ok)
                    {
                        failed("자격 증명을 보관하지 못했어요", sent.error);
                    }
                },
            },
            {
                id: "delete",
                label: "지우기",
                tone: "danger",
                confirm: ([row]) => deleteCredentialCopy(row?.name ?? ""),
                run: async ([row]) =>
                {
                    const sent = row === undefined ? undefined : await deleteCredential(id, row.id);

                    if (sent !== undefined && !sent.ok)
                    {
                        failed("자격 증명을 지우지 못했어요", sent.error);
                    }
                },
            },
        ];

    const copy = pending === "delete" ? deleteCopy(vault.name) : archiveCopy(vault.name);
    const addButton = <Button onClick={() => setAdding(true)}><Plus data-icon="inline-start" aria-hidden />자격 증명 넣기</Button>;

    return (
        <DetailFrame
            crumbs={[{ label: "자격 증명 금고", href: paths.vaults() }, { label: vault.name }]}
            icon={<Key className="size-6 text-muted-foreground" aria-hidden />}
            title={<>{vault.name}{archived ? <Badge variant="outline">보관됨</Badge> : null}</>}
            id={vaultDisplayId(vault.id)}
            updated={since(vault.updatedAt, now)}
            actions={
                <>
                    {archived ? null : addButton}
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {archived ? null : <DropdownMenuItem onClick={() => setRenaming(true)}>이름 바꾸기</DropdownMenuItem>}
                            {archived ? null : <DropdownMenuItem onClick={() => setPending("archive")}>보관하기</DropdownMenuItem>}
                            <DropdownMenuItem variant="destructive" onClick={() => setPending("delete")}>지우기</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            }
        >
            <div className="flex flex-col gap-4 pt-6">
                {detail.credentialList.length === 0
                    ? null
                    : (
                        <ListToolbar search={search} onSearch={setSearch}>
                            <ActivityPill value={activity} onChange={setActivity} />
                        </ListToolbar>
                    )}
                <ResourceTable
                    label="자격 증명"
                    rows={rows}
                    getId={(row) => row.id}
                    rowName={(row) => row.name}
                    displayId={(row) => credentialDisplayId(row.id)}
                    columns={columns}
                    actions={actions}
                    muted={archivedRow}
                    empty={detail.credentialList.length === 0
                        ? <EmptyState title="아직 자격 증명이 없어요" {...(archived ? {} : { action: addButton })} />
                        : <EmptyState title="맞는 자격 증명이 없어요" description="검색어나 조건을 바꿔 보세요." />}
                    onChanged={load}
                />
            </div>

            <AddCredentialDialog vaultId={id} vaultName={vault.name} open={adding} onOpenChange={setAdding} onAdded={load} />
            <VaultNameDialog vault={vault} open={renaming} onOpenChange={setRenaming} onSaved={load} />

            <AlertDialog open={pending !== null} onOpenChange={(open) => setPending(open ? pending : null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{copy.title}</AlertDialogTitle>
                        <AlertDialogDescription>{copy.description}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant={pending === "delete" ? "destructive" : "default"} onClick={confirm}>{copy.action}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </DetailFrame>
    );
}
