"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Plus } from "@os-playground/ui/icons";

import { agentSessions, type AgentDetail, type AgentSession } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNow } from "@/components/panels/useNow";
import { ErrorText } from "@/components/screen/ErrorText";

import { DeploymentCard } from "./DeploymentCard";
import { since } from "./labels";

/**
 * 상세 › 배포 · 세션 탭.
 *
 * ⚠ **배포는 코드 안의 인스턴스(고용)다.** Console 의 배포처럼 에이전트와 고정 버전 · 초기 메시지 · 예산 · 트리거를 갖고, 우리 것인
 *    홈 폴더와 메모리 저장소를 더 갖는다(사람의 요청으로 화면의 말은 「배포」).
 * ⚠ 배포 하나의 카드는 `DeploymentCard` 에 있다.
 */
export function DeploymentsTab({ detail, onChange }: { readonly detail: AgentDetail; readonly onChange: () => void })
{
    const [error, setError] = useState<string | null>(null);

    return (
        <div className="flex flex-col gap-4 py-6">
            <div className="flex items-center gap-3">
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">배포마다 자기 홈 폴더와 메모리를 가져요. 같은 에이전트를 둘 배포하면 기억이 따로 쌓여요.</p>
                <Button className="ml-auto" nativeButton={false} render={<Link href={paths.deploy(detail.agent.id)} />}><Plus data-icon="inline-start" aria-hidden />배포 만들기</Button>
            </div>
            {error === null ? null : <ErrorText>{error}</ErrorText>}
            {detail.instances.length === 0
                ? <EmptyState title="아직 배포가 없어요" description="배포를 만들면 이 에이전트를 정해 둔 버전 · 초기 메시지 · 예산으로 실행할 수 있어요." />
                : (
                    <ul aria-label="배포" className="flex flex-col gap-3">
                        {detail.instances.map((deployment) => (
                            <li key={deployment.id}>
                                <DeploymentCard deployment={deployment} onChange={onChange} onError={setError} />
                            </li>
                        ))}
                    </ul>
                )}
        </div>
    );
}

export function SessionsTab({ agentId }: { readonly agentId: string })
{
    const [sessions, setSessions] = useState<ReadonlyArray<AgentSession> | null>(null);
    const now = useNow(60_000, false) ?? 0;

    useEffect(() =>
    {
        void agentSessions(agentId).then(setSessions);
    }, [agentId]);

    if (sessions === null)
    {
        return null;
    }

    return sessions.length === 0
        ? <EmptyState className="py-12" title="아직 세션이 없어요" description="배포에서 「지금 실행」이나 「새 세션」으로 열면 여기에 쌓여요." />
        : (
            <ul aria-label="세션" className="flex flex-col py-4">
                {sessions.map((session) => (
                    <li key={session.id}>
                        <Link href={paths.session(session.id)} className="flex items-center gap-3 rounded-md px-3 py-2 hover:bg-muted/50">
                            <span className="min-w-0 flex-1 truncate">{session.title}</span>
                            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{session.instanceName}{session.agentVersion === undefined ? "" : ` · v${session.agentVersion}`}</span>
                            <span className="w-24 text-right text-[length:var(--ui-text-sm)] text-muted-foreground">{since(session.updatedAt, now)}</span>
                        </Link>
                    </li>
                ))}
            </ul>
        );
}
