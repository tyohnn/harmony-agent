"use client";

import { useEffect, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Check, Copy } from "@os-playground/ui/icons";

/** 코드 블록의 복사 단추. 누르면 1.5초 동안 확인 표시가 선다 */
export function DocCopyButton({ text }: { readonly text: string })
{
    const [copied, setCopied] = useState(false);

    useEffect(() =>
    {
        if (!copied)
        {
            return;
        }

        const timer = setTimeout(() => setCopied(false), 1500);

        return () => clearTimeout(timer);
    }, [copied]);

    return (
        <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copied ? "복사했어요" : "코드 복사하기"}
            onClick={() =>
            {
                void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined);
            }}
        >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        </Button>
    );
}
