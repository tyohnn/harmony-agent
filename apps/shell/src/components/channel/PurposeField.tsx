"use client";

import { useId, useState, useTransition } from "react";

import { PURPOSE_LIMIT } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Label } from "@os-playground/ui/components/label";
import { Textarea } from "@os-playground/ui/components/textarea";

import { saveChannelPurposeAction } from "@/app/(app)/_lib/channelActions";
import type { ChannelPurpose } from "@/lib/teamsApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 채널의 목적(2026-11-06). 걷은 캔버스의 자리를 맡는 짧은 글이고, 에이전트가 채널의 브리핑에서 읽는다.
 *
 * - `PurposeInput`: 팀 · 프로젝트를 만들 때 함께 적는 칸. 비워도 된다.
 * - `PurposeField`: 팀 정보 · 프로젝트 설정에서 고치는 칸. 목적은 창을 연 주소를 보고 서버가 읽어 넘긴다(`(app)/_lib/loadChannelDialogs.ts`).
 *   그 채널의 구성원(과 조직의 소유자)만 고치고, 나머지에게는 글만 선다. 저장은 Server Action 이고 끝나면 서버가 창을 다시 그린다.
 *
 * ⚠ 200자를 넘겨 적지 못하게 칸이 막는다. 서버도 같은 상한으로 거절한다.
 */
const count = (text: string): number => [...text].length;

export function PurposeInput({ value, onChange }: { readonly value: string; readonly onChange: (value: string) => void })
{
    const id = useId();

    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>목적 (선택)</Label>
            <Textarea id={id} rows={2} maxLength={PURPOSE_LIMIT} placeholder="예: 20대 캠퍼에게 가을 캠핑을 알려요" value={value} onChange={(event) => onChange(event.target.value)} />
        </div>
    );
}

export function PurposeField({ kind, id, purpose }: {
    readonly kind: "team" | "project";
    readonly id: string;
    /** 서버가 읽은 목적. 읽지 못했으면 칸을 세우지 않는다 */
    readonly purpose: ChannelPurpose | undefined;
})
{
    const fieldId = useId();
    const [draft, setDraft] = useState(purpose?.purpose ?? "");
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();

    if (purpose === undefined)
    {
        return null;
    }

    if (!purpose.editable)
    {
        return (
            <section aria-label="목적" className="flex flex-col gap-1">
                <h3 className="text-[length:var(--ui-text-sm)] font-medium">목적</h3>
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{purpose.purpose === "" ? "아직 목적이 없어요." : purpose.purpose}</p>
            </section>
        );
    }

    return (
        <form
            aria-label="목적"
            className="flex flex-col gap-1.5"
            onSubmit={(event) =>
            {
                event.preventDefault();
                setError(null);
                startSaving(async () =>
                {
                    const sent = await saveChannelPurposeAction(kind, id, draft);

                    if (!sent.ok)
                    {
                        setError(sent.error);

                        return;
                    }

                    setDraft(sent.value.purpose);
                });
            }}
        >
            <Label htmlFor={fieldId}>목적</Label>
            <Textarea id={fieldId} rows={2} maxLength={PURPOSE_LIMIT} placeholder="예: 20대 캠퍼에게 가을 캠핑을 알려요" value={draft} onChange={(event) => setDraft(event.target.value)} />
            <div className="flex items-center gap-3">
                <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{count(draft)}/{PURPOSE_LIMIT}</span>
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <Button type="submit" size="sm" variant="outline" className="ml-auto" disabled={saving || draft.trim() === purpose.purpose}>목적 저장</Button>
            </div>
        </form>
    );
}
