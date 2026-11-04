"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { blankConfig, type AgentConfig } from "@os-playground/agents";
import { modelOf } from "@os-playground/session";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Input } from "@os-playground/ui/components/input";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { ChevronDown, ChevronRight, Users } from "@os-playground/ui/icons";

import { agentDetail, createAgent, hireInstance, instanceMemory, listAgents, saveAgent, type AgentDetail, type AgentRow, type MemoryView } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { AgentEditor } from "./AgentEditor";

/**
 * 사용자 지정 › 에이전트. 정의를 만들고 고치고(버전이 쌓인다), 고용해 인스턴스를 세운다(5단계).
 *
 * ⚠ 줄을 펼치면 그 정의의 편집기 · 버전 내력 · 인스턴스가 선다. 인스턴스마다 「새 세션」으로 그 인스턴스의 세션을 열고,
 *    「메모리」로 그 인스턴스의 메모리 저장소와 판을 본다.
 * ⚠ 비어 있는 도구 이름과 훅 명령은 저장할 때 뺀다.
 */
const clean = (config: AgentConfig): AgentConfig => ({
    ...config,
    name: config.name.trim(),
    tools: config.tools.filter((tool) => tool.name.trim() !== "").map((tool) => ({ ...tool, name: tool.name.trim() })),
    hooks: config.hooks.filter((hook) => hook.command.trim() !== ""),
    ...(config.system === undefined || config.system.trim() === "" ? {} : { system: config.system }),
});

const when = (iso: string): string => new Date(iso).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

function Memory({ instanceId }: { readonly instanceId: string })
{
    const [view, setView] = useState<MemoryView | undefined | null>(null);

    useEffect(() =>
    {
        void instanceMemory(instanceId).then(setView);
    }, [instanceId]);

    if (view === null)
    {
        return <p className="text-muted-foreground">메모리를 읽는 중이에요.</p>;
    }

    if (view === undefined)
    {
        return <p className="text-destructive">메모리를 읽지 못했어요.</p>;
    }

    return (
        <div data-slot="memory" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3">
            <p className="text-muted-foreground">저장소 「{view.store.name}」 · 홈의 <code className="font-mono">.memory/{view.store.name}/</code></p>
            {view.memories.length === 0
                ? <p className="text-muted-foreground">아직 적은 기억이 없어요. 세션에서 그 폴더에 적은 파일이 여기에 쌓여요.</p>
                : view.memories.map((memory) => (
                    <div key={memory.path} className="flex flex-col gap-1">
                        <span className="font-mono">{memory.path}</span>
                        <pre className="whitespace-pre-wrap rounded bg-background px-2 py-1 font-mono text-[length:var(--ui-text-xs)]">{memory.content}</pre>
                    </div>
                ))}
            {view.versions.length === 0 ? null : <p className="text-muted-foreground">판 {view.versions.length}개 · 마지막 {view.versions.at(-1)?.operation} {view.versions.at(-1)?.path}</p>}
        </div>
    );
}

function Detail({ agentId, onChanged }: { readonly agentId: string; readonly onChanged: () => void })
{
    const [detail, setDetail] = useState<AgentDetail | undefined | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [name, setName] = useState("");
    const [memoryOf, setMemoryOf] = useState<string | null>(null);

    const load = useCallback(() => void agentDetail(agentId).then(setDetail), [agentId]);

    useEffect(load, [load]);

    if (detail === null)
    {
        return <p className="text-muted-foreground">정의를 읽는 중이에요.</p>;
    }

    if (detail === undefined)
    {
        return <p className="text-destructive">정의를 읽지 못했어요.</p>;
    }

    return (
        <div className="flex flex-col gap-6 pt-4">
            <AgentEditor
                key={detail.agent.version}
                initial={detail.agent.config}
                onSave={async (config) =>
                {
                    const result = await saveAgent(agentId, clean(config), detail.agent.version);

                    setNotice(result.kind === "saved"
                        ? (result.version === detail.agent.version ? "바뀐 것이 없어 버전을 그대로 두었어요." : `새 버전으로 저장했어요 · v${result.version}`)
                        : result.kind === "conflict" ? "그사이 다른 곳에서 고쳤어요. 새로 읽었으니 다시 고쳐 주세요." : "저장하지 못했어요.");
                    load();
                    onChanged();
                }}
            />
            {notice === null ? null : <p role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">{notice}</p>}

            <section aria-label="버전" className="flex flex-col gap-1.5 text-[length:var(--ui-text-sm)]">
                <h3 className="font-medium">버전</h3>
                <ol className="flex flex-col gap-1">
                    {[...detail.versions].reverse().map((version) => (
                        <li key={version.version} className="flex items-center gap-2 text-muted-foreground">
                            <Badge variant={version.version === detail.agent.version ? "default" : "outline"}>v{version.version}</Badge>
                            <span>{when(version.createdAt)}</span>
                            <span>· {modelOf(version.config.model.id).label}</span>
                            {version.config.system === undefined ? null : <span className="truncate">· {version.config.system.split("\n")[0]}</span>}
                        </li>
                    ))}
                </ol>
            </section>

            <section aria-label="인스턴스" className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]">
                <h3 className="font-medium">인스턴스</h3>
                {detail.instances.length === 0 ? <p className="text-muted-foreground">아직 고용하지 않았어요. 이름을 적어 고용하면 자기 홈 폴더와 메모리를 가진 인스턴스가 서요.</p> : null}
                <ul className="flex flex-col gap-2">
                    {detail.instances.map((instance) => (
                        <li key={instance.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <Users className="size-4 text-muted-foreground" aria-hidden />
                                <span className="font-medium">{instance.name}</span>
                                <span className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{instance.home}</span>
                                <div className="ml-auto flex gap-1">
                                    <Button variant="ghost" size="sm" onClick={() => setMemoryOf((current) => (current === instance.id ? null : instance.id))}>메모리</Button>
                                    <Button size="sm" render={<Link href={paths.sessionsAs(instance.id)} />}>새 세션</Button>
                                </div>
                            </div>
                            {memoryOf === instance.id ? <Memory instanceId={instance.id} /> : null}
                        </li>
                    ))}
                </ul>
                <form
                    className="flex gap-2"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        void hireInstance(agentId, name).then((hired) =>
                        {
                            setNotice(hired === undefined ? "고용하지 못했어요." : `「${name.trim()}」를 고용했어요.`);
                            setName("");
                            load();
                            onChanged();
                        });
                    }}
                >
                    <Input aria-label="인스턴스 이름" placeholder="인스턴스 이름" value={name} onChange={(event) => setName(event.target.value)} />
                    <Button type="submit" variant="outline" disabled={name.trim() === ""}>고용</Button>
                </form>
            </section>
        </div>
    );
}

export function AgentsScreen()
{
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow>>([]);
    const [open, setOpen] = useState<string | null>(null);
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(() => void listAgents().then(setAgents), []);

    useEffect(load, [load]);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">사용자 지정</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
                    <div className="flex flex-col gap-1">
                        <h1 className="text-[length:var(--ui-text-lg)] font-semibold">에이전트</h1>
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">정의를 만들고 고용하면 인스턴스가 서요. 정의는 고칠 때마다 버전이 쌓이고, 인스턴스는 자기 홈 폴더와 메모리를 가져요.</p>
                    </div>
                    <form
                        className="flex gap-2"
                        onSubmit={(event) =>
                        {
                            event.preventDefault();
                            setError(null);
                            void createAgent(blankConfig(name.trim())).then((created) =>
                            {
                                if (created === undefined)
                                {
                                    setError("에이전트를 만들지 못했어요.");

                                    return;
                                }

                                setName("");
                                setOpen(created.id);
                                load();
                            });
                        }}
                    >
                        <Input aria-label="새 에이전트 이름" placeholder="새 에이전트 이름" value={name} onChange={(event) => setName(event.target.value)} />
                        <Button type="submit" disabled={name.trim() === ""}>만들기</Button>
                    </form>
                    {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                    {agents.length === 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 에이전트가 없어요. 이름을 적어 첫 정의를 만들어 보세요.</p> : null}
                    <ul className="flex flex-col gap-3">
                        {agents.map((agent) => (
                            <li key={agent.id}>
                                <Card className="gap-0 px-4 py-3">
                                    <button type="button" aria-expanded={open === agent.id} className="flex w-full items-center gap-2 text-left" onClick={() => setOpen((current) => (current === agent.id ? null : agent.id))}>
                                        {open === agent.id ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                                        <span className="font-medium">{agent.config.name}</span>
                                        <Badge variant="outline">v{agent.version}</Badge>
                                        <span className="ml-auto text-[length:var(--ui-text-sm)] text-muted-foreground">{modelOf(agent.config.model.id).label} · 인스턴스 {agent.instances}</span>
                                    </button>
                                    {open === agent.id ? <Detail agentId={agent.id} onChanged={load} /> : null}
                                </Card>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </div>
    );
}
