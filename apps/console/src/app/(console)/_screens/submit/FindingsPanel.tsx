"use client";

import { Button } from "@os-playground/ui/components/button";
import { Progress } from "@os-playground/ui/components/progress";
import { ToggleGroup, ToggleGroupItem } from "@os-playground/ui/components/toggle-group";
import { ChevronRight, Copy, Info, TriangleAlert } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { FINDING_GROUPS, type Finding } from "@/lib/submit-form";

/**
 * 오른쪽의 「발견한 것」. 무리(메타데이터 · 스킬 · MCP · 리뷰 정보)마다 걸린 것을 카드로 세우고, 전체 · 막는 것으로 거른다.
 * 다시 검사하는 동안에는 검사 중임을 막대로 보인다.
 */
export type FindingFilter = "all" | "blocking";

interface FindingsPanelProps
{
    readonly findings: ReadonlyArray<Finding>;
    readonly checking: boolean;
    readonly filter: FindingFilter;
    readonly onFilter: (filter: FindingFilter) => void;
    readonly onCopy: () => void;
    readonly copied: boolean;
    readonly onOpenReview: () => void;
}

function FindingCard({ finding, onOpenReview }: { readonly finding: Finding; readonly onOpenReview: () => void })
{
    const review = finding.group === "review" && finding.blocking;

    return (
        <li
            data-finding={finding.check ?? finding.group}
            data-blocking={finding.blocking}
            className={cn("flex items-start gap-3 rounded-xl border px-4 py-3 text-[length:var(--ui-text-sm)]", finding.blocking ? "border-destructive/40 bg-destructive-soft" : "")}
        >
            {finding.blocking ? <TriangleAlert aria-label="심사를 막아요" className="mt-0.5 size-4 shrink-0 text-destructive" /> : <Info aria-label="권고예요" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            <span className="flex-1">{finding.text}</span>
            {review
                ? (
                    <Button variant="ghost" size="sm" className="-my-1 shrink-0" onClick={onOpenReview}>
                        보기
                        <ChevronRight />
                    </Button>
                )
                : null}
        </li>
    );
}

export function FindingsPanel({ findings, checking, filter, onFilter, onCopy, copied, onOpenReview }: FindingsPanelProps)
{
    const shown = filter === "blocking" ? findings.filter((entry) => entry.blocking) : findings;
    const groups = FINDING_GROUPS.map((group) => ({ group, rows: shown.filter((entry) => entry.group === group.id) })).filter((entry) => entry.rows.length > 0);

    return (
        <aside aria-label="발견한 것" className="flex flex-col gap-5 border-t px-6 py-6 lg:border-t-0 lg:border-l">
            <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-[length:var(--ui-text-lg)] font-medium">발견한 것</h2>
                <Button variant="outline" size="sm" onClick={onCopy} disabled={findings.length === 0}>
                    <Copy />
                    {copied ? "복사했어요" : "복사하기"}
                </Button>
                <ToggleGroup
                    aria-label="거르기"
                    variant="outline"
                    size="sm"
                    spacing={0}
                    value={[filter]}
                    onValueChange={(value) => onFilter(value[0] === "blocking" ? "blocking" : "all")}
                >
                    <ToggleGroupItem value="all">전체</ToggleGroupItem>
                    <ToggleGroupItem value="blocking">막는 것</ToggleGroupItem>
                </ToggleGroup>
            </div>
            {checking
                ? (
                    <div role="status" className="flex flex-col gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                        검사하는 중이에요
                        <Progress value={null} aria-label="검사하는 중" />
                    </div>
                )
                : null}
            {!checking && groups.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{filter === "blocking" ? "막는 것이 없어요. 심사를 요청할 수 있어요." : "발견한 것이 없어요."}</p>
                : null}
            {groups.map((entry) => (
                <section key={entry.group.id} aria-label={entry.group.label} className="flex flex-col gap-3">
                    <h3 className="font-medium">{entry.group.label}</h3>
                    <ul className="flex flex-col gap-2">{entry.rows.map((row, index) => <FindingCard key={`${row.text}-${index}`} finding={row} onOpenReview={onOpenReview} />)}</ul>
                </section>
            ))}
        </aside>
    );
}
