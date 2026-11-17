"use client";

import type { ReactElement, ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { Info } from "@os-playground/ui/icons";

/**
 * 짧은 설명을 가리키는 툴팁. `Hint` 는 이미 있는 요소(아이콘 버튼)에 설명을 달고, `InfoTip` 은 ⓘ 버튼을 새로 세운다.
 *
 * ⚠ `title=` 속성은 키보드와 터치에서 보이지 않는다. 설명이 필요한 곳은 이것을 쓴다. 설명은 한두 문장으로 짧게 적는다.
 */
export function Hint({ content, children }: { readonly content: ReactNode; readonly children: ReactElement })
{
    return (
        <Tooltip>
            <TooltipTrigger render={children} />
            <TooltipContent>{content}</TooltipContent>
        </Tooltip>
    );
}

export function InfoTip({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <Hint content={children}>
            <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={label}><Info aria-hidden /></Button>
        </Hint>
    );
}
