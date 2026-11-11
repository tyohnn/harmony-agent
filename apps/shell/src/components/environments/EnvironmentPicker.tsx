"use client";

import { useEffect, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxSeparator } from "@os-playground/ui/components/combobox";
import { Pencil, Plus } from "@os-playground/ui/icons";

import { listEnvironments, type EnvironmentRow } from "@/lib/environmentsApi";
import { environmentLabel, initialEnvironment, pickableEnvironments } from "@/lib/environmentPicker";

import { EnvironmentDialog } from "./EnvironmentDialog";

/**
 * 환경 고르개(2026-11-11). 환경은 표로 모아 보지 않고 여기서 고른다: 이름으로 걸러 고르는 콤보박스 · 줄마다 호버하면 오른쪽에 서는 「편집」 ·
 * 목록 아래의 「새 환경 추가」. 「편집」과 「새 환경 추가」는 같은 대화 상자(`EnvironmentDialog`)를 연다. 새로 만든 환경은 곧장 골라진다.
 *
 * ⚠ 「편집」은 마우스로는 줄을 호버하거나 키보드로 그 줄에 갈 때만 서고, 터치 화면(`pointer-coarse`)에서는 늘 선다.
 * ⚠ 「편집」은 줄 안의 단추라 누르면 그 줄을 고르지 않고 대화 상자만 연다(사건을 줄로 올려 보내지 않는다). 목록은 닫는다.
 * ⚠ 값이 비어 있으면 목록이 온 뒤 기본 환경을 고른다(`initialEnvironment`). 값이 있으면 보관한 환경이라도 그대로 두고 「(보관됨)」으로 세운다.
 *    보관한 뒤 어떻게 할지는 부른 쪽이 정한다(`onArchived`). 배포 만들기는 값을 비워 기본 환경으로 돌아가고, 배포 카드는 그대로 둔다.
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

export function EnvironmentPicker({ value, onValueChange, onArchived, label = "환경", disabled = false }: {
    readonly value: string;
    readonly onValueChange: (id: string) => void;
    readonly onArchived?: (environment: EnvironmentRow) => void;
    readonly label?: string;
    readonly disabled?: boolean;
})
{
    const [rows, setRows] = useState<ReadonlyArray<EnvironmentRow> | undefined>(undefined);
    const [open, setOpen] = useState(false);
    const [dialog, setDialog] = useState<{ readonly id?: string } | null>(null);

    useEffect(() =>
    {
        void listEnvironments().then((listed) => setRows(listed ?? []));
    }, []);

    const usable = pickableEnvironments(rows ?? [], value);
    const byId = new Map(usable.map((row) => [row.id, row]));

    useEffect(() =>
    {
        const initial = rows === undefined ? undefined : initialEnvironment(rows, value);

        if (initial !== undefined)
        {
            onValueChange(initial);
        }
    }, [rows, value, onValueChange]);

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

    const off = disabled || rows === undefined;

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
                <ComboboxInput aria-label={label} className="min-w-56" placeholder={rows === undefined ? "환경을 읽는 중이에요" : "환경 찾기"} disabled={off} />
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
                    setRows((current) => [...(current ?? []).filter((row) => row.id !== saved.id), saved]);
                    onValueChange(saved.id);
                }}
                onArchived={(archived) =>
                {
                    setRows((current) => (current ?? []).map((row) => (row.id === archived.id ? archived : row)));
                    onArchived?.(archived);
                }}
            />
        </>
    );
}
