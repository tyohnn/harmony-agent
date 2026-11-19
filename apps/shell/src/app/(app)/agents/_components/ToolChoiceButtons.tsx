"use client";

import { TOOL_CHOICES, type ToolChoice } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ChevronDown, CircleCheck, MessageCircleQuestion, MoreHorizontal, OctagonX, Zap } from "@os-playground/ui/icons";

import { Hint } from "@/components/form/InfoTip";

/**
 * 도구 권한의 네 단추(⚡ 자동 · ✓ 늘 허용 · ✋ 늘 묻기 · ⊗ 끄기)와 한 번에 바꾸는 메뉴. 고용한 에이전트의 「도구 권한」 탭이 도구마다 · 앱 통째로 쓴다(2026-11-18).
 *
 * ⚠ `allowed` 밖의 값은 누를 수 없다. 조직의 상한이 넘지 못하게 한 값이다(도메인의 `choicesWithin`).
 */
const ICONS: Readonly<Record<ToolChoice, typeof Zap>> = { auto: Zap, always_allow: CircleCheck, always_ask: MessageCircleQuestion, off: OctagonX };

/** 권한 아이콘에 다는 짧은 설명 */
const CHOICE_HINTS: Readonly<Record<ToolChoice, string>> = {
    auto: "정해진 기본 방식을 따라요.",
    always_allow: "묻지 않고 늘 실행해요.",
    always_ask: "실행하기 전에 늘 허락을 물어봐요.",
    off: "이 도구를 에이전트에게 주지 않아요.",
};

const ALL: ReadonlyArray<ToolChoice> = TOOL_CHOICES.map((choice) => choice.key);

export const choiceLabel = (choice: ToolChoice): string => TOOL_CHOICES.find((item) => item.key === choice)?.label ?? choice;

export function ChoiceButtons({ tool, value, allowed = ALL, disabled, onChange }: {
    readonly tool: string;
    readonly value: ToolChoice;
    readonly allowed?: ReadonlyArray<ToolChoice>;
    readonly disabled?: boolean;
    readonly onChange: (choice: ToolChoice) => void;
})
{
    return (
        <div role="radiogroup" aria-label={`${tool} 권한`} className="flex gap-0.5">
            {TOOL_CHOICES.map((choice) =>
            {
                const Icon = ICONS[choice.key];

                return (
                    <Hint key={choice.key} content={`${choice.label}: ${CHOICE_HINTS[choice.key]}`}>
                        <Button
                            type="button"
                            role="radio"
                            aria-checked={value === choice.key}
                            aria-label={choice.label}
                            variant={value === choice.key ? "secondary" : "ghost"}
                            size="icon-sm"
                            disabled={disabled === true || !allowed.includes(choice.key)}
                            onClick={() => onChange(choice.key)}
                        >
                            <Icon aria-hidden />
                        </Button>
                    </Hint>
                );
            })}
        </div>
    );
}

export function ChoiceMenu({ label, value, allowed = ALL, disabled, onChange }: {
    readonly label: string;
    readonly value: ToolChoice | "mixed";
    readonly allowed?: ReadonlyArray<ToolChoice>;
    readonly disabled?: boolean;
    readonly onChange: (choice: ToolChoice) => void;
})
{
    const Icon = value === "mixed" ? MoreHorizontal : ICONS[value];

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="secondary" size="sm" aria-label={label} disabled={disabled} />}>
                <Icon data-icon="inline-start" aria-hidden />
                {value === "mixed" ? "섞여 있음" : choiceLabel(value)}
                <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {TOOL_CHOICES.map((choice) =>
                {
                    const ItemIcon = ICONS[choice.key];

                    return <DropdownMenuItem key={choice.key} disabled={!allowed.includes(choice.key)} onClick={() => onChange(choice.key)}><ItemIcon aria-hidden />{choice.label}</DropdownMenuItem>;
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
