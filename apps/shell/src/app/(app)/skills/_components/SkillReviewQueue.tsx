"use client";

import { useCallback, useEffect, useState } from "react";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";

import { Row, SkillTile } from "./SkillsScreen";

/**
 * 심사 대기(2026-11-10). 조직이 스토어에 올린 독립 스킬을 심사자가 보고 게시하거나 거절한다. 심사자가 아니면 창구가 403 이라 아무것도 서지 않는다.
 *
 * ⚠ 줄마다 올린 판의 글(`SKILL.md` 등)을 펴서 읽을 수 있다. 거절에는 까닭을 적어야 하고, 올린 조직은 그 까닭을 본다.
 */
const Queue = Schema.Array(Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.String,
    categories: Schema.Array(Schema.String),
    files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
}));

export function SkillReviewQueue()
{
    const [rows, setRows] = useState<typeof Queue.Type | undefined>(undefined);
    const [rejecting, setRejecting] = useState<string | null>(null);
    const [reason, setReason] = useState("");
    const [error, setError] = useState<string | null>(null);

    const load = useCallback((): void =>
    {
        void read(Queue, paths.skillReviewApi()).then(setRows);
    }, []);

    useEffect(load, [load]);

    const decide = (id: string, status: "published" | "rejected", why?: string): void =>
    {
        setError(null);
        void send(Schema.Unknown, paths.skillReviewDecisionApi(id), json("POST", { status, ...(why === undefined ? {} : { reason: why }) })).then((sent) =>
        {
            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setRejecting(null);
            setReason("");
            load();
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
                                    <Button size="sm" onClick={() => decide(row.id, "published")}>게시</Button>
                                    <Button size="sm" variant="outline" onClick={() => setRejecting(row.id)}>거절</Button>
                                </>
                            )}
                        />
                        <details className="px-1 pb-3 text-[length:var(--ui-text-sm)]">
                            <summary className="cursor-pointer text-muted-foreground">{`올린 글 보기 · 파일 ${row.files.length}개`}</summary>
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
                    <DialogHeader><DialogTitle>거절하는 까닭</DialogTitle></DialogHeader>
                    <Textarea aria-label="거절하는 까닭" rows={4} value={reason} placeholder="올린 조직이 고칠 수 있게 적어 주세요." onChange={(event) => setReason(event.target.value)} />
                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setRejecting(null)}>닫기</Button>
                        <Button variant="destructive" disabled={reason.trim() === "" || rejecting === null} onClick={() => { if (rejecting !== null) { decide(rejecting, "rejected", reason.trim()); } }}>거절하기</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
