"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { EmptyState } from "@os-playground/blocks/empty-state";

import { ListToolbar, PeriodPill } from "@/components/list/ListToolbar";
import { displayId, inPeriod, matchesQuery, type Period } from "@/components/list/filters";
import type { QuickviewSpec } from "@/components/list/Quickview";
import { ResourceTable, type Column, type RowAction } from "@/components/list/ResourceTable";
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
 * ⚠ 줄 메뉴는 「열기」뿐이다. 세션의 보관 · 지우기는 세션 화면이 맡는다.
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

const quickview: QuickviewSpec<DeploymentSession> = {
    kind: "세션",
    title: (session) => session.title,
    openHref: (session) => paths.session(session.id),
    summary: (session) => [
        { label: "배포", value: session.deployment },
        { label: "상태", value: statusWord(session.status) },
    ],
    raw: (session) => session,
};

/**
 * 배포로 연 세션의 표. 세션이 오기 전(`null`)에는 같은 표가 막대 줄로 선다. 개요의 「최근 세션」도 이 표를 쓴다.
 * 줄이 없을 때 서는 것(`empty`)은 부르는 쪽이 정한다(아직 없음 / 조건에 맞는 것이 없음).
 */
export function DeploymentSessionList({ sessions, when, empty }: { readonly sessions: ReadonlyArray<DeploymentSession> | null; readonly when: (iso: string) => string; readonly empty?: ReactNode })
{
    const router = useRouter();
    const columns: ReadonlyArray<Column<DeploymentSession>> = [
        { id: "title", header: "제목", className: "max-w-md truncate", cell: (session) => <Link href={paths.session(session.id)} className="font-medium hover:underline">{session.title}</Link> },
        { id: "deployment", header: "배포", cell: (session) => session.deployment },
        { id: "status", header: "상태", cell: (session) => statusWord(session.status) },
        { id: "updated", header: "마지막 활동", className: "text-muted-foreground", cell: (session) => when(session.updatedAt) },
    ];
    const actions: ReadonlyArray<RowAction<DeploymentSession>> = [
        { id: "open", label: "열기", run: ([session]) => (session === undefined ? undefined : router.push(paths.session(session.id))) },
    ];

    return (
        <ResourceTable
            label="세션"
            rows={sessions}
            getId={(session) => session.id}
            rowName={(session) => session.title}
            displayId={(session) => displayId("sesn", session.id)}
            columns={columns}
            rowHref={(session) => paths.session(session.id)}
            actions={actions}
            quickview={quickview}
            empty={empty ?? <EmptyState title="아직 배포로 연 세션이 없어요" action={<Link href={paths.deployments()} className="underline underline-offset-4">배포 보기</Link>} />}
        />
    );
}

export function DeploymentSessions()
{
    const [sessions, setSessions] = useState<ReadonlyArray<DeploymentSession> | null>(null);
    const [search, setSearch] = useState("");
    const [period, setPeriod] = useState<Period>("all");
    const now = useNowOnce();

    useEffect(() =>
    {
        void listInstances().then(readDeploymentSessions).then(setSessions);
    }, []);

    const shown = sessions === null
        ? null
        : sessions.filter((session) => inPeriod(session.updatedAt, period, now === 0 ? undefined : now) && matchesQuery(search, session.title, [displayId("sesn", session.id), session.id]));

    return (
        <ScreenFrame title="세션">
            {sessions?.length === 0
                ? null
                : (
                    <ListToolbar search={search} onSearch={setSearch}>
                        <PeriodPill value={period} onChange={setPeriod} />
                    </ListToolbar>
                )}
            <DeploymentSessionList
                sessions={shown}
                when={(iso) => since(iso, now)}
                {...(sessions?.length === 0 ? {} : { empty: <EmptyState title="맞는 세션이 없어요" description="검색어나 조건을 바꿔 보세요." /> })}
            />
        </ScreenFrame>
    );
}
