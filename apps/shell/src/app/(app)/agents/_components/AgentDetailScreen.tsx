"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Avatar, AvatarFallback } from "@os-playground/ui/components/avatar";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Bot, MoreHorizontal, Send } from "@os-playground/ui/icons";

import { agentDetail, createAgent, saveAgent, type AgentDetail } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { ConfigTab } from "./ConfigTab";
import { DeploymentsTab, SessionsTab } from "./DeploymentsTab";
import { since } from "./labels";

/**
 * 에이전트 상세. Console 을 따른다: 이동 줄(에이전트 / 이름), 머리(이름 · 설명 · 번호 · 마지막 업데이트 · 만든 사람),
 * 「세션 시작」과 「…」, 그리고 탭(구성 · 세션 · 배포 · 관찰 가능성).
 *
 * ⚠ 「세션 시작」은 배포를 골라 그 배포의 새 세션을 연다. 배포가 없으면 배포 탭으로 보낸다(세션은 배포의 홈과 메모리에서 돈다).
 * ⚠ 관찰 가능성은 사건과 비용을 모아 보일 자리다. 지금은 빈 화면이다.
 */
export function AgentDetailScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const [detail, setDetail] = useState<AgentDetail | undefined | null>(null);
    const [tab, setTab] = useState("config");
    const [notice, setNotice] = useState<string | null>(null);
    const [now, setNow] = useState(0);

    const load = useCallback(() => void agentDetail(id).then(setDetail), [id]);

    useEffect(() =>
    {
        setNow(Date.now());
        load();
    }, [load]);

    if (detail === null)
    {
        return null;
    }

    if (detail === undefined)
    {
        return <EmptyState className="h-full" title="에이전트가 없어요" description="지워졌거나 다른 테넌트의 에이전트예요." action={<Button render={<Link href={paths.agents()} />}>에이전트 목록</Button>} />;
    }

    const { agent } = detail;

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <nav aria-label="이동 경로" className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <Link href={paths.agents()} className="text-muted-foreground hover:text-foreground">에이전트</Link>
                    <span className="text-muted-foreground">/</span>
                    <span>{agent.config.name}</span>
                </nav>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col px-6 pt-4">
                    <div className="flex items-start gap-3">
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <h1 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold"><Bot className="size-6 text-muted-foreground" aria-hidden />{agent.config.name}</h1>
                            {agent.config.description === undefined ? null : <p className="text-muted-foreground">{agent.config.description}</p>}
                            <p className="flex flex-wrap items-center gap-3 text-[length:var(--ui-text-sm)] text-muted-foreground">
                                <span className="font-mono">{`agent_${agent.id.replace(/-/g, "").slice(0, 24)}`}</span>
                                <span>마지막 업데이트: {since(agent.updatedAt, now)}</span>
                                <span className="flex items-center gap-1.5"><Avatar size="sm"><AvatarFallback>나</AvatarFallback></Avatar>나</span>
                            </p>
                        </div>
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="outline" />}><Send data-icon="inline-start" aria-hidden />세션 시작</DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-56">
                                {detail.instances.map((deployment) => <DropdownMenuItem key={deployment.id} onClick={() => router.push(paths.sessionsAs(deployment.id))}>{deployment.name}</DropdownMenuItem>)}
                                {detail.instances.length === 0 ? null : <DropdownMenuSeparator />}
                                <DropdownMenuItem onClick={() => router.push(paths.deploy(agent.id))}>배포 만들기…</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(JSON.stringify(agent.config, null, 2)).catch(() => undefined)}>원본 복사</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => void createAgent({ ...agent.config, name: `${agent.config.name} 사본` }).then((created) => created !== undefined && router.push(paths.agent(created.id)))}>복제</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>

                    <Tabs value={tab} onValueChange={(next) => setTab(String(next))} className="pt-6">
                        <TabsList variant="line">
                            <TabsTrigger value="config">구성</TabsTrigger>
                            <TabsTrigger value="sessions">세션</TabsTrigger>
                            <TabsTrigger value="deployments">배포</TabsTrigger>
                            <TabsTrigger value="observability">관찰 가능성</TabsTrigger>
                        </TabsList>
                        <TabsContent value="config">
                            <ConfigTab
                                key={agent.version}
                                detail={detail}
                                notice={notice}
                                onSave={async (config) =>
                                {
                                    const result = await saveAgent(id, config, agent.version);

                                    setNotice(result.kind === "saved"
                                        ? (result.version === agent.version ? "바뀐 것이 없어 버전을 그대로 두었어요." : `새 버전으로 저장했어요 · v${result.version}`)
                                        : result.kind === "conflict" ? "그사이 다른 곳에서 고쳤어요. 새로 읽었으니 다시 고쳐 주세요." : "저장하지 못했어요.");
                                    load();
                                }}
                            />
                        </TabsContent>
                        <TabsContent value="sessions"><SessionsTab agentId={id} /></TabsContent>
                        <TabsContent value="deployments"><DeploymentsTab detail={detail} onChange={load} /></TabsContent>
                        <TabsContent value="observability">
                            <EmptyState className="py-12" title="아직 모은 것이 없어요" description="이 에이전트의 세션에서 오간 사건 · 도구 호출 · 비용을 모아 보여 줄 자리예요." />
                        </TabsContent>
                    </Tabs>
                </div>
            </div>
        </div>
    );
}
