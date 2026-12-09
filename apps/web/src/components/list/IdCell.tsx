"use client";

import { Button } from "@os-playground/ui/components/button";
import { toast } from "@os-playground/ui/components/toast";
import { Copy } from "@os-playground/ui/icons";

import { Hint } from "../form/InfoTip";
import { middleEllipsis } from "./filters";

/**
 * 번호 칸. 고정폭 글꼴이고 길면 가운데를 줄인다. 누르면 전체 번호를 복사하고 토스트로 알린다.
 *
 * ⚠ 줄 전체가 링크라서 복사 단추의 누름이 줄 이동으로 번지지 않게 막는다.
 */
export function IdCell({ id, max }: { readonly id: string; readonly max?: number })
{
    const copy = (): void =>
    {
        void Promise.resolve()
            .then(() => navigator.clipboard.writeText(id))
            .then(() => toast.add({ title: "번호를 복사했어요" }), () => toast.add({ title: "번호를 복사하지 못했어요", type: "error" }));
    };

    return (
        <Hint content={<span className="flex items-center gap-1.5"><span className="font-mono">{id}</span><Copy className="size-3" aria-hidden />복사</span>}>
            <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-auto px-1 font-mono text-[length:var(--ui-text-sm)] font-normal text-muted-foreground"
                aria-label={`번호 ${id} 복사`}
                onClick={(event) =>
                {
                    event.stopPropagation();
                    copy();
                }}
            >
                {middleEllipsis(id, max)}
            </Button>
        </Hint>
    );
}
