"use client";

import { useState } from "react";

import type { SpaceScope } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";

import { resolveApproval } from "@/lib/driveApi";

/**
 * 에이전트 공간에 쓰려던 정리의 제안(2026-11-06). 정리기는 에이전트 공간에 바로 쓰지 않고 쓸 글을 제안으로 두는데, 조직 소유자가 「받아들이기」를 누르면
 * 그 글이 `target` 파일의 새 판이 되고 「거절하기」를 누르면 제안만 사라진다.
 *
 * ⚠ 소유자가 아니면(`readOnly`) 단추 없이 글만 서고, 눌러도 창구가 거절한다. 판정은 커널이 한다.
 */
export function MemoryApproval({ space, path, target, readOnly, onResolved }: {
    readonly space: SpaceScope;
    readonly path: string;
    readonly target: string;
    readonly readOnly: boolean;
    readonly onResolved: () => void;
})
{
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | undefined>(undefined);

    const choose = (choice: "approve" | "reject"): void =>
    {
        setBusy(true);
        setError(undefined);
        void resolveApproval(space, { path, choice }).then((sent) =>
        {
            setBusy(false);

            if (sent.ok)
            {
                onResolved();

                return;
            }

            setError(sent.error);
        });
    };

    return (
        <section aria-label="승인을 기다리는 메모리" className="flex flex-col gap-3 rounded-md border border-warning/40 bg-warning-soft/40 p-4">
            <p className="text-sm">
                정리기가 <code>{target}</code>에 적자고 제안한 글이에요. 받아들이면 에이전트의 모든 대화에 실려요.
                {readOnly ? " 조직 소유자가 받아들이거나 거절할 수 있어요." : ""}
            </p>
            {readOnly
                ? null
                : (
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" disabled={busy} onClick={() => choose("approve")}>받아들이기</Button>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => choose("reject")}>거절하기</Button>
                    </div>
                )}
            {error === undefined ? null : <p role="alert" className="text-sm text-destructive">{error}</p>}
        </section>
    );
}
