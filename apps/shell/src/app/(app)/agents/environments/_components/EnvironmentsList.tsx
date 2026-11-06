"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@os-playground/ui/components/card";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Plus } from "@os-playground/ui/icons";

import { ENVIRONMENT_PRESETS } from "@os-playground/agents";

import { computerLabel, networkLabel, packagesLabel, resourcesLabel } from "@/lib/environments";
import { listEnvironments, type EnvironmentRow } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";

import { since } from "../../_components/labels";

/**
 * 환경 목록. Console 의 Environments 를 따른다: 이름과 설명 · 네트워크 · 패키지 · 컴퓨터 · 마지막 업데이트. 조직의 기본 환경은 늘 있다.
 *
 * ⚠ 맨 위 「프리셋」은 운영이 미리 만든 환경의 원본이다(`ENVIRONMENT_PRESETS`). 「복사해서 만들기」는 그 프리셋으로 채운 양식을 연다.
 * ⚠ 보관한 환경은 목록 끝에 흐리게 선다. 줄을 누르면 상세(설정 · 이 환경을 쓰는 배포)로 간다.
 */
export function EnvironmentsList()
{
    const router = useRouter();
    const [environments, setEnvironments] = useState<ReadonlyArray<EnvironmentRow> | null | undefined>(null);
    const [now, setNow] = useState(0);

    useEffect(() =>
    {
        setNow(Date.now());
        void listEnvironments().then(setEnvironments);
    }, []);

    const ordered = environments === null || environments === undefined
        ? []
        : [...environments.filter((row) => row.archivedAt === undefined), ...environments.filter((row) => row.archivedAt !== undefined)];

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">환경</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
                    <div className="flex items-center gap-3">
                        <h1 className="text-[length:var(--ui-text-xl)] font-semibold">환경</h1>
                        <Button className="ml-auto" nativeButton={false} render={<Link href={paths.newEnvironment()} />}><Plus data-icon="inline-start" aria-hidden />환경 만들기</Button>
                    </div>
                    <section aria-labelledby="presets" className="flex flex-col gap-3">
                        <div>
                            <h2 id="presets" className="font-medium">프리셋</h2>
                            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">작업 종류에 맞춰 미리 짠 환경이에요. 복사해서 우리 조직의 환경으로 고쳐 써요.</p>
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
                    {environments === undefined ? <p role="alert" className="text-destructive">환경을 읽지 못했어요. 다시 열어 주세요.</p> : null}
                    {environments === null || environments === undefined
                        ? null
                        : (
                            <Table aria-label="환경">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>이름</TableHead>
                                        <TableHead>네트워크</TableHead>
                                        <TableHead>패키지</TableHead>
                                        <TableHead>컴퓨터</TableHead>
                                        <TableHead>마지막 업데이트</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {ordered.map((environment) => (
                                        <TableRow key={environment.id} data-archived={environment.archivedAt !== undefined} className="cursor-pointer data-[archived=true]:text-muted-foreground" onClick={() => router.push(paths.environment(environment.id))}>
                                            <TableCell className="max-w-xs">
                                                <span className="flex items-center gap-2">
                                                    <Link href={paths.environment(environment.id)} className="font-medium hover:underline">{environment.name}</Link>
                                                    {environment.isDefault ? <Badge variant="secondary">기본</Badge> : null}
                                                    {environment.archivedAt === undefined ? null : <Badge variant="outline">보관됨</Badge>}
                                                </span>
                                                {environment.description === undefined ? null : <p className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{environment.description}</p>}
                                            </TableCell>
                                            <TableCell>{networkLabel(environment.config)}</TableCell>
                                            <TableCell className="font-mono text-[length:var(--ui-text-sm)]">{packagesLabel(environment.config.packages)}</TableCell>
                                            <TableCell className="text-[length:var(--ui-text-sm)]">{computerLabel(environment.computer)}</TableCell>
                                            <TableCell className="text-muted-foreground">{since(environment.updatedAt, now)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                </div>
            </div>
        </div>
    );
}
