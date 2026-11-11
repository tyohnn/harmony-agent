"use client";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { Plus, X } from "@os-playground/ui/icons";

import { METADATA_LIMIT } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import type { MetadataFormIssues, MetadataRow } from "@/lib/environmentsMetadata";

/**
 * 환경의 메타데이터 줄. Console 의 「Metadata」를 따른다: 「+ 추가」로 열쇠와 값 한 줄을 더하고 줄마다 뺀다. 에이전트에게 보이지 않는
 * 사람의 기록이다.
 *
 * ⚠ 줄의 고칠 곳은 부른 쪽이 준다(`issues`). 열쇠가 비었거나 겹쳤거나 모양이 틀린 줄은 그 줄 아래에 붉은 글로 선다.
 * ⚠ 줄 수의 한도(16개)에 닿으면 「추가」를 끈다.
 */
export function MetadataFields({ rows, issues, onChange }: {
    readonly rows: ReadonlyArray<MetadataRow>;
    readonly issues: MetadataFormIssues;
    readonly onChange: (rows: ReadonlyArray<MetadataRow>) => void;
})
{
    const edit = (index: number, patch: Partial<MetadataRow>): void => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

    return (
        <div className="flex flex-col gap-3">
            {rows.map((row, index) =>
            {
                const error = issues.rows.get(index);
                const errorId = `environment-metadata-${index}-error`;
                const number = index + 1;

                return (
                    <div key={index} className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                            <Input aria-label={`메타데이터 열쇠 ${number}`} className="font-mono" placeholder="열쇠" value={row.key} onChange={(event) => edit(index, { key: event.target.value })} {...invalidProps(errorId, error)} />
                            <Input aria-label={`메타데이터 값 ${number}`} placeholder="값" value={row.value} onChange={(event) => edit(index, { value: event.target.value })} />
                            <Button type="button" variant="ghost" size="icon" aria-label={`메타데이터 ${number} 빼기`} onClick={() => onChange(rows.filter((_, at) => at !== index))}><X aria-hidden /></Button>
                        </div>
                        {error === undefined ? null : <FieldError id={errorId}>{error}</FieldError>}
                    </div>
                );
            })}
            {rows.length === 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">적은 메타데이터가 없어요.</p> : null}
            {issues.total === undefined ? null : <FieldError id="environment-metadata-total-error">{issues.total}</FieldError>}
            <Button type="button" variant="ghost" className="w-fit" disabled={rows.length >= METADATA_LIMIT} onClick={() => onChange([...rows, { key: "", value: "" }])}><Plus data-icon="inline-start" aria-hidden />메타데이터 추가</Button>
        </div>
    );
}
