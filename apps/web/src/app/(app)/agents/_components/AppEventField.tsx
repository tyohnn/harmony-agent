"use client";

import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { eventChoice, type AppEventList } from "@/lib/appEvents";
import type { Sent } from "@/lib/request";

/**
 * 앱 이벤트 트리거의 이벤트 이름 칸(2026-11-18). 고른 앱의 이벤트 목록(`listed`)이 있으면 선택 칸으로 고르고, 읽는 중이면 꺼진 선택 칸이며,
 * 못 읽었거나 비었으면 이름을 직접 적고 그 이유를 한 줄 보인다. 에이전트 실행 권한이 없는 앱이면 선택 칸 아래에 그 알림을 한 줄 둔다
 * (규칙은 `lib/appEvents.ts` 의 `eventChoice`).
 */
export function AppEventField({ listed, value, onChange }: { readonly listed: Sent<AppEventList> | undefined; readonly value: string; readonly onChange: (event: string) => void })
{
    const choice = eventChoice(listed, value);

    if (choice.kind === "type")
    {
        return (
            <div className="flex flex-1 flex-col gap-1">
                <Input aria-label="이벤트 이름" className="font-mono" placeholder="예: card.added" value={value} onChange={(event) => onChange(event.target.value)} />
                <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{choice.note}</span>
            </div>
        );
    }

    const select = (
        <NativeSelect aria-label="이벤트" className="flex-1" disabled={choice.kind === "loading"} value={value} onChange={(event) => onChange(event.target.value)}>
            {choice.kind === "loading"
                ? <NativeSelectOption value={value}>이벤트를 읽는 중이에요</NativeSelectOption>
                : (
                    <>
                        {value === "" ? <NativeSelectOption value="" disabled>이벤트를 골라 주세요</NativeSelectOption> : null}
                        {choice.options.map((option) => <NativeSelectOption key={option.name} value={option.name}>{option.label}</NativeSelectOption>)}
                    </>
                )}
        </NativeSelect>
    );

    if (choice.kind === "pick" && choice.notice !== undefined)
    {
        return (
            <div className="flex flex-1 flex-col gap-1">
                {select}
                <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{choice.notice}</span>
            </div>
        );
    }

    return select;
}
