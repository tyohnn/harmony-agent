"use client";

import { useEffect, useState } from "react";

import type { SpaceScope } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";

import { readFile, resolveApproval } from "@/lib/driveApi";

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
    // ⚠ 소유자가 제안 전문만 읽다 놓치지 않게 그 파일에 지금 적힌 글을 곁에 보인다. 없던 파일이면 비어 있다
    const [now, setNow] = useState<string | null | undefined>(undefined);

    useEffect(() =>
    {
        void readFile(space, target).then((found) => setNow(found?.content ?? null));
    }, [space, target]);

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
            <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">지금 적힌 글</span>
                {now === undefined ? null : now === null ? <p className="text-sm text-muted-foreground">아직 없는 파일이에요. 받아들이면 새로 만들어져요.</p> : <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-sm">{now}</pre>}
            </div>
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
