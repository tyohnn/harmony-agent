"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";

import { ListToolbar, PeriodPill } from "@/components/list/ListToolbar";
import { inPeriod, matchesQuery, type Period } from "@/components/list/filters";
import type { QuickviewSpec } from "@/components/list/Quickview";
import { ResourceTable, type Column } from "@/components/list/ResourceTable";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { listMemoryStores, sizeText, storeId, viewPath, type MemoryStore } from "@/lib/memoryStoresApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../_components/labels";

/**
 * 에이전트 › 메모리 저장소. Console 의 Memory stores 목록을 따른다: 번호 · 이름 · 배포 · 파일 수 · 업데이트.
 *
 * ⚠ 저장소는 배포마다의 에이전트 공간 `memory/` 폴더다. 따로 만들지 않고, 배포를 만들면 그 배포의 저장소가 선다. 그래서 「만들기」 단추가 없다.
 * ⚠ 번호는 `memstore_` 를 앞에 단 배포 번호다.
 */
const quickview: QuickviewSpec<MemoryStore> = {
    kind: "메모리 저장소",
    title: (store) => store.name,
    openHref: (store) => paths.memoryStore(store.id),
    summary: (store) => [
        { label: "배포", value: store.agentName === "" ? store.name : `${store.name} · ${store.agentName}` },
        { label: "만든 날", value: new Date(store.createdAt).toLocaleDateString("ko-KR") },
        { label: "업데이트", value: new Date(store.updatedAt).toLocaleString("ko-KR") },
    ],
    raw: (store) => store,
    apiPath: () => paths.memoryStoresApi(),
    extra: (store) => (
        <section aria-label="내용" className="flex flex-col gap-1 px-4 pb-4">
            <h3 className="font-medium">내용</h3>
            {store.files.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">비어 있어요</p>
                : (
                    <ul className="flex flex-col gap-0.5 text-[length:var(--ui-text-sm)]">
                        {store.files.map((file) => (
                            <li key={file.path} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-mono">{viewPath(file.path)}</span><span className="text-muted-foreground">{sizeText(file.size)}</span></li>
                        ))}
                    </ul>
                )}
        </section>
    ),
};

export function MemoryStoreList()
{
    const [stores, setStores] = useState<ReadonlyArray<MemoryStore> | null>(null);
    const [search, setSearch] = useState("");
    const [period, setPeriod] = useState<Period>("all");
    const now = useNowOnce();

    const load = useCallback(() => void listMemoryStores().then(setStores), []);

    useEffect(() =>
    {
        load();
    }, [load]);

    const shown = stores === null
        ? null
        : stores.filter((store) => inPeriod(store.updatedAt, period, now === 0 ? undefined : now) && matchesQuery(search, store.name, [storeId(store.id), store.id]));

    const columns: ReadonlyArray<Column<MemoryStore>> = [
        { id: "name", header: "이름", className: "max-w-md truncate", cell: (store) => <Link href={paths.memoryStore(store.id)} className="font-medium hover:underline">{store.name} 메모리</Link> },
        { id: "deployment", header: "배포", cell: (store) => <Link href={paths.deployment(store.id)} className="hover:underline">{store.name}</Link> },
        { id: "files", header: "파일", cell: (store) => `${store.files.length}개` },
        { id: "updated", header: "업데이트", className: "text-muted-foreground", cell: (store) => since(store.updatedAt, now) },
    ];

    return (
        <ScreenFrame title="메모리 저장소">
            {stores?.length === 0
                ? null
                : (
                    <ListToolbar search={search} onSearch={setSearch}>
                        <PeriodPill value={period} onChange={setPeriod} />
                    </ListToolbar>
                )}
            <ResourceTable
                label="메모리 저장소"
                rows={shown}
                getId={(store) => store.id}
                rowName={(store) => store.name}
                displayId={(store) => storeId(store.id)}
                columns={columns}
                rowHref={(store) => paths.memoryStore(store.id)}
                quickview={quickview}
                onChanged={load}
                empty={
                    stores?.length === 0
                        ? <EmptyState title="아직 메모리 저장소가 없어요" description="배포를 만들면 배포마다 메모리 저장소가 생겨요." action={<Link href={paths.deployments()} className="underline underline-offset-4">배포 보기</Link>} />
                        : <EmptyState title="맞는 저장소가 없어요" description="검색어나 조건을 바꿔 보세요." />
                }
            />
        </ScreenFrame>
    );
}
