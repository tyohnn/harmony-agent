"use client";

import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@os-playground/ui/components/combobox";

import { madeBy } from "@/lib/agentMarket";
import { choiceValue, type DeployChoice } from "@/lib/deployChoice";

import { AgentAvatar } from "./AgentAvatar";

/**
 * 고용할 에이전트 선택기(2026-11-11). 이름으로 걸러 선택하는 콤보박스이고, 줄마다 얼굴과 이름, 마켓의 에이전트면 올린 쪽의 이름이 선다(2026-11-23).
 * 에이전트 고용하기(내 에이전트만)와 「에이전트 고용하기」 대화 상자(내 에이전트와 마켓의 에이전트)가 쓴다. 환경 선택기와 같은 모양이다.
 *
 * ⚠ 값은 `choiceValue`(`agent:<번호>` · `market:<번호>`)다. 내 에이전트와 마켓 게시본의 번호가 겹치지 않는다. 마켓의 줄은 올린 쪽의 이름을 단다.
 */
export function AgentPicker({ choices, value, onValueChange, label, disabled = false }: {
    readonly choices: ReadonlyArray<DeployChoice>;
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    readonly label: string;
    readonly disabled?: boolean;
})
{
    const byValue = new Map(choices.map((choice) => [choiceValue(choice), choice]));

    return (
        <Combobox
            items={choices.map(choiceValue)}
            value={value === "" ? null : value}
            itemToStringLabel={(item: string) => byValue.get(item)?.name ?? ""}
            onValueChange={(next) =>
            {
                if (typeof next === "string")
                {
                    onValueChange(next);
                }
            }}
            disabled={disabled}
        >
            <ComboboxInput aria-label={label} className="min-w-56" placeholder="에이전트 찾기" disabled={disabled} />
            <ComboboxContent>
                <ComboboxEmpty>맞는 에이전트가 없어요.</ComboboxEmpty>
                <ComboboxList>
                    {(item: string) =>
                    {
                        const choice = byValue.get(item);

                        return (
                            <ComboboxItem key={item} value={item} className="gap-2">
                                <AgentAvatar name={choice?.name ?? ""} size={20} />
                                <span className="min-w-0 flex-1 truncate">{choice?.name}</span>
                                {choice?.kind === "market" ? <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{madeBy(choice.publisherName)}</span> : null}
                            </ComboboxItem>
                        );
                    }}
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
}
