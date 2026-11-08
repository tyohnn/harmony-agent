"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { toast } from "@os-playground/ui/components/toast";
import { Plus } from "@os-playground/ui/icons";

import { ActivityPill, ListToolbar } from "@/components/list/ListToolbar";
import { matchesQuery, type ActivityFilter } from "@/components/list/filters";
import { ResourceTable, type Column, type RowAction } from "@/components/list/ResourceTable";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { monthDay } from "@/lib/format";
import { paths } from "@/lib/paths";
import { archiveVault, listVaults, type VaultRow, type VaultSummary } from "@/lib/vaultsApi";

import { AddCredentialDialog } from "./AddCredentialDialog";
import { VaultNameDialog } from "./VaultNameDialog";
import { archiveCopy } from "./vaultCopy";
import { vaultDisplayId } from "./vaultText";

/**
 * 자격 증명 금고 목록. Console 의 금고 목록을 따른다: 번호 · 이름 · 만든 사람 · 만든 날, 줄 메뉴는 이름 바꾸기와 보관.
 *
 * ⚠ 「금고 만들기」는 이름을 받고 곧바로 「첫 자격 증명 넣기」로 이어진다. 「나중에 하기」로 건너뛰어도 금고는 이미 서 있다.
 * ⚠ 상태의 기본값 「활성」은 보관한 금고를 가린다. 「전체」를 고르면 보관한 것도 흐리게 선다.
 */
const archived = (row: VaultSummary): boolean => row.vault.archivedAt !== undefined;

export function VaultsList()
{
    const [rows, setRows] = useState<ReadonlyArray<VaultSummary> | null>(null);
    const [search, setSearch] = useState("");
    const [activity, setActivity] = useState<ActivityFilter>("active");
    const [creating, setCreating] = useState(false);
    const [renaming, setRenaming] = useState<VaultSummary | null>(null);
    const [first, setFirst] = useState<VaultRow | null>(null);

    const load = useCallback(() => void listVaults().then((next) => setRows(next ?? [])), []);

    useEffect(() =>
    {
        load();
    }, [load]);

    const shown = rows === null ? null : rows.filter((row) => (activity === "all" || !archived(row)) && matchesQuery(search, row.vault.name, [vaultDisplayId(row.vault.id), row.vault.id]));

    const columns: ReadonlyArray<Column<VaultSummary>> = [
        {
            id: "name",
            header: "이름",
            cell: (row) => (
                <span className="flex items-center gap-2">
                    <Link href={paths.vault(row.vault.id)} className="font-medium hover:underline">{row.vault.name}</Link>
                    {archived(row) ? <Badge variant="outline">보관됨</Badge> : null}
                </span>
            ),
        },
        { id: "creator", header: "만든 사람", className: "text-muted-foreground", cell: (row) => row.createdByName ?? "" },
        { id: "created", header: "만든 날", className: "text-muted-foreground", cell: (row) => monthDay(row.vault.createdAt) },
    ];

    const actions: ReadonlyArray<RowAction<VaultSummary>> = [
        { id: "rename", label: "이름 바꾸기", show: (row) => !archived(row), run: ([row]) => setRenaming(row ?? null) },
        {
            id: "archive",
            label: "보관",
            tone: "danger",
            show: (row) => !archived(row),
            confirm: ([row]) => archiveCopy(row?.vault.name ?? ""),
            run: async ([row]) =>
            {
                const sent = row === undefined ? undefined : await archiveVault(row.vault.id);

                if (sent !== undefined && !sent.ok)
                {
                    toast.add({ title: "금고를 보관하지 못했어요", description: sent.error, type: "error" });
                }
            },
        },
    ];

    const createButton = <Button onClick={() => setCreating(true)}><Plus data-icon="inline-start" aria-hidden />금고 만들기</Button>;
    const nothing = rows?.length === 0
        ? <EmptyState title="아직 금고가 없어요" action={<Button onClick={() => setCreating(true)}>첫 금고 만들기</Button>} />
        : <EmptyState title="맞는 금고가 없어요" description="검색어나 조건을 바꿔 보세요." />;

    return (
        <ScreenFrame title="자격 증명 금고" actions={createButton}>
            {rows?.length === 0
                ? null
                : (
                    <ListToolbar search={search} onSearch={setSearch}>
                        <ActivityPill value={activity} onChange={setActivity} />
                    </ListToolbar>
                )}
            <ResourceTable
                label="금고"
                rows={shown}
                getId={(row) => row.vault.id}
                rowName={(row) => row.vault.name}
                displayId={(row) => vaultDisplayId(row.vault.id)}
                columns={columns}
                rowHref={(row) => paths.vault(row.vault.id)}
                actions={actions}
                muted={archived}
                empty={nothing}
                onChanged={load}
            />
            <VaultNameDialog open={creating} onOpenChange={setCreating} onSaved={(vault) => { load(); setFirst(vault); }} />
            <VaultNameDialog vault={renaming?.vault} open={renaming !== null} onOpenChange={(open) => { if (!open) { setRenaming(null); } }} onSaved={load} />
            {first === null ? null : <AddCredentialDialog first vaultId={first.id} vaultName={first.name} open onOpenChange={(open) => { if (!open) { setFirst(null); } }} onAdded={load} />}
        </ScreenFrame>
    );
}
