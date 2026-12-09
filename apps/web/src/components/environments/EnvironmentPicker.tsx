"use client";

import { useEffect, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxSeparator } from "@os-playground/ui/components/combobox";
import { Pencil, Plus } from "@os-playground/ui/icons";

import type { EnvironmentRow } from "@/lib/environmentsApi";
import { environmentLabel, initialEnvironment, pickableEnvironments } from "@/lib/environmentPicker";

import { EnvironmentDialog } from "./EnvironmentDialog";

/**
 * 환경 선택기(2026-11-11). 환경은 표로 모아 보지 않고 여기서 선택한다: 이름으로 걸러 선택하는 콤보박스 · 줄마다 호버하면 오른쪽에 서는 「편집」 ·
 * 목록 아래의 「새 환경 추가」. 「편집」과 「새 환경 추가」는 같은 대화 상자(`EnvironmentDialog`)를 연다. 새로 만든 환경은 곧장 선택된다.
 *
 * ⚠ 「편집」은 마우스로는 줄을 호버하거나 키보드로 그 줄에 갈 때만 서고, 터치 화면(`pointer-coarse`)에서는 늘 선다.
 * ⚠ 「편집」은 줄 안의 단추라 누르면 그 줄을 선택하지 않고 대화 상자만 연다(이벤트를 줄로 올려 보내지 않는다). 목록은 닫는다.
 * ⚠ 목록은 호출한 쪽이 넘긴다(처음 그릴 값은 서버가 읽는다, `.claude/rules/data-fetching.md`). 선택기는 창구를 읽지 않는다.
 * ⚠ 값이 비어 있으면 기본 환경을 선택한다(`initialEnvironment`). 값이 있으면 보관한 환경이라도 그대로 두고 「(보관됨)」으로 세운다.
 *    보관한 뒤 어떻게 할지는 호출한 쪽이 정한다(`onArchived`). 에이전트 고용하기는 값을 비워 기본 환경으로 돌아가고, 고용한 에이전트 카드는 그대로 둔다.
 */
interface Swallowable
{
    readonly stopPropagation: () => void;
    readonly preventDefault: () => void;
}

const swallow = (event: Swallowable): void =>
{
    event.stopPropagation();
    event.preventDefault();
};

export function EnvironmentPicker({ environments, value, onValueChange, onArchived, label = "환경", disabled = false }: {
    /** 조직의 환경 목록. 처음 그릴 값은 서버가 읽어 넘긴다(`agents/_lib/loadAgents.ts` 의 `loadEnvironmentList`) */
    readonly environments: ReadonlyArray<EnvironmentRow>;
    readonly value: string;
    readonly onValueChange: (id: string) => void;
    readonly onArchived?: (environment: EnvironmentRow) => void;
    readonly label?: string;
    readonly disabled?: boolean;
})
{
    // 대화 상자에서 만들거나 고치거나 보관한 환경. 받은 목록 위에 덮어 바로 보이고, 서버가 다시 그리면 받은 목록이 따라온다
    const [touched, setTouched] = useState<ReadonlyArray<EnvironmentRow>>([]);
    const [open, setOpen] = useState(false);
    const [dialog, setDialog] = useState<{ readonly id?: string } | null>(null);

    const rows = [
        ...environments.map((row) => touched.find((changed) => changed.id === row.id) ?? row),
        ...touched.filter((changed) => !environments.some((row) => row.id === changed.id)),
    ];
    const usable = pickableEnvironments(rows, value);
    const byId = new Map(usable.map((row) => [row.id, row]));

    useEffect(() =>
    {
        const initial = initialEnvironment(environments, value);

        if (initial !== undefined)
        {
            onValueChange(initial);
        }
    }, [environments, value, onValueChange]);

    const edit = (id?: string): void =>
    {
        setOpen(false);
        setDialog(id === undefined ? {} : { id });
    };

    const labelOf = (id: string): string =>
    {
        const row = byId.get(id);

        return row === undefined ? "" : environmentLabel(row);
    };

    const off = disabled;

    return (
        <>
            <Combobox
                items={usable.map((row) => row.id)}
                value={value === "" ? null : value}
                open={open}
                onOpenChange={setOpen}
                itemToStringLabel={labelOf}
                onValueChange={(next) =>
                {
                    if (typeof next === "string")
                    {
                        onValueChange(next);
                    }
                }}
                disabled={off}
            >
                <ComboboxInput aria-label={label} className="min-w-56" placeholder="환경 찾기" disabled={off} />
                <ComboboxContent>
                    <ComboboxEmpty>맞는 환경이 없어요.</ComboboxEmpty>
                    <ComboboxList>
                        {(id: string) => (
                            <ComboboxItem key={id} value={id} className="group/environment gap-2">
                                <span className="min-w-0 flex-1 truncate">{labelOf(id)}</span>
                                {byId.get(id)?.archivedAt === undefined
                                    ? (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-xs"
                                            aria-label={`${byId.get(id)?.name ?? ""} 편집`}
                                            className="opacity-0 group-hover/environment:opacity-100 group-data-highlighted/environment:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                                            onPointerDown={swallow}
                                            onMouseDown={swallow}
                                            onPointerUp={swallow}
                                            onClick={(event) =>
                                            {
                                                swallow(event);
                                                edit(id);
                                            }}
                                        >
                                            <Pencil aria-hidden />
                                        </Button>
                                    )
                                    : null}
                            </ComboboxItem>
                        )}
                    </ComboboxList>
                    <ComboboxSeparator />
                    <Button type="button" variant="ghost" className="w-full justify-start" onClick={() => edit()}><Plus data-icon="inline-start" aria-hidden />새 환경 추가</Button>
                </ComboboxContent>
            </Combobox>
            <EnvironmentDialog
                open={dialog !== null}
                onOpenChange={(next) => setDialog(next ? dialog : null)}
                {...(dialog?.id === undefined ? {} : { environmentId: dialog.id })}
                onSaved={(saved) =>
                {
                    setTouched((current) => [...current.filter((row) => row.id !== saved.id), saved]);
                    onValueChange(saved.id);
                }}
                onArchived={(archived) =>
                {
                    setTouched((current) => [...current.filter((row) => row.id !== archived.id), archived]);
                    onArchived?.(archived);
                }}
            />
        </>
    );
}
