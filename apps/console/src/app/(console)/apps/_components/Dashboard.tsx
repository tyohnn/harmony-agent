"use client";

import { use, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { StatCard, StatGrid } from "@os-playground/blocks/stat-card";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@os-playground/ui/components/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";

import { AnalyticsView, failureRate, shortDay } from "@/lib/analytics";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 앱 하나의 대시보드(7d-2). 설치한 조직들의 집계: 핵심 수 넷(설치한 조직 · 7일 활성 조직 · 기간의 도구 호출 · 실패율) → 날짜별 도구 호출 →
 * 도구별 쓰임새 → 버전별 설치.
 *
 * ⚠ **차트는 강조 하나다.** 성공은 회색(본문의 보조 글색), 실패는 위험 색이다. 이 차트의 일은 「실패가 언제 났나」라서 실패만 색을 갖는다
 *    (dataviz 의 emphasis). 두 색은 밝은 · 어두운 판 모두 카드 면에 3:1 을 넘는다. 색 말고도 범례 · 툴팁 · 표 보기로 읽힌다.
 * ⚠ 축은 하나다. 설치는 같은 축에 섞지 않고 표와 핵심 수로 낸다.
 * ⚠ 기간 고르기(7 · 30 · 90일)는 차트들 위 한 줄에 둔다.
 */
const PERIODS = [7, 30, 90] as const;

const CONFIG = {
    ok: { label: "성공", color: "var(--muted-foreground)" },
    failed: { label: "실패", color: "var(--destructive)" },
} satisfies ChartConfig;

const number = (value: number): string => value.toLocaleString("ko-KR");

function CallsChart({ data }: { readonly data: AnalyticsView })
{
    const rows = data.series.map((row) => ({ ...row, label: shortDay(row.day) }));

    return (
        <Card className="gap-3 px-4 py-4">
            <h2 className="font-medium">날짜별 도구 호출</h2>
            <ChartContainer config={CONFIG} className="aspect-auto h-64 w-full" aria-label="날짜별 도구 호출 차트">
                <BarChart data={rows} margin={{ left: 0, right: 8, top: 8 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
                    <ChartTooltip cursor content={<ChartTooltipContent labelKey="day" />} />
                    <ChartLegend content={<ChartLegendContent />} />
                    <Bar dataKey="ok" stackId="calls" fill="var(--color-ok)" stroke="var(--card)" strokeWidth={2} />
                    <Bar dataKey="failed" stackId="calls" fill="var(--color-failed)" stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} />
                </BarChart>
            </ChartContainer>
            <details>
                <summary className="cursor-pointer text-[length:var(--ui-text-sm)] text-muted-foreground">표로 보기</summary>
                <Table aria-label="날마다의 쓰임새">
                    <TableHeader><TableRow><TableHead>날짜</TableHead><TableHead>새 설치</TableHead><TableHead>성공</TableHead><TableHead>실패</TableHead></TableRow></TableHeader>
                    <TableBody>
                        {data.series.map((row) => (
                            <TableRow key={row.day}><TableCell>{row.day}</TableCell><TableCell>{row.installs}</TableCell><TableCell>{row.ok}</TableCell><TableCell>{row.failed}</TableCell></TableRow>
                        ))}
                    </TableBody>
                </Table>
            </details>
        </Card>
    );
}

export function Dashboard({ params }: { readonly params: Promise<{ appId: string }> })
{
    const { appId } = use(params);
    const [days, setDays] = useState<number>(30);
    const [data, setData] = useState<AnalyticsView | null | undefined>(undefined);

    useEffect(() =>
    {
        void read(AnalyticsView, paths.appAnalyticsApi(appId, days)).then((found) => setData(found ?? null));
    }, [appId, days]);

    // ⚠ 기간 단추는 값과 상관없이 먼저 선다. 값을 기다리는 동안 화면 전체를 비우지 않는다
    const periods = (
        <div role="group" aria-label="기간" className="flex items-center gap-1">
            {PERIODS.map((period) => (
                <Button key={period} size="sm" variant={period === days ? "secondary" : "ghost"} aria-pressed={period === days} onClick={() => setDays(period)}>{period}일</Button>
            ))}
            {data === undefined || data === null ? null : <span className="ml-auto text-[length:var(--ui-text-xs)] text-muted-foreground">{data.window.from} ~ {data.window.to} · UTC</span>}
        </div>
    );

    if (data === undefined)
    {
        return <div className="flex flex-col gap-4" data-slot="dashboard" aria-busy>{periods}</div>;
    }

    if (data === null)
    {
        return <div className="flex flex-col gap-4" data-slot="dashboard">{periods}<ErrorText>애널리틱스를 읽지 못했어요. 새로고침해 주세요.</ErrorText></div>;
    }

    return (
        <div className="flex flex-col gap-4" data-slot="dashboard">
            {periods}
            {data.listed ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 스토어에 게시하지 않았어요. 게시하면 설치한 조직의 쓰임새를 볼 수 있어요.</p>}
            <StatGrid columns={4}>
                <StatCard label="설치한 조직" value={number(data.installs.total)} />
                <StatCard label="7일 활성 조직" value={number(data.activeOrgs.last7)} description={`30일 ${number(data.activeOrgs.last30)}곳`} />
                <StatCard label={`${data.window.days}일 도구 호출`} value={number(data.calls.total)} description={`대화 ${number(data.calls.sessions)}개`} />
                <StatCard label="실패율" value={failureRate(data.calls.failed, data.calls.total)} description={`실패 ${number(data.calls.failed)}번`} />
            </StatGrid>
            <CallsChart data={data} />
            <Card className="gap-3 px-4 py-4">
                <h2 className="font-medium">도구별 쓰임새</h2>
                {data.tools.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 기간에 불린 도구가 없어요.</p>
                    : (
                        <Table aria-label="도구별 쓰임새">
                            <TableHeader><TableRow><TableHead>도구</TableHead><TableHead>호출</TableHead><TableHead>실패율</TableHead><TableHead>다시 부름</TableHead><TableHead>모델 · 화면</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {data.tools.map((row) => (
                                    <TableRow key={row.tool} data-tool={row.tool}>
                                        <TableCell><code>{row.tool}</code></TableCell>
                                        <TableCell>{number(row.calls)}</TableCell>
                                        <TableCell>{failureRate(row.failures, row.calls)}</TableCell>
                                        <TableCell>{number(row.retries)}</TableCell>
                                        <TableCell>{number(row.by_model)} · {number(row.by_widget)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
            </Card>
            {data.installs.byVersion.length === 0
                ? null
                : (
                    <Card className="gap-3 px-4 py-4">
                        <h2 className="font-medium">버전별 설치</h2>
                        <Table aria-label="버전별 설치">
                            <TableHeader><TableRow><TableHead>버전</TableHead><TableHead>설치한 조직</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {data.installs.byVersion.map((row) => <TableRow key={row.versionId}><TableCell><code>{row.versionId.slice(0, 8)}</code></TableCell><TableCell>{number(row.installs)}</TableCell></TableRow>)}
                            </TableBody>
                        </Table>
                    </Card>
                )}
        </div>
    );
}
