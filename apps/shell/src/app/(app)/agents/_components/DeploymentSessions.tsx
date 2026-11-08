"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";

import { PendingTableRows } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { listInstances, type InstanceChoice } from "@/lib/agentsApi";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { useNowOnce } from "@/lib/useNow";

import { since } from "./labels";

/**
 * 에이전트 › 세션. 배포로 연 세션 모두다(Console 의 세션 목록). 채널 스레드의 세션도 여기 선다. 줄을 누르면 그 세션의 화면으로 간다.
 *
 * ⚠ 배포 없이 연 세션은 서지 않는다. 그 세션은 사이드바의 「최근 세션」에 있다.
 */
const Row = Schema.Struct({ id: Schema.String, title: Schema.String, status: Schema.String, updatedAt: Schema.String, instanceId: Schema.optionalKey(Schema.String) });

export interface DeploymentSession
{
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly updatedAt: string;
    readonly deployment: string;
}

/** 배포로 연 세션을 새것부터 읽고 배포 이름을 붙인다 */
export const readDeploymentSessions = async (deployments: ReadonlyArray<InstanceChoice>): Promise<ReadonlyArray<DeploymentSession>> =>
    ((await read(Schema.Array(Row), paths.sessionsApi())) ?? []).flatMap((row) =>
    {
        const deployment = deployments.find((candidate) => candidate.id === row.instanceId);

        return deployment === undefined ? [] : [{ id: row.id, title: row.title, status: row.status, updatedAt: row.updatedAt, deployment: deployment.name }];
    });

/** 배포로 연 세션의 표. 세션이 오기 전(`null`)에는 같은 표가 막대 줄로 선다 */
export function DeploymentSessionList({ sessions, when }: { readonly sessions: ReadonlyArray<DeploymentSession> | null; readonly when: (iso: string) => string })
{
    const router = useRouter();

    if (sessions?.length === 0)
    {
        return <EmptyState title="아직 배포로 연 세션이 없어요" action={<Link href={paths.deployments()} className="underline underline-offset-4">배포 보기</Link>} />;
    }

    return (
        <Table aria-label="세션" aria-busy={sessions === null || undefined}>
            <TableHeader>
                <TableRow>
                    <TableHead>제목</TableHead>
                    <TableHead>배포</TableHead>
                    <TableHead>상태</TableHead>
                    <TableHead>마지막 활동</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody data-reveal={sessions === null ? undefined : ""}>
                {sessions === null ? <PendingTableRows columns={4} /> : sessions.map((session) => (
                    <TableRow key={session.id} className="cursor-pointer" onClick={() => router.push(paths.session(session.id))}>
                        <TableCell className="max-w-md truncate"><Link href={paths.session(session.id)} className="font-medium hover:underline">{session.title}</Link></TableCell>
                        <TableCell>{session.deployment}</TableCell>
                        <TableCell>{statusWord(session.status)}</TableCell>
                        <TableCell className="text-muted-foreground">{when(session.updatedAt)}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

export function DeploymentSessions()
{
    const [sessions, setSessions] = useState<ReadonlyArray<DeploymentSession> | null>(null);
    const now = useNowOnce();

    useEffect(() =>
    {
        void listInstances().then(readDeploymentSessions).then(setSessions);
    }, []);

    return <ScreenFrame title="세션"><DeploymentSessionList sessions={sessions} when={(iso) => since(iso, now)} /></ScreenFrame>;
}
