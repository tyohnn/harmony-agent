"use client";

import { useEffect, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@os-playground/ui/components/select";

import { listEnvironments, type EnvironmentRow } from "@/lib/environmentsApi";
import { initialEnvironment, NEW_ENVIRONMENT, pickableEnvironments } from "@/lib/environmentPicker";

import { EnvironmentDialog } from "./EnvironmentDialog";

/**
 * 환경 고르개(2026-11-11). 환경은 표로 모아 보지 않고 여기서 고른다: 보관하지 않은 환경의 목록 · 맨 끝의 「새 환경 추가」 · 옆의 「편집」.
 * 「새 환경 추가」와 「편집」은 같은 대화 상자(`EnvironmentDialog`)를 연다. 새로 만든 환경은 곧장 골라진다.
 *
 * ⚠ 값이 비어 있으면 목록이 온 뒤 기본 환경을 고른다(`initialEnvironment`). 값이 있으면 보관한 환경이라도 그대로 두고 「(보관됨)」으로 세운다.
 *    보관한 뒤 어떻게 할지는 부른 쪽이 정한다(`onArchived`). 배포 만들기는 값을 비워 기본 환경으로 돌아가고, 배포 카드는 그대로 둔다.
 */
export function EnvironmentPicker({ value, onValueChange, onArchived, label = "환경", disabled = false }: {
    readonly value: string;
    readonly onValueChange: (id: string) => void;
    readonly onArchived?: (environment: EnvironmentRow) => void;
    readonly label?: string;
    readonly disabled?: boolean;
})
{
    const [rows, setRows] = useState<ReadonlyArray<EnvironmentRow> | undefined>(undefined);
    const [dialog, setDialog] = useState<{ readonly id?: string } | null>(null);

    useEffect(() =>
    {
        void listEnvironments().then((listed) => setRows(listed ?? []));
    }, []);

    const usable = pickableEnvironments(rows ?? [], value);

    useEffect(() =>
    {
        const initial = rows === undefined ? undefined : initialEnvironment(rows, value);

        if (initial !== undefined)
        {
            onValueChange(initial);
        }
    }, [rows, value, onValueChange]);

    const items = [...usable.map((row) => ({ value: row.id, label: row.name })), { value: NEW_ENVIRONMENT, label: "새 환경 추가" }];

    return (
        <div className="flex items-center gap-2">
            <Select
                items={items}
                value={value === "" ? null : value}
                onValueChange={(next) =>
                {
                    if (next === NEW_ENVIRONMENT)
                    {
                        setDialog({});

                        return;
                    }

                    if (typeof next === "string")
                    {
                        onValueChange(next);
                    }
                }}
            >
                <SelectTrigger aria-label={label} className="min-w-48" disabled={disabled || rows === undefined}>
                    <SelectValue placeholder={rows === undefined ? "환경을 읽는 중이에요" : "환경 고르기"} />
                </SelectTrigger>
                <SelectContent>
                    {usable.map((row) => <SelectItem key={row.id} value={row.id}>{row.archivedAt !== undefined ? `${row.name} (보관됨)` : row.isDefault ? `${row.name} (기본)` : row.name}</SelectItem>)}
                    <SelectSeparator />
                    <SelectItem value={NEW_ENVIRONMENT}>새 환경 추가</SelectItem>
                </SelectContent>
            </Select>
            <Button type="button" variant="outline" disabled={disabled || value === ""} onClick={() => setDialog({ id: value })}>편집</Button>
            <EnvironmentDialog
                open={dialog !== null}
                onOpenChange={(open) => setDialog(open ? dialog : null)}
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
        </div>
    );
}
