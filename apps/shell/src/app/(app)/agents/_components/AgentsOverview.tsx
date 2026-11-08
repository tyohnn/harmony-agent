"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { StatCard, StatGrid } from "@os-playground/blocks/stat-card";
import { Button } from "@os-playground/ui/components/button";
import { Bot, Clock, MessageSquare, Plus, Rocket } from "@os-playground/ui/icons";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { listAgents, listInstances, type AgentRow, type InstanceChoice } from "@/lib/agentsApi";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "./labels";
import { DeploymentSessionList, readDeploymentSessions, type DeploymentSession } from "./DeploymentSessions";

/**
 * 에이전트 › 개요. Console 의 개요를 따른다: 에이전트 · 활성 배포 · 배포로 연 세션 · 승인을 기다리는 세션의 수와 최근 세션.
 *
 * ⚠ 승인 대기는 사람이 할 일이 있는 세션의 수다.
 */
const RECENT = 5;

export function AgentsOverview()
{
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const [deployments, setDeployments] = useState<ReadonlyArray<InstanceChoice> | null>(null);
    const [sessions, setSessions] = useState<ReadonlyArray<DeploymentSession> | null>(null);
    const now = useNowOnce();

    useEffect(() =>
    {
        void Promise.all([listAgents(), listInstances()]).then(async ([nextAgents, nextDeployments]) =>
        {
            setAgents(nextAgents);
            setDeployments(nextDeployments);
            setSessions(await readDeploymentSessions(nextDeployments));
        });
    }, []);

    const active = (deployments ?? []).filter((deployment) => deployment.status === "active").length;
    const waiting = (sessions ?? []).filter((session) => session.status === "waiting").length;

    return (
        <ScreenFrame title="개요" actions={<Button nativeButton={false} render={<Link href={paths.newAgent()} />}><Plus data-icon="inline-start" aria-hidden />만들기</Button>}>
            <StatGrid columns={4}>
                <Link href={paths.agents()}><StatCard icon={<Bot aria-hidden />} label="에이전트" value={`${agents?.length ?? 0}개`} loading={agents === null} /></Link>
                <Link href={paths.deployments()}><StatCard icon={<Rocket aria-hidden />} label="활성 배포" value={`${active}개`} loading={deployments === null} /></Link>
                <Link href={paths.agentSessions()}><StatCard icon={<MessageSquare aria-hidden />} label="세션" value={`${sessions?.length ?? 0}개`} loading={sessions === null} /></Link>
                <Link href={paths.agentSessions()}><StatCard icon={<Clock aria-hidden />} label={statusWord("waiting")} value={`${waiting}개`} loading={sessions === null} /></Link>
            </StatGrid>
            <section aria-label="최근 세션" className="flex flex-col gap-3">
                <h2 className="font-medium">최근 세션</h2>
                <DeploymentSessionList sessions={sessions?.slice(0, RECENT) ?? null} when={(iso) => since(iso, now)} />
            </section>
        </ScreenFrame>
    );
}
