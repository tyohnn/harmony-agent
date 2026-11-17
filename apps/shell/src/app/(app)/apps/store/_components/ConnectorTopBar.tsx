"use client";

import { useState } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { ArrowLeft, Link as LinkIcon } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";

type CopyState = "idle" | "done" | "failed";

const COPY_LABELS: Readonly<Record<CopyState, string>> = { idle: "링크 복사", done: "복사했어요", failed: "복사하지 못했어요" };

/** 「← 커넥터」는 내 항목에서 왔어도 탐색으로 간다. 「링크 복사」는 지금 주소를 클립보드에 넣고 문구가 잠깐 바뀐다 */
export function ConnectorTopBar()
{
    const [copy, setCopy] = useState<CopyState>("idle");

    const copyLink = (): void =>
    {
        const settle = (next: CopyState): void =>
        {
            setCopy(next);
            window.setTimeout(() => setCopy("idle"), 2000);
        };

        // ⚠ 클립보드가 없거나 막힌 환경에서도 버튼을 숨기지 않고 실패를 알린다
        if (navigator.clipboard === undefined)
        {
            settle("failed");

            return;
        }

        navigator.clipboard.writeText(window.location.href).then(() => settle("done"), () => settle("failed"));
    };

    return (
        <div className="flex items-center justify-between gap-3">
            <Link href={paths.connectors()} data-slot="connector-back" className="flex w-fit items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />커넥터</Link>
            <Button type="button" variant="ghost" size="sm" aria-live="polite" onClick={copyLink}><LinkIcon data-icon="inline-start" aria-hidden />{COPY_LABELS[copy]}</Button>
        </div>
    );
}
