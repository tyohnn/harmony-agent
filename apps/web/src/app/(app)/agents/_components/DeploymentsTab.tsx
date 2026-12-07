"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Plus } from "@os-playground/ui/icons";

import { agentSessions, type AgentDetail, type AgentSession } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { DeploymentCard } from "./DeploymentCard";
import { since } from "./labels";

/**
 * 상세 › 고용한 에이전트 · 세션 탭.
 *
 * ⚠ **고용한 에이전트는 코드 안의 인스턴스(`AgentInstance`)다.** Console 의 배포처럼 에이전트와 고정 버전 · 초기 메시지 · 예산 · 트리거를 갖고, 우리 것인
 *    홈 폴더와 메모리 저장소를 더 갖는다(2026-11-19 에 「배포된 에이전트」에서 이름을 바꿨다).
 * ⚠ 고용한 에이전트는 한 줄(`DeploymentCard`)로 서고 누르면 고용한 에이전트 상세로 간다. 컴퓨터 · 메모리 · 도구 권한은 상세에 있다.
 */
export function DeploymentsTab({ detail }: { readonly detail: AgentDetail; /** 상세 화면이 넘기지만 이 탭은 읽기만 해서 쓰지 않는다 */ readonly onChange?: () => void })
{
    return (
        <div className="flex flex-col gap-4 py-6">
            <div className="flex items-center gap-3">
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">고용한 에이전트마다 자기 홈 폴더와 메모리를 가져요. 같은 에이전트를 둘 고용하면 기억이 따로 쌓여요.</p>
                <Button className="ml-auto" nativeButton={false} render={<Link href={paths.deploy(detail.agent.id)} />}><Plus data-icon="inline-start" aria-hidden />고용하기</Button>
            </div>
            {detail.instances.length === 0
                ? <EmptyState title="아직 고용한 에이전트가 없어요" description="고용하면 이 에이전트를 정해 둔 버전 · 초기 메시지 · 예산으로 실행할 수 있어요." />
                : (
                    <ul aria-label="고용한 에이전트" className="flex flex-col gap-3">
                        {detail.instances.map((deployment) => (
                            <li key={deployment.id}>
                                <DeploymentCard deployment={deployment} />
                            </li>
                        ))}
                    </ul>
                )}
        </div>
    );
}
