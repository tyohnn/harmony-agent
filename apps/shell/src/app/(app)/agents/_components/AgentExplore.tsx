"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ItemList } from "@os-playground/blocks/item-list";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@os-playground/ui/components/input-group";
import { Plus, Search, X } from "@os-playground/ui/icons";

import { AgentAvatar } from "@/components/agents/AgentAvatar";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { EXPLORE_TABS, exploreItems, exploreSections, featuredItems, matchesExplore, type ExploreItem, type ExploreTab } from "@/lib/agentExplore";
import { createAgentAction } from "@/app/(app)/_lib/agentActions";
import type { AgentRow, SharedAgentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { TEMPLATES } from "@/lib/agentTemplates";

/**
 * 에이전트 탐색(2026-11-11). Grok 의 봇 마켓플레이스를 따른다: 머리 · 갈래 칩 · 검색 · 「추천」 카드 넷 · 갈래마다의 줄 묶음(「모두 보기」).
 * 에이전트는 API 로 호출하는 서비스가 아니라 개요 · 세션 · 상태를 모아 보지 않는다. 선택하고 고용하는 곳이다.
 *
 * ⚠ 내 에이전트 줄은 「고용하기」로 에이전트 고용하기에 가고, 이름을 누르면 그 에이전트 정의의 상세로 간다. 「우리 조직」 줄(2026-11-23)은 이름 · 「고용하기」 모두
 *    공유된 에이전트의 고용하기(`/agents/shared/[id]`)로 간다. 템플릿 줄은 「추가」로 내 에이전트를 만든 뒤 에이전트 고용하기에 간다.
 * ⚠ 고용한 에이전트는 여기서 모아 보지 않는다. 사이드바의 다이렉트 메시지와 채널에서 만난다.
 * ⚠ 내 에이전트를 읽는 동안에도 칩 · 검색 · 템플릿은 그대로 서고, 「내 에이전트」 묶음만 막대로 선다.
 */
const TEMPLATE_ITEMS = exploreItems([], TEMPLATES);

/** 줄의 부제. 남이 공유한 줄은 갈래 이름과 겹쳐 비운다 */
const subtitle = (item: ExploreItem): string | undefined =>
{
    switch (item.kind)
    {
        case "agent":
            return `고용한 에이전트 ${item.deployments}개`;
        case "listing":
            return item.mine ? "내가 공유함" : undefined;
        case "template":
            return "템플릿";
    }
};

/** 줄을 누르면 갈 곳. 템플릿은 가는 곳 없이 추가한다 */
const hrefOf = (item: ExploreItem): string | undefined =>
    (item.kind === "agent" ? paths.agent(item.id) : item.kind === "listing" ? paths.sharedAgent(item.id) : undefined);

function ItemAction({ item, busy, onAdd }: { readonly item: ExploreItem; readonly busy: boolean; readonly onAdd: (item: ExploreItem) => void })
{
    if (item.kind !== "template")
    {
        const href = item.kind === "agent" ? paths.deploy(item.id) : paths.sharedAgent(item.id);

        return <Button variant="secondary" size="sm" className="rounded-full" nativeButton={false} render={<Link href={href} aria-label={`${item.name} 고용하기`} />}>고용하기</Button>;
    }

    return <Button variant="secondary" size="sm" className="rounded-full" disabled={busy} aria-label={`${item.name} 추가`} onClick={() => onAdd(item)}>추가</Button>;
}

function FeaturedCard({ item, busy, onAdd }: { readonly item: ExploreItem; readonly busy: boolean; readonly onAdd: (item: ExploreItem) => void })
{
    const href = hrefOf(item);
    const body = (
        <Card className="h-full items-center gap-3 px-4 py-6 text-center transition-colors hover:bg-muted/40">
            <AgentAvatar name={item.name} size={72} />
            <span className="flex flex-col gap-0.5">
                <span className="font-medium">{item.name}</span>
                {subtitle(item) === undefined ? null : <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{subtitle(item)}</span>}
            </span>
        </Card>
    );

    return (
        <li>
            {href !== undefined
                ? <Link href={href} className="block h-full">{body}</Link>
                : <button type="button" className="block h-full w-full" disabled={busy} aria-label={`${item.name} 추가`} onClick={() => onAdd(item)}>{body}</button>}
        </li>
    );
}

/** 줄 묶음 하나. 블록 `ItemList` 에 얼굴 · 고용한 에이전트 수 · 단추를 싣고, 줄을 누르면 내 에이전트는 상세로, 템플릿은 추가로 간다 */
function ItemRows({ items, loading = false, busy, onAdd, onOpen, empty }: {
    readonly items: ReadonlyArray<ExploreItem>;
    readonly loading?: boolean;
    readonly busy: boolean;
    readonly onAdd: (item: ExploreItem) => void;
    readonly onOpen: (item: ExploreItem) => void;
    readonly empty?: ReactNode;
})
{
    const byId = new Map(items.map((item) => [`${item.kind}-${item.id}`, item]));

    return (
        <ItemList
            appearance="plain"
            className="grid gap-x-6 md:grid-cols-2"
            loading={loading}
            loadingRows={2}
            empty={empty}
            items={items.map((item) => ({
                id: `${item.kind}-${item.id}`,
                title: item.name,
                ...(item.description === undefined ? {} : { description: item.description }),
                ...(item.kind === "template" || subtitle(item) === undefined ? {} : { meta: subtitle(item) }),
                media: <AgentAvatar name={item.name} />,
                actions: <ItemAction item={item} busy={busy} onAdd={onAdd} />,
            }))}
            onItemPress={(row) =>
            {
                const item = byId.get(row.id);

                if (item !== undefined)
                {
                    onOpen(item);
                }
            }}
        />
    );
}

/**
 * ⚠ 내 에이전트 목록은 서버가 읽어 넘긴다(`agents`, `_lib/loadAgents.ts`). 오기 전(`null`, 페이지의 `<Suspense>` 가 그리는 얼굴)에는 템플릿 묶음이
 *    먼저 서고 내 에이전트 묶음만 기다리는 줄로 선다.
 */
export function AgentExplore({ agents, shared }: { readonly agents: ReadonlyArray<AgentRow> | null; readonly shared: ReadonlyArray<SharedAgentRow> })
{
    const router = useRouter();
    const [tab, setTab] = useState<ExploreTab>("all");
    const [query, setQuery] = useState("");
    const [busy, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const items = agents === null
        ? TEMPLATE_ITEMS
        : exploreItems(agents.map((agent) => ({ id: agent.id, name: agent.config.name, ...(agent.config.description === undefined ? {} : { description: agent.config.description }), deployments: agent.instances, ...(agent.archived === undefined ? {} : { archived: agent.archived }) })), TEMPLATES, shared);
    const searching = query.trim() !== "";
    const found = items.filter((item) => matchesExplore(item, query));
    const sections = exploreSections(items, tab);

    const open = (item: ExploreItem): void =>
    {
        const href = hrefOf(item);

        if (href === undefined)
        {
            add(item);

            return;
        }

        router.push(href);
    };

    const add = (item: ExploreItem): void =>
    {
        const template = TEMPLATES.find((entry) => entry.key === item.id);

        if (item.kind !== "template" || template === undefined)
        {
            return;
        }

        setError(null);
        startTransition(async () =>
        {
            const created = await createAgentAction(template.config);

            if (!created.ok)
            {
                setError(created.error);

                return;
            }

            router.push(paths.deploy(created.value.id));
        });
    };

    return (
        <ScreenFrame title="에이전트" actions={<Button nativeButton={false} render={<Link href={paths.newAgent()} />}><Plus data-icon="inline-start" aria-hidden />만들기</Button>}>
            <div role="group" aria-label="분류" className="flex flex-wrap gap-2">
                {EXPLORE_TABS.map((entry) => (
                    <Button key={entry.id} type="button" size="sm" className="rounded-full" variant={entry.id === tab ? "default" : "secondary"} aria-pressed={entry.id === tab} onClick={() => setTab(entry.id)}>{entry.label}</Button>
                ))}
            </div>
            <div role="search">
                <InputGroup className="h-11 rounded-full">
                    <InputGroupAddon align="inline-start"><Search aria-hidden /></InputGroupAddon>
                    <InputGroupInput placeholder="이름이나 설명으로 찾기" aria-label="에이전트 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
                    {searching
                        ? <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" aria-label="검색어 삭제" onClick={() => setQuery("")}><X aria-hidden /></InputGroupButton></InputGroupAddon>
                        : null}
                </InputGroup>
            </div>
            {error === null ? null : <ErrorText>{error}</ErrorText>}

            {searching
                ? (
                    <section className="flex flex-col gap-2">
                        <h2 className="text-[length:var(--ui-text-lg)] font-medium">검색 결과</h2>
                        <ItemRows items={found} busy={busy} onAdd={add} onOpen={open} empty={<p className="py-6 text-muted-foreground">맞는 에이전트가 없어요.</p>} />
                    </section>
                )
                : (
                    <>
                        {tab === "all"
                            ? (
                                <section className="flex flex-col gap-3">
                                    <h2 className="text-[length:var(--ui-text-lg)] font-medium">추천</h2>
                                    <ul aria-label="추천" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                                        {featuredItems(items).map((item) => <FeaturedCard key={`${item.kind}-${item.id}`} item={item} busy={busy} onAdd={add} />)}
                                    </ul>
                                </section>
                            )
                            : null}
                        {sections.map((section) => (
                            <section key={section.category} className="flex flex-col gap-2">
                                <div className="flex items-center">
                                    <h2 className="text-[length:var(--ui-text-lg)] font-medium">{section.label}</h2>
                                    {section.more ? <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setTab(section.category)}>모두 보기</Button> : null}
                                </div>
                                <ItemRows
                                    items={section.items}
                                    loading={section.category === "mine" && agents === null}
                                    busy={busy}
                                    onAdd={add}
                                    onOpen={open}
                                    empty={section.category === "org"
                                        ? <p className="py-4 text-muted-foreground">아직 공유된 에이전트가 없어요. 에이전트를 열고 ⋯ 에서 공유해 보세요.</p>
                                        : (
                                            <p className="py-4 text-muted-foreground">
                                                아직 에이전트가 없어요.{" "}
                                                <Link href={paths.newAgent()} className="text-primary underline-offset-4 hover:underline">에이전트 만들기</Link>
                                            </p>
                                        )}
                                />
                            </section>
                        ))}
                    </>
                )}
        </ScreenFrame>
    );
}
