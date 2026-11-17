"use client";

import { useId, useState, useTransition } from "react";

import type { ContestChoice, ContestedClaim, SpaceScope } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Label } from "@os-playground/ui/components/label";
import { Textarea } from "@os-playground/ui/components/textarea";

import { resolveContestAction } from "@/app/(app)/_lib/driveActions";
import { readFile } from "@/lib/driveApi";

/**
 * 메모리 파일의 충돌 하나(2026-11-06). 정리기가 새로 배운 것과 파일에 적힌 것이 맞지 않으면 고치지 않고 두 주장을 남긴다. 사람이 「새 내용으로 바꾸기」 ·
 * 「지금대로 두기」 · 「직접 고치기」 가운데 하나를 선택한다.
 *
 * ⚠ 직접 고치기는 새 주장을 받아들인 버전(정리기가 둔 제안)을 처음 텍스트로 채운다. 그 버전을 고쳐 저장하면 새 버전이 된다.
 * ⚠ 선택하는 판정은 커널이 한다(Server Action 이 창구를 호출하고 끝나면 서버가 메모리를 다시 그린다). 읽기만 하는 사람이 선택하면 거절 문구가 선다.
 */
export function MemoryContest({ space, path, claim, onResolved }: { readonly space: SpaceScope; readonly path: string; readonly claim: ContestedClaim; readonly onResolved: () => void })
{
    const [manual, setManual] = useState<string | undefined>(undefined);
    const [busy, setBusy] = useState(false);
    const [choosing, startChoosing] = useTransition();
    const [error, setError] = useState<string | undefined>(undefined);
    const textId = useId();

    const choose = (choice: ContestChoice, text?: string): void =>
    {
        startChoosing(async () =>
        {
            setError(undefined);

            const sent = await resolveContestAction(space, { path, contest: claim.id, choice, ...(text === undefined ? {} : { text }) });

            if (sent.ok)
            {
                onResolved();

                return;
            }

            setError(sent.error);
        });
    };

    const editByHand = (): void =>
    {
        setBusy(true);
        setError(undefined);
        void readFile(space, claim.proposal).then((found) =>
        {
            setBusy(false);

            if (found?.content === undefined || found.content === null)
            {
                setError("새 내용을 불러오지 못했어요. 메모리를 다시 열어 주세요.");

                return;
            }

            setManual(found.content);
        });
    };

    return (
        <section aria-label="충돌한 내용" className="flex flex-col gap-3 rounded-md border border-warning/40 bg-warning-soft/40 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">새로 알게 된 것</span>
                    <p className="text-sm">{claim.claim}</p>
                </div>
                <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">지금 적힌 것</span>
                    <p className="text-sm">{claim.existing}</p>
                </div>
            </div>
            {manual === undefined ? (
                <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={busy || choosing} onClick={() => choose("new")}>새 내용으로 바꾸기</Button>
                    <Button size="sm" variant="outline" disabled={busy || choosing} onClick={() => choose("old")}>지금대로 두기</Button>
                    <Button size="sm" variant="ghost" disabled={busy || choosing} onClick={editByHand}>직접 고치기</Button>
                </div>
            ) : (
                <div className="flex flex-col gap-2">
                    <Label htmlFor={textId}>고칠 내용</Label>
                    <Textarea id={textId} rows={10} value={manual} onChange={(event) => setManual(event.target.value)} />
                    <div className="flex gap-2">
                        <Button size="sm" disabled={busy || choosing || manual.trim() === ""} onClick={() => choose("manual", manual)}>저장하기</Button>
                        <Button size="sm" variant="ghost" disabled={busy || choosing} onClick={() => setManual(undefined)}>닫기</Button>
                    </div>
                </div>
            )}
            {error === undefined ? null : <p role="alert" className="text-sm text-destructive">{error}</p>}
        </section>
    );
}
