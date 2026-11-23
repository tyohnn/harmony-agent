"use client";

import { useState, useTransition } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Textarea } from "@os-playground/ui/components/textarea";

import { AgentAvatar } from "@/components/agents/AgentAvatar";
import { ErrorText } from "@/components/screen/ErrorText";
import { decideMarketAction } from "@/app/(app)/_lib/agentMarketActions";
import { MARKET_CATEGORY_LABELS } from "@/lib/agentMarket";
import { definitionSummary } from "@/lib/definitionSummary";
import type { MarketReviewRow } from "@/lib/agentsApi";

import { Row } from "../../skills/_components/SkillRows";

/**
 * 에이전트 마켓플레이스의 심사 대기(2026-11-23). 사람이 마켓에 올린 에이전트의 버전을 스킬과 같은 심사자가 보고 통과시키거나 거절한다.
 * 심사자가 아니면 창구가 403 이라 아무것도 서지 않는다.
 *
 * ⚠ 줄마다 올린 버전의 지침 · 모델 · 앱 · 규칙을 펴서 읽을 수 있다. 거절에는 이유를 적어야 하고, 올린 사람은 에이전트 상세에서 그 이유를 본다.
 * ⚠ 앞서 통과한 버전이 있으면 「새 버전」이고, 심사하는 동안에도 그 버전이 모든 조직에 서 있다.
 */
export function MarketReviewQueue({ rows }: { readonly rows: ReadonlyArray<MarketReviewRow> | undefined })
{
    const [rejecting, setRejecting] = useState<string | null>(null);
    const [reason, setReason] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    const decide = (id: string, review: "approved" | "rejected", why?: string): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await decideMarketAction(id, review, why);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setRejecting(null);
            setReason("");
        });
    };

    if (rows === undefined || rows.length === 0)
    {
        return null;
    }

    return (
        <section aria-label="에이전트 심사 대기" className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-[length:var(--ui-text-sm)] font-medium">에이전트 심사 대기<span className="rounded-full bg-muted px-2 py-0.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{rows.length}</span></h2>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <ul aria-label="에이전트 심사 대기 목록" data-badge-size="sm" className="flex flex-col">
                {rows.map((row) => (
                    <li key={row.entry.id} data-review-agent={row.entry.name}>
                        <Row
                            icon={<AgentAvatar name={row.entry.name} size={32} />}
                            title={<span className="font-medium">{row.entry.name}</span>}
                            tags={[
                                <Badge key="version" variant="outline">{row.standing === undefined ? `v${row.version}` : `새 버전 · v${row.version}`}</Badge>,
                                <Badge key="publisher" variant="secondary">{row.entry.publisherName}</Badge>,
                                ...row.entry.categories.map((category) => <Badge key={category} variant="outline">{MARKET_CATEGORY_LABELS[category]}</Badge>),
                            ]}
                            caption={row.config.description ?? ""}
                            trailing={(
                                <>
                                    <Button size="sm" onClick={() => decide(row.entry.id, "approved")}>통과시키기</Button>
                                    <Button size="sm" variant="outline" onClick={() => setRejecting(row.entry.id)}>거절하기</Button>
                                </>
                            )}
                        />
                        <details className="px-1 pb-3 text-[length:var(--ui-text-sm)]">
                            <summary className="cursor-pointer text-muted-foreground">올린 구성 보기</summary>
                            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                                <dt className="text-muted-foreground">모델</dt>
                                <dd>{row.config.model.id}</dd>
                                <dt className="text-muted-foreground">앱</dt>
                                <dd>{(row.config.apps ?? []).length === 0 ? "없음" : (row.config.apps ?? []).join(", ")}</dd>
                                <dt className="text-muted-foreground">지침</dt>
                                <dd><pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted/40 px-3 py-2 font-mono text-[length:var(--ui-text-xs)]">{row.config.system ?? ""}</pre></dd>
                                {definitionSummary(row.config).map((entry, index) => (
                                    <div key={`${entry.label}-${index}`} className="contents">
                                        <dt className="text-muted-foreground">{entry.label}</dt>
                                        <dd>{entry.value}</dd>
                                    </div>
                                ))}
                                {(row.config.rules ?? []).length === 0
                                    ? null
                                    : (
                                        <>
                                            <dt className="text-muted-foreground">규칙</dt>
                                            <dd><ul className="list-disc pl-5">{(row.config.rules ?? []).map((rule) => <li key={rule}>{rule}</li>)}</ul></dd>
                                        </>
                                    )}
                            </dl>
                        </details>
                    </li>
                ))}
            </ul>
            <Dialog open={rejecting !== null} onOpenChange={(open) => { if (!open) { setRejecting(null); } }}>
                <DialogContent>
                    <DialogHeader><DialogTitle>거절할까요?</DialogTitle></DialogHeader>
                    <Textarea aria-label="거절 사유" rows={4} value={reason} onChange={(event) => setReason(event.target.value)} />
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setRejecting(null)}>닫기</Button>
                        <Button variant="destructive" disabled={reason.trim() === "" || rejecting === null} onClick={() => { if (rejecting !== null) { decide(rejecting, "rejected", reason.trim()); } }}>거절하기</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
