"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { StatCard, StatGrid } from "@os-playground/blocks/stat-card";
import { InfoCard } from "@os-playground/ui/blocks/info-card";
import { TrendAreaChart } from "@os-playground/ui/blocks/trend-area-chart";
import { Button } from "@os-playground/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@os-playground/ui/components/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { TriangleAlert, Bot, ChevronDown, Clock, Cpu, MessageSquare, Plus, Rocket, Sparkles } from "@os-playground/ui/icons";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { listAgents, listInstances, type AgentRow, type InstanceChoice } from "@/lib/agentsApi";
import { chartData, dailySeries, errorRate, listSessionStats, rateText, type SessionStatRow } from "@/lib/agentStats";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "./labels";
import { DeploymentSessionList, readDeploymentSessions, type DeploymentSession } from "./DeploymentSessions";

/**
 * 에이전트 › 개요. Console 의 개요를 따른다: 에이전트 · 활성 배포 · 세션 · 승인 대기 · 오류율(30일)의 수치 카드, 「하루 세션 수」 그림,
 * 에이전트 표(없으면 「첫 에이전트를 만들어 보세요」), 「리소스」 카드 줄과 최근 세션. 머리의 「만들기 ▾」는 만들 수 있는 것을 고른다.
 *
 * ⚠ 승인 대기는 사람이 할 일이 있는 세션의 수다.
 * ⚠ 수치는 최근 30일 안에 활동한 세션의 사건에서 접은 것이다(`sessionStats`). 오류율은 오류로 끝난 세션의 비율이다.
 * ⚠ 그림은 에이전트별로 하루에 연 세션 수다. 많이 쓴 네 에이전트를 따로 그리고 나머지는 「기타」로 합친다.
 */
const RECENT = 5;

const DAYS = 30;

const CREATE = [
    { label: "에이전트", href: paths.newAgent() },
    { label: "배포", href: paths.deployments() },
    { label: "환경", href: paths.newEnvironment() },
    { label: "메모리 저장소", href: paths.memoryStores() },
    { label: "자격 증명 금고", href: paths.vaults() },
] as const;

function CreateMenu()
{
    const router = useRouter();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button />}><Plus data-icon="inline-start" aria-hidden />만들기<ChevronDown data-icon="inline-end" aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
                {CREATE.map((item) => <DropdownMenuItem key={item.label} onClick={() => router.push(item.href)}>{item.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

interface AgentLine
{
    readonly agent: AgentRow;
    readonly sessions: number;
    readonly rate: number | undefined;
    readonly last: string | undefined;
}

/** 에이전트마다의 세션 수 · 오류율 · 마지막 활동. 배포가 가리키는 에이전트로 세션을 묶는다 */
const linesOf = (agents: ReadonlyArray<AgentRow>, deployments: ReadonlyArray<InstanceChoice>, stats: ReadonlyArray<SessionStatRow>): ReadonlyArray<AgentLine> =>
{
    const agentOf = new Map(deployments.map((deployment) => [deployment.id, deployment.agentId]));

    return agents.map((agent) =>
    {
        const own = stats.filter((stat) => (stat.agentId ?? agentOf.get(stat.instanceId ?? "")) === agent.id);

        return { agent, sessions: own.length, rate: errorRate(own), last: own.map((stat) => stat.updatedAt).sort().at(-1) };
    });
};

function ResourceCard({ href, icon, title, description }: { readonly href: string; readonly icon: React.ReactNode; readonly title: string; readonly description: string })
{
    return (
        <Link href={href} className="block">
            <Card size="sm">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><span aria-hidden className="text-muted-foreground">{icon}</span>{title}</CardTitle>
                    <CardDescription>{description}</CardDescription>
                </CardHeader>
            </Card>
        </Link>
    );
}

export function AgentsOverview()
{
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const [deployments, setDeployments] = useState<ReadonlyArray<InstanceChoice> | null>(null);
    const [stats, setStats] = useState<ReadonlyArray<SessionStatRow> | null>(null);
    const [sessions, setSessions] = useState<ReadonlyArray<DeploymentSession> | null>(null);
    const now = useNowOnce();

    useEffect(() =>
    {
        void Promise.all([listAgents(), listInstances(), listSessionStats(DAYS)]).then(async ([nextAgents, nextDeployments, nextStats]) =>
        {
            setAgents(nextAgents);
            setDeployments(nextDeployments);
            setStats(nextStats);
            setSessions(await readDeploymentSessions(nextDeployments, nextStats));
        });
    }, []);

    const active = (deployments ?? []).filter((deployment) => deployment.status === "active").length;
    const waiting = (sessions ?? []).filter((session) => session.status === "waiting").length;
    const lines = useMemo(() => (agents === null || deployments === null || stats === null ? null : linesOf(agents, deployments, stats)), [agents, deployments, stats]);
    const chart = useMemo(() =>
    {
        if (agents === null || deployments === null || stats === null || now === 0)
        {
            return undefined;
        }

        const agentOf = new Map(deployments.map((deployment) => [deployment.id, deployment.agentId]));
        const nameOf = new Map(agents.map((agent) => [agent.id, agent.config.name]));

        return chartData(dailySeries(stats, (stat) => stat.agentId ?? agentOf.get(stat.instanceId ?? "") ?? "", now, DAYS), (key) => nameOf.get(key) ?? "지운 에이전트");
    }, [agents, deployments, stats, now]);

    return (
        <ScreenFrame title="개요" actions={<CreateMenu />}>
            <StatGrid columns={4}>
                <Link href={paths.agents()}><StatCard icon={<Bot aria-hidden />} label="에이전트" value={`${agents?.length ?? 0}개`} loading={agents === null} /></Link>
                <Link href={paths.deployments()}><StatCard icon={<Rocket aria-hidden />} label="활성 배포" value={`${active}개`} loading={deployments === null} /></Link>
                <Link href={paths.agentSessions()}><StatCard icon={<MessageSquare aria-hidden />} label="세션" value={`${sessions?.length ?? 0}개`} loading={sessions === null} /></Link>
                <Link href={paths.agentSessions()}><StatCard icon={<Clock aria-hidden />} label={statusWord("waiting")} value={`${waiting}개`} loading={sessions === null} /></Link>
            </StatGrid>
            <StatGrid columns={2}>
                <StatCard icon={<TriangleAlert aria-hidden />} label="오류율 (30일)" value={rateText(stats === null ? undefined : errorRate(stats))} description={stats?.length === 0 ? "최근 30일에 돈 세션이 없어요" : `세션 ${stats?.length ?? 0}개 가운데`} loading={stats === null} />
            </StatGrid>

            {agents?.length === 0
                ? (
                    <Card>
                        <CardHeader>
                            <CardTitle>첫 에이전트를 만들어 보세요</CardTitle>
                            <CardDescription>설명을 적거나 템플릿을 골라 시작할 수 있어요.</CardDescription>
                        </CardHeader>
                        <CardContent><Button nativeButton={false} render={<Link href={paths.newAgent()} />}>시작하기</Button></CardContent>
                    </Card>
                )
                : (
                    <>
                        <InfoCard title="하루 세션 수" description="최근 30일, 에이전트별" loading={chart === undefined}>
                            {chart === undefined ? null : <TrendAreaChart data={chart.rows} xKey="day" series={chart.series} />}
                        </InfoCard>
                        <section aria-label="에이전트" className="flex flex-col gap-3">
                            <h2 className="font-medium">에이전트</h2>
                            <Table aria-label="에이전트 요약">
                                <TableHeader>
                                    <TableRow><TableHead>이름</TableHead><TableHead>세션</TableHead><TableHead>오류율</TableHead><TableHead>마지막 활동</TableHead></TableRow>
                                </TableHeader>
                                <TableBody>
                                    {(lines ?? []).map((line) => (
                                        <TableRow key={line.agent.id}>
                                            <TableCell><Link href={paths.agent(line.agent.id)} className="font-medium hover:underline">{line.agent.config.name}</Link></TableCell>
                                            <TableCell>{line.sessions}</TableCell>
                                            <TableCell>{rateText(line.rate)}</TableCell>
                                            <TableCell className="text-muted-foreground">{line.last === undefined ? "-" : since(line.last, now)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </section>
                    </>
                )}

            <section aria-label="리소스" className="flex flex-col gap-3">
                <h2 className="font-medium">리소스</h2>
                <div className="grid gap-[var(--surface-gap-lg)] sm:grid-cols-3">
                    <ResourceCard href={paths.skills()} icon={<Sparkles className="size-4" />} title="스킬" description="에이전트가 쓸 수 있는 조직의 스킬이에요" />
                    <ResourceCard href={paths.deployments()} icon={<Rocket className="size-4" />} title="배포" description="에이전트를 일정과 웹훅으로 실행해요" />
                    <ResourceCard href={paths.environments()} icon={<Cpu className="size-4" />} title="환경" description="에이전트가 도는 컴퓨터의 설정이에요" />
                </div>
            </section>

            <section aria-label="최근 세션" className="flex flex-col gap-3">
                <h2 className="font-medium">최근 세션</h2>
                <DeploymentSessionList sessions={sessions?.slice(0, RECENT) ?? null} when={(iso) => since(iso, now)} />
            </section>
        </ScreenFrame>
    );
}
