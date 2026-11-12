"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { validSchedule } from "@os-playground/agents";
import { Badge } from "@os-playground/ui/components/badge";
import { Clock } from "@os-playground/ui/icons";

import { ConfigSection } from "@/components/config/ConfigSection";
import type { AppEventChoice, MemoryView } from "@/lib/agentsApi";
import type { DeploymentDetail } from "@/lib/deploymentsApi";
import type { ComputerView, EnvironmentRow } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { AppEventsPanel } from "../../_components/AppEventsPanel";
import { DeploymentComputer } from "../../_components/DeploymentComputer";
import { nextRunsAt, wallTime } from "../../_components/labels";
import { scheduleSummary } from "../../_components/scheduleCron";
import { WebhookPanel } from "../../_components/WebhookPanel";

import { DeploymentMemory } from "./DeploymentMemory";

/**
 * 배포 상세 › 구성. 위쪽은 이 배포의 설정을 읽기 요약으로 보인다(에이전트와 고정한 버전 · 환경 · 초기 메시지 · 예산 · 트리거와 다음 5회).
 * 아래쪽은 우리 쪽 칸이다: 메모리 · 웹훅 · 앱 이벤트 · 컴퓨터 · 앱 · 스킬.
 *
 * ⚠ 설정 칸(이름 · 버전 · 초기 메시지 · 예산 · 일정)은 만든 뒤에 고치는 창구가 없다. 고치려면 새 배포를 만든다. 환경은 「컴퓨터」에서, 웹훅이 오면 할 일은
 *    「웹훅」에서 바꾼다.
 * ⚠ 보관한 배포도 같은 요약이 서고 칸은 꺼진다(각 칸이 `archived` 를 안다).
 */
function Value({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-1">
            <span className="font-medium">{label}</span>
            <div className="text-muted-foreground">{children}</div>
        </div>
    );
}

export function DeploymentConfigTab({ detail, computer, environments, appEvents, memory, onChange }: {
    readonly detail: DeploymentDetail;
    /** 컴퓨터 줄과 환경 목록. 서버가 읽어 넘긴다(`agents/_lib/loadAgents.ts`) */
    readonly computer: ComputerView | undefined;
    readonly environments: ReadonlyArray<EnvironmentRow>;
    /** 앱 이벤트 칸과 메모리 칸의 값. 서버가 읽어 넘기고, 못 읽었으면 `undefined` 다 */
    readonly appEvents: ReadonlyArray<AppEventChoice> | undefined;
    readonly memory: MemoryView | undefined;
    /** 환경 대화 상자에서 고치거나 보관한 뒤 서버가 다시 그리게 한다 */
    readonly onChange: () => void;
})
{
    const { deployment, agent } = detail;
    const now = useNowOnce();
    const environment = environments.find((row) => row.id === deployment.environmentId) ?? (deployment.environmentId === undefined ? environments.find((row) => row.isDefault) : undefined);
    const schedule = deployment.schedule;
    const upcoming = schedule === undefined || deployment.status !== "active" || !validSchedule(schedule) ? [] : nextRunsAt(schedule, now, 5);

    return (
        <div className="flex flex-col">
            <ConfigSection title="일반" description="이 배포가 무엇을 어디서 실행하는지예요.">
                <Value label="에이전트">
                    <span className="flex items-center gap-2">
                        <Link href={paths.agent(agent.id)} className="text-primary hover:underline">{agent.name}</Link>
                        <Badge variant="outline">{deployment.agentVersion === undefined ? "최신" : `v${deployment.agentVersion}`}</Badge>
                        {deployment.agentVersion !== undefined && deployment.agentVersion === agent.version ? <Badge variant="outline">최신</Badge> : null}
                        {agent.archived ? <Badge variant="secondary">보관됨</Badge> : null}
                    </span>
                </Value>
                <Value label="환경">{environment === undefined ? "—" : environment.name}</Value>
                <Value label="초기 메시지">
                    {deployment.initialMessage === undefined
                        ? "없어요. 세션에서 메시지를 직접 적어요."
                        : <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-foreground">{deployment.initialMessage}</p>}
                </Value>
                <Value label="예산">{deployment.budgetUsd === undefined ? "없어요" : `US$${deployment.budgetUsd}`}</Value>
            </ConfigSection>

            <ConfigSection title="트리거" description="실행을 어떻게 시작하는지예요.">
                {schedule === undefined
                    ? <Value label="방식">수동. 「지금 실행」이나 웹훅으로 실행해요.</Value>
                    : (
                        <>
                            <Value label="방식">일정 · {scheduleSummary(schedule.expression)}</Value>
                            <Value label="cron"><code className="font-mono">{schedule.expression}</code> · {schedule.timezone}</Value>
                            {deployment.status === "active"
                                ? (
                                    <Value label="다음 5회">
                                        <ul aria-label="다음 5회" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">
                                            {upcoming.map((at) => <li key={at} className="flex items-center gap-2"><Clock className="size-3.5" aria-hidden />{wallTime(at, schedule.timezone)}</li>)}
                                        </ul>
                                    </Value>
                                )
                                : <Value label="다음 실행">{deployment.status === "paused" ? "일시 중지해서 일정이 실행하지 않아요." : "보관한 배포라 일정이 실행하지 않아요."}</Value>}
                        </>
                    )}
                {deployment.pausedReason?.type === "error" ? <p role="alert" className="text-destructive">{deployment.pausedReason.error.message}</p> : null}
            </ConfigSection>

            <ConfigSection title="메모리" description="배포마다 따로 쌓이는 기억이에요.">
                <DeploymentMemory deploymentId={deployment.id} view={memory} />
            </ConfigSection>

            <ConfigSection title="웹훅" description="바깥에서 이 배포를 실행하는 주소예요.">
                <WebhookPanel deployment={deployment} />
            </ConfigSection>

            <ConfigSection title="앱 이벤트" description="설치한 앱의 이벤트가 이 배포를 실행하게 해요.">
                <AppEventsPanel deployment={deployment} choices={appEvents} />
            </ConfigSection>

            <ConfigSection title="컴퓨터" description="세션이 실행되는 환경과 컴퓨터예요.">
                <p className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{deployment.home}</p>
                <DeploymentComputer deployment={deployment} view={computer} environments={environments} onChange={onChange} />
            </ConfigSection>
        </div>
    );
}
