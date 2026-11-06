"use client";

import { useEffect, useMemo, useState } from "react";

import type { TemplateDiff } from "@os-playground/agents";
import { StatusBadge } from "@os-playground/blocks/status-badge";
import type { Tone } from "@os-playground/blocks/tone";
import { DiffView } from "@os-playground/ui/blocks/diff-view";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";

import type { ConfigView } from "@/components/config/VersionBar";
import { changeSections, lineDiff, type ChangeKind } from "@/lib/templateDiff";
import { templateDiff, type TemplateDetail } from "@/lib/templatesApi";
import { useNow } from "@/components/panels/useNow";
import { ErrorText } from "@/components/screen/ErrorText";

import { since } from "../../../agents/_components/labels";

/**
 * 템플릿 › 판 내력. 왼쪽에 판의 목록(새것이 위), 오른쪽에 고른 두 판의 차이다. 렌더링됨은 도메인의 차이(`diffTemplates`, 창구가
 * 셈한다)를 단락마다 「더함 · 뺌 · 바뀜」 줄로, 원본은 두 판의 JSON 을 줄 단위로 견준 통합 차이로 그린다.
 *
 * ⚠ 처음에는 지금 판과 그 바로 앞 판을 견준다. 판이 하나면 견줄 것이 없다.
 * ⚠ 지난 판은 고치지 않는다. 판의 줄을 누르면 위의 「버전」이 그 판을 보이게 한다(구성 탭).
 */
const CHANGES: Readonly<Record<ChangeKind, { readonly label: string; readonly tone: Tone }>> = {
    added: { label: "더함", tone: "success" },
    removed: { label: "뺌", tone: "danger" },
    changed: { label: "바뀜", tone: "info" },
};

export function TemplateHistoryTab({ detail, onOpenVersion }: { readonly detail: TemplateDetail; readonly onOpenVersion: (version: number) => void })
{
    const latest = detail.template.version;
    const [from, setFrom] = useState(Math.max(latest - 1, 1));
    const [to, setTo] = useState(latest);
    const [view, setView] = useState<ConfigView>("rendered");
    const [diff, setDiff] = useState<TemplateDiff | undefined | null>(null);
    const now = useNow(60_000, false) ?? 0;
    const versions = [...detail.versions].sort((left, right) => right.version - left.version);
    const before = detail.versions.find((item) => item.version === from)?.content;
    const after = detail.versions.find((item) => item.version === to)?.content;
    const raw = useMemo(() => (before === undefined || after === undefined ? [] : lineDiff(JSON.stringify(before, null, 2), JSON.stringify(after, null, 2))), [before, after]);

    useEffect(() =>
    {
    }, []);

    useEffect(() =>
    {
        let current = true;

        setDiff(null);
        void templateDiff(detail.template.id, from, to).then((found) =>
        {
            if (current)
            {
                setDiff(found);
            }
        });

        return () =>
        {
            current = false;
        };
    }, [detail.template.id, from, to]);

    const sections = diff === null || diff === undefined || before === undefined || after === undefined ? [] : changeSections(diff, before, after);

    return (
        <div className="grid gap-6 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Table aria-label="버전">
                <TableHeader>
                    <TableRow>
                        <TableHead>버전</TableHead>
                        <TableHead>저장한 때</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {versions.map((item) => (
                        <TableRow key={item.version}>
                            <TableCell>
                                <button type="button" className="flex items-center gap-2 hover:underline" onClick={() => onOpenVersion(item.version)}>
                                    v{item.version}
                                    {item.version === latest ? <Badge variant="outline">최신</Badge> : null}
                                </button>
                            </TableCell>
                            <TableCell className="text-muted-foreground">{since(item.createdAt, now)}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>

            <section aria-label="두 버전의 차이" className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-center gap-2">
                    <NativeSelect aria-label="앞 버전" value={String(from)} onChange={(event) => setFrom(Number(event.target.value))}>
                        {versions.map((item) => <NativeSelectOption key={item.version} value={String(item.version)}>{`v${item.version}`}</NativeSelectOption>)}
                    </NativeSelect>
                    <span className="text-muted-foreground">→</span>
                    <NativeSelect aria-label="뒤 버전" value={String(to)} onChange={(event) => setTo(Number(event.target.value))}>
                        {versions.map((item) => <NativeSelectOption key={item.version} value={String(item.version)}>{`v${item.version}`}</NativeSelectOption>)}
                    </NativeSelect>
                    <div role="group" aria-label="차이 보기" className="ml-auto flex rounded-md bg-muted p-0.5">
                        <Button type="button" size="sm" variant={view === "rendered" ? "secondary" : "ghost"} aria-pressed={view === "rendered"} onClick={() => setView("rendered")}>렌더링됨</Button>
                        <Button type="button" size="sm" variant={view === "raw" ? "secondary" : "ghost"} aria-pressed={view === "raw"} onClick={() => setView("raw")}>원본</Button>
                    </div>
                </div>

                {latest === 1
                    ? <p className="text-muted-foreground">버전이 하나라 견줄 것이 없어요.</p>
                    : view === "raw"
                        ? (raw.length === 0 ? <p className="text-muted-foreground">두 버전이 같아요.</p> : <DiffView className="rounded-md border border-border" lines={raw} label={`v${from} → v${to} 차이`} />)
                        : diff === null
                            ? null
                            : diff === undefined
                                ? <ErrorText>차이를 읽지 못했어요. 다시 골라 주세요.</ErrorText>
                                : sections.length === 0
                                    ? <p className="text-muted-foreground">두 버전이 같아요.</p>
                                    : sections.map((section) => (
                                        <div key={section.title} className="flex flex-col gap-2">
                                            <h3 className="font-medium">{section.title}</h3>
                                            <ul aria-label={`${section.title}의 차이`} className="flex flex-col gap-1.5">
                                                {section.rows.map((row, index) => (
                                                    <li key={`${row.label}-${index}`} className="flex flex-wrap items-baseline gap-2">
                                                        <StatusBadge tone={CHANGES[row.change].tone} label={CHANGES[row.change].label} />
                                                        <span>{row.label}</span>
                                                        {row.detail === undefined ? null : <span className="min-w-0 text-[length:var(--ui-text-sm)] break-words text-muted-foreground">{row.detail}</span>}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    ))}
            </section>
        </div>
    );
}
