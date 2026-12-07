"use client";

import { Button } from "@os-playground/ui/components/button";
import { Hash, Lock } from "@os-playground/ui/icons";

import type { Visibility } from "@/lib/projectApi";

/**
 * 채널의 공개 범위 선택(12b). 팀 · 프로젝트를 만들 때 함께 선택하고, 기본은 공개다. 선택한 쪽이 누구에게 보이는지 한 줄로 알린다.
 *
 * ⚠ 만든 뒤에는 바꾸지 못한다. 공개와 비공개를 바꾸는 일은 아직 정하지 않았다(결정 노트의 「아직 정하지 않은 것」).
 */
const OPTIONS: ReadonlyArray<{ readonly value: Visibility; readonly label: string }> = [
    { value: "public", label: "공개" },
    { value: "private", label: "비공개" },
];

export const visibilityHint = (visibility: Visibility): string =>
    visibility === "public" ? "조직의 누구나 보고 들어올 수 있어요." : "초대받은 사람만 볼 수 있어요.";

export function VisibilityChoice({ value, onChange }: { readonly value: Visibility; readonly onChange: (value: Visibility) => void })
{
    return (
        <div className="flex flex-col gap-1.5">
            <div role="radiogroup" aria-label="공개 범위" className="grid grid-cols-2 rounded-md bg-muted p-1">
                {OPTIONS.map((option) =>
                {
                    const Mark = option.value === "public" ? Hash : Lock;

                    return (
                        <Button key={option.value} type="button" role="radio" aria-checked={value === option.value} variant={value === option.value ? "secondary" : "ghost"} onClick={() => onChange(option.value)}>
                            <Mark data-icon="inline-start" aria-hidden />{option.label}
                        </Button>
                    );
                })}
            </div>
            <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">{visibilityHint(value)}</p>
        </div>
    );
}
