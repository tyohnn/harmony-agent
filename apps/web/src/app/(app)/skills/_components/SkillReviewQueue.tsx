"use client";

import { useState, useTransition } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ErrorText } from "@/components/screen/ErrorText";
import { decideListingAction } from "@/app/(app)/_lib/skillActions";
import type { ReviewQueue } from "@/lib/skillsApi";

import { Row, SkillTile } from "./SkillRows";

/**
 * 심사 대기(2026-11-10). 조직이 스토어에 업로드한 독립 스킬을 심사자가 보고 게시하거나 거절한다. 심사자가 아니면 창구가 403 이라 아무것도 서지 않는다.
 *
 * ⚠ 줄마다 업로드한 버전의 글(`SKILL.md` 등)을 펴서 읽을 수 있다. 거절에는 이유를 적어야 하고, 업로드한 조직은 그 이유를 본다.
 * ⚠ 줄은 서버가 읽어 넘기고(`skills/_lib/loadSkills.ts`), 게시 · 거절은 Server Action 이다. 끝나면 서버가 다시 그려 줄이 빠진다(2026-11-12).
 */
export function SkillReviewQueue({ rows }: { readonly rows: ReviewQueue | undefined })
{
    const [rejecting, setRejecting] = useState<string | null>(null);
    const [reason, setReason] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    const decide = (id: string, status: "published" | "rejected", why?: string): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await decideListingAction(id, status, why);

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
        <section aria-label="심사 대기" className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-[length:var(--ui-text-sm)] font-medium">심사 대기<span className="rounded-full bg-muted px-2 py-0.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{rows.length}</span></h2>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <ul aria-label="심사 대기 목록" data-badge-size="sm" className="flex flex-col">
                {rows.map((row) => (
                    <li key={row.id} data-review-skill={row.name}>
                        <Row
                            icon={<SkillTile />}
                            title={<span className="font-medium">{row.name}</span>}
                            tags={row.categories.map((category) => <Badge key={category} variant="outline">{category}</Badge>)}
                            caption={row.description}
                            trailing={(
                                <>
                                    <Button size="sm" onClick={() => decide(row.id, "published")}>통과시키기</Button>
                                    <Button size="sm" variant="outline" onClick={() => setRejecting(row.id)}>거절하기</Button>
                                </>
                            )}
                        />
                        <details className="px-1 pb-3 text-[length:var(--ui-text-sm)]">
                            <summary className="cursor-pointer text-muted-foreground">{`업로드한 글 보기 · 파일 ${row.files.length}개`}</summary>
                            {row.files.map((file) => (
                                <div key={file.path} className="mt-2">
                                    <span className="font-mono text-[length:var(--ui-text-xs)]">{file.path}</span>
                                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted/40 px-3 py-2 font-mono text-[length:var(--ui-text-xs)]">{file.content}</pre>
                                </div>
                            ))}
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
