"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@os-playground/ui/components/input-group";
import { Plus, Search, X } from "@os-playground/ui/icons";

import { AgentAvatar } from "@/components/agents/AgentAvatar";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { EXPLORE_TABS, exploreItems, exploreSections, featuredItems, matchesExplore, type ExploreItem, type ExploreTab } from "@/lib/agentExplore";
import { createAgent, listAgents, type AgentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { TEMPLATES } from "@/lib/agentTemplates";

/**
 * 에이전트 탐색(2026-11-11). Grok 의 봇 마켓플레이스를 따른다: 머리 · 갈래 칩 · 검색 · 「추천」 카드 넷 · 갈래마다의 줄 묶음(「모두 보기」).
 * 에이전트는 API 로 부르는 서비스가 아니라 개요 · 세션 · 상태를 모아 보지 않는다. 고르고 배포하는 곳이다.
 *
 * ⚠ 조직의 에이전트 줄은 「배포」로 배포 만들기에 가고, 이름을 누르면 그 정의의 상세로 간다. 템플릿 줄은 「추가」로 조직의 에이전트를 만든 뒤 배포 만들기에 간다.
 * ⚠ 배포한 에이전트는 여기서 모아 보지 않는다. 사이드바의 다이렉트 메시지와 채널에서 만난다.
 * ⚠ 조직의 에이전트를 읽는 동안에도 칩 · 검색 · 템플릿은 그대로 서고, 「우리 조직」 묶음만 막대로 선다.
 */
const TEMPLATE_ITEMS = exploreItems([], TEMPLATES);

const subtitle = (item: ExploreItem): string => (item.kind === "agent" ? `우리 조직 · 배포 ${item.deployments}개` : "기본 템플릿");

function ItemAction({ item, busy, onAdd }: { readonly item: ExploreItem; readonly busy: boolean; readonly onAdd: (item: ExploreItem) => void })
{
    return item.kind === "agent"
        ? <Button variant="secondary" size="sm" className="rounded-full" nativeButton={false} render={<Link href={paths.deploy(item.id)} aria-label={`${item.name} 배포`} />}>배포</Button>
        : <Button variant="secondary" size="sm" className="rounded-full" disabled={busy} aria-label={`${item.name} 추가`} onClick={() => onAdd(item)}>추가</Button>;
}

function FeaturedCard({ item, busy, onAdd }: { readonly item: ExploreItem; readonly busy: boolean; readonly onAdd: (item: ExploreItem) => void })
{
    const body = (
        <Card className="h-full items-center gap-3 px-4 py-6 text-center transition-colors hover:bg-muted/40">
            <AgentAvatar name={item.name} size={72} />
            <span className="flex flex-col gap-0.5">
                <span className="font-medium">{item.name}</span>
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{subtitle(item)}</span>
            </span>
        </Card>
    );

    return (
        <li>
            {item.kind === "agent"
                ? <Link href={paths.agent(item.id)} className="block h-full">{body}</Link>
                : <button type="button" className="block h-full w-full" disabled={busy} aria-label={`${item.name} 추가`} onClick={() => onAdd(item)}>{body}</button>}
        </li>
    );
}

function ItemRow({ item, busy, onAdd }: { readonly item: ExploreItem; readonly busy: boolean; readonly onAdd: (item: ExploreItem) => void })
{
    return (
        <li className="flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/40">
            <AgentAvatar name={item.name} />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">
                    {item.kind === "agent" ? <Link href={paths.agent(item.id)} className="font-medium hover:underline">{item.name}</Link> : <span className="font-medium">{item.name}</span>}
                    <span className="text-muted-foreground"> · {subtitle(item)}</span>
                </span>
                {item.description === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{item.description}</span>}
            </span>
            <ItemAction item={item} busy={busy} onAdd={onAdd} />
        </li>
    );
}

function PendingRow()
{
    return (
        <li className="flex items-center gap-3 px-3 py-2.5">
            <span className="size-10 shrink-0 rounded-full bg-muted" aria-hidden />
            <span className="flex flex-1 flex-col gap-1"><PendingText length={8} /><PendingText length={20} /></span>
        </li>
    );
}

export function AgentExplore()
{
    const router = useRouter();
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const [tab, setTab] = useState<ExploreTab>("all");
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        void listAgents().then(setAgents);
    }, []);

    const items = agents === null
        ? TEMPLATE_ITEMS
        : exploreItems(agents.map((agent) => ({ id: agent.id, name: agent.config.name, ...(agent.config.description === undefined ? {} : { description: agent.config.description }), deployments: agent.instances, ...(agent.archived === undefined ? {} : { archived: agent.archived }) })), TEMPLATES);
    const searching = query.trim() !== "";
    const found = items.filter((item) => matchesExplore(item, query));
    const sections = exploreSections(items, tab);

    const add = (item: ExploreItem): void =>
    {
        const template = TEMPLATES.find((entry) => entry.key === item.id);

        if (item.kind !== "template" || template === undefined)
        {
            return;
        }

        setBusy(true);
        setError(null);
        void createAgent(template.config).then((created) =>
        {
            setBusy(false);

            if (created === undefined)
            {
                setError("에이전트를 추가하지 못했어요. 다시 해 주세요.");

                return;
            }

            router.push(paths.deploy(created.id));
        });
    };

    return (
        <ScreenFrame title="에이전트" actions={<Button nativeButton={false} render={<Link href={paths.newAgent()} />}><Plus data-icon="inline-start" aria-hidden />만들기</Button>}>
            <div role="group" aria-label="갈래" className="flex flex-wrap gap-2">
                {EXPLORE_TABS.map((entry) => (
                    <Button key={entry.id} type="button" size="sm" className="rounded-full" variant={entry.id === tab ? "default" : "secondary"} aria-pressed={entry.id === tab} onClick={() => setTab(entry.id)}>{entry.label}</Button>
                ))}
            </div>
            <div role="search">
                <InputGroup className="h-11 rounded-full">
                    <InputGroupAddon align="inline-start"><Search aria-hidden /></InputGroupAddon>
                    <InputGroupInput placeholder="이름이나 설명으로 찾기" aria-label="에이전트 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
                    {searching
                        ? <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" aria-label="검색어 지우기" onClick={() => setQuery("")}><X aria-hidden /></InputGroupButton></InputGroupAddon>
                        : null}
                </InputGroup>
            </div>
            {error === null ? null : <ErrorText>{error}</ErrorText>}

            {searching
                ? (
                    <section aria-label="검색 결과" className="flex flex-col gap-2">
                        <h2 className="text-[length:var(--ui-text-lg)] font-medium">검색 결과</h2>
                        {found.length === 0
                            ? <p className="py-6 text-muted-foreground">맞는 에이전트가 없어요. 다른 말로 찾아보세요.</p>
                            : <ul aria-label="검색 결과" className="grid gap-x-6 md:grid-cols-2">{found.map((item) => <ItemRow key={`${item.kind}-${item.id}`} item={item} busy={busy} onAdd={add} />)}</ul>}
                    </section>
                )
                : (
                    <>
                        {tab === "all"
                            ? (
                                <section aria-label="추천" className="flex flex-col gap-3">
                                    <h2 className="text-[length:var(--ui-text-lg)] font-medium">추천</h2>
                                    <ul aria-label="추천" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                                        {featuredItems(items).map((item) => <FeaturedCard key={`${item.kind}-${item.id}`} item={item} busy={busy} onAdd={add} />)}
                                    </ul>
                                </section>
                            )
                            : null}
                        {sections.map((section) => (
                            <section key={section.category} aria-label={section.label} className="flex flex-col gap-2">
                                <div className="flex items-center">
                                    <h2 className="text-[length:var(--ui-text-lg)] font-medium">{section.label}</h2>
                                    {section.more ? <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setTab(section.category)}>모두 보기</Button> : null}
                                </div>
                                {section.category === "org" && agents === null
                                    ? <ul aria-busy className="grid gap-x-6 md:grid-cols-2"><PendingRow /><PendingRow /></ul>
                                    : section.items.length === 0
                                        ? (
                                            <p className="py-4 text-muted-foreground">
                                                아직 조직에서 만든 에이전트가 없어요.{" "}
                                                <Link href={paths.newAgent()} className="text-primary underline-offset-4 hover:underline">에이전트 만들기</Link>
                                            </p>
                                        )
                                        : <ul aria-label={section.label} className="grid gap-x-6 md:grid-cols-2">{section.items.map((item) => <ItemRow key={`${item.kind}-${item.id}`} item={item} busy={busy} onAdd={add} />)}</ul>}
                            </section>
                        ))}
                    </>
                )}
        </ScreenFrame>
    );
}
