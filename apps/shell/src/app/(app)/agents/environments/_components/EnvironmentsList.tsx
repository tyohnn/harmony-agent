"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@os-playground/ui/components/card";
import { toast } from "@os-playground/ui/components/toast";
import { Plus } from "@os-playground/ui/icons";

import { ENVIRONMENT_PRESETS } from "@os-playground/agents";

import { ActivityPill, ListToolbar, PeriodPill } from "@/components/list/ListToolbar";
import { displayId, inPeriod, matchesQuery, type ActivityFilter, type Period } from "@/components/list/filters";
import type { QuickviewSpec } from "@/components/list/Quickview";
import { ResourceTable, type Column, type RowAction } from "@/components/list/ResourceTable";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { computerLabel, networkLabel, packagesLabel, resourcesLabel } from "@/lib/environments";
import { archiveEnvironment, deleteEnvironment, listEnvironments, type EnvironmentRow } from "@/lib/environmentsApi";
import { hostingLabel } from "@/lib/environmentsMetadata";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";
import { ErrorText } from "@/components/screen/ErrorText";

import { since } from "../../_components/labels";

/**
 * 환경 목록. Console 의 Environments 를 따른다: 번호 · 이름과 설명 · 호스팅 · 네트워크 · 패키지 · 컴퓨터 · 마지막 업데이트. 조직의 기본 환경은 늘 있다.
 *
 * ⚠ 맨 위 「프리셋」은 운영이 미리 만든 환경의 원본이다(`ENVIRONMENT_PRESETS`). 「복사해서 만들기」는 그 프리셋으로 채운 양식을 연다.
 * ⚠ 상태의 기본값 「활성」은 보관한 환경을 가린다. 「전체」를 고르면 보관한 환경이 목록 끝에 흐리게 선다. 줄을 누르면 상세(설정 · 이 환경을 쓰는 배포)로 간다.
 * ⚠ 기본 환경은 보관하거나 지우는 메뉴가 없다. 지우기는 가리키는 배포나 세션이 있으면 서버가 막고, 그 까닭을 토스트로 알린다.
 */
const archived = (environment: EnvironmentRow): boolean => environment.archivedAt !== undefined;

/** 직접 호스팅은 네트워크와 패키지를 쓰지 않아 그 칸에 「해당 없음」을 적는다 */
const NOT_USED = "해당 없음";

const networkOf = (environment: EnvironmentRow): string => (environment.hosting === "cloud" ? networkLabel(environment.config) : NOT_USED);

const packagesOf = (environment: EnvironmentRow): string => (environment.hosting === "cloud" ? packagesLabel(environment.config.packages) : NOT_USED);

/** 「team=ops · cost-center=42」. 없으면 빈 글 */
const metadataLine = (environment: EnvironmentRow): string => Object.entries(environment.metadata).map(([key, value]) => `${key}=${value}`).join(" · ");

const quickview: QuickviewSpec<EnvironmentRow> = {
    kind: "환경",
    title: (environment) => environment.name,
    openHref: (environment) => paths.environment(environment.id),
    summary: (environment) => [
        { label: "호스팅", value: hostingLabel(environment.hosting) },
        { label: "네트워크", value: networkOf(environment) },
        { label: "패키지", value: <span className="font-mono">{packagesOf(environment)}</span> },
        { label: "컴퓨터", value: computerLabel(environment.computer) },
        { label: "상태", value: archived(environment) ? "보관됨" : "활성" },
        ...(environment.description === undefined ? [] : [{ label: "설명", value: environment.description }]),
        ...(metadataLine(environment) === "" ? [] : [{ label: "메타데이터", value: <span className="font-mono">{metadataLine(environment)}</span> }]),
    ],
    raw: (environment) => environment,
    apiPath: (environment) => paths.environmentApi(environment.id),
};

/** 환경 여럿에 같은 일을 하고 결과를 토스트로 알린다. 막힌 까닭은 창구가 준 글이다 */
const settle = async (rows: ReadonlyArray<EnvironmentRow>, send: (id: string) => Promise<{ readonly ok: boolean; readonly error?: string }>, done: string): Promise<void> =>
{
    const results = await Promise.all(rows.map((row) => send(row.id)));
    const count = results.filter((result) => result.ok).length;
    const failed = results.find((result) => !result.ok);

    if (count > 0)
    {
        toast.add({ title: count === 1 ? done : `환경 ${count}개를 바꿨어요`, type: "success" });
    }

    if (failed !== undefined)
    {
        toast.add({ title: "바꾸지 못한 환경이 있어요", ...(failed.error === undefined ? {} : { description: failed.error }), type: "error" });
    }
};

export function EnvironmentsList()
{
    const [environments, setEnvironments] = useState<ReadonlyArray<EnvironmentRow> | null | undefined>(null);
    const [search, setSearch] = useState("");
    const [period, setPeriod] = useState<Period>("all");
    const [activity, setActivity] = useState<ActivityFilter>("active");
    const now = useNowOnce();

    const load = useCallback(() => void listEnvironments().then(setEnvironments), []);

    useEffect(() =>
    {
        load();
    }, [load]);

    const visible = environments === null || environments === undefined
        ? null
        : [...environments.filter((row) => !archived(row)), ...environments.filter(archived)].filter((environment) =>
            (activity === "all" || !archived(environment))
            && inPeriod(environment.updatedAt, period, now === 0 ? undefined : now)
            && matchesQuery(search, environment.name, [displayId("env", environment.id), environment.id]));

    const columns: ReadonlyArray<Column<EnvironmentRow>> = [
        {
            id: "name",
            header: "이름",
            className: "max-w-xs",
            cell: (environment) => (
                <>
                    <span className="flex items-center gap-2">
                        <Link href={paths.environment(environment.id)} className="font-medium hover:underline">{environment.name}</Link>
                        {environment.isDefault ? <Badge variant="secondary">기본</Badge> : null}
                        {archived(environment) ? <Badge variant="outline">보관됨</Badge> : null}
                    </span>
                    {environment.description === undefined ? null : <p className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{environment.description}</p>}
                </>
            ),
        },
        { id: "hosting", header: "호스팅", cell: (environment) => hostingLabel(environment.hosting) },
        { id: "network", header: "네트워크", cell: networkOf },
        { id: "packages", header: "패키지", className: "font-mono text-[length:var(--ui-text-sm)]", cell: packagesOf },
        { id: "computer", header: "컴퓨터", className: "text-[length:var(--ui-text-sm)]", cell: (environment) => computerLabel(environment.computer) },
        { id: "updated", header: "마지막 업데이트", className: "text-muted-foreground", cell: (environment) => since(environment.updatedAt, now) },
    ];

    const actions: ReadonlyArray<RowAction<EnvironmentRow>> = [
        {
            id: "archive",
            label: "보관",
            bulk: true,
            show: (environment) => !environment.isDefault && !archived(environment),
            confirm: (rows) => ({
                title: rows.length === 1 ? "환경 보관" : `환경 ${rows.length}개 보관`,
                description: "보관하면 고칠 수 없고 새 배포에서 고를 수 없어요. 이미 쓰는 배포는 그대로 돌아요.",
                action: "보관",
            }),
            run: (rows) => settle(rows, async (id) => { const sent = await archiveEnvironment(id); return sent.ok ? { ok: true } : { ok: false, error: sent.error }; }, "환경을 보관했어요"),
        },
        {
            id: "delete",
            label: "지우기",
            tone: "danger",
            bulk: true,
            show: (environment) => !environment.isDefault,
            confirm: (rows) => ({
                title: rows.length === 1 ? "환경 지우기" : `환경 ${rows.length}개 지우기`,
                description: "지운 환경은 되살릴 수 없어요.",
                action: "지우기",
            }),
            run: (rows) => settle(rows, async (id) => { const sent = await deleteEnvironment(id); return sent.ok ? { ok: true } : { ok: false, error: sent.error }; }, "환경을 지웠어요"),
        },
    ];

    return (
        <ScreenFrame title="환경" actions={<Button nativeButton={false} render={<Link href={paths.newEnvironment()} />}><Plus data-icon="inline-start" aria-hidden />환경 만들기</Button>}>
            <section aria-labelledby="presets" className="flex flex-col gap-3">
                <div>
                    <h2 id="presets" className="font-medium">프리셋</h2>
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">미리 짜 둔 환경이에요.</p>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2">
                    {ENVIRONMENT_PRESETS.map((preset) => (
                        <li key={preset.id}>
                            <Card className="h-full">
                                <CardHeader>
                                    <CardTitle>{preset.name}</CardTitle>
                                    <CardDescription>{preset.description}</CardDescription>
                                </CardHeader>
                                <CardContent className="flex flex-col gap-3">
                                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{`${resourcesLabel(preset.draft.computer.resources)} · ${preset.installs.join(", ")}`}</p>
                                    <Button className="self-start" variant="secondary" nativeButton={false} render={<Link href={paths.newEnvironment(preset.id)} aria-label={`${preset.name} 프리셋 복사해서 만들기`} />}>복사해서 만들기</Button>
                                </CardContent>
                            </Card>
                        </li>
                    ))}
                </ul>
            </section>
            {environments === undefined ? <ErrorText>환경을 읽지 못했어요. 다시 열어 주세요.</ErrorText> : null}
            {environments === undefined
                ? null
                : (
                    <>
                        <ListToolbar search={search} onSearch={setSearch}>
                            <PeriodPill value={period} onChange={setPeriod} />
                            <ActivityPill value={activity} onChange={setActivity} />
                        </ListToolbar>
                        <ResourceTable
                            label="환경"
                            rows={visible}
                            getId={(environment) => environment.id}
                            rowName={(environment) => environment.name}
                            displayId={(environment) => displayId("env", environment.id)}
                            columns={columns}
                            rowHref={(environment) => paths.environment(environment.id)}
                            actions={actions}
                            quickview={quickview}
                            muted={archived}
                            pendingRows={1}
                            empty={<EmptyState title="맞는 환경이 없어요" description="검색어나 조건을 바꿔 보세요." />}
                            onChanged={load}
                        />
                    </>
                )}
        </ScreenFrame>
    );
}
