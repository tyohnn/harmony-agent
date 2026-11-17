"use client";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { Plus, X } from "@os-playground/ui/icons";

import { DEFAULT_SECRET_HEADER, SECRETS_LIMIT } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { issueText } from "@/lib/environments";
import type { EnvVarRow, NetworkSecretRow } from "@/lib/environmentsSecrets";

import type { Issues } from "./EnvironmentFields";

/**
 * 환경의 비밀 두 단락(2026-11-08). Claude 앱 Code 탭의 클라우드 환경처럼 비밀은 환경에 붙는다. 다른 계정을 쓰려면 환경을 하나 더 만든다.
 *
 * ⚠ **저장한 값은 다시 보이지 않는다.** 저장한 줄의 값 칸은 비어 있고 「저장한 값을 그대로 둬요」가 자리 표시자로 선다. 새로 적으면 바꾼다.
 * ⚠ 값 칸은 `type="password"` 다. 창구가 값을 돌려주지 않으니 양식도 적는 동안 가린다.
 * ⚠ 줄의 고칠 곳은 서버가 `secrets.env_vars.<턴>` · `secrets.network.<턴>` 로 돌려준다.
 */
const SAVED_HINT = "저장한 값을 그대로 둬요";

const rowIssue = (issues: Issues, prefix: string, index: number): string | undefined =>
{
    const found = issues.find((issue) => issue.at === `${prefix}.${index}`);

    return found === undefined ? undefined : issueText(found);
};

const totalIssue = (issues: Issues, prefix: string): string | undefined =>
{
    const found = issues.find((issue) => issue.at === prefix);

    return found === undefined ? undefined : issueText(found);
};

export function EnvVarFields({ rows, issues, onChange }: { readonly rows: ReadonlyArray<EnvVarRow>; readonly issues: Issues; readonly onChange: (rows: ReadonlyArray<EnvVarRow>) => void })
{
    const edit = (index: number, patch: Partial<EnvVarRow>): void => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
    const total = totalIssue(issues, "secrets.env_vars");

    return (
        <div className="flex flex-col gap-3">
            {rows.map((row, index) =>
            {
                const error = rowIssue(issues, "secrets.env_vars", index);
                const errorId = `environment-env-${index}-error`;
                const number = index + 1;

                return (
                    <div key={index} className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                            <Input aria-label={`환경 변수 이름 ${number}`} className="font-mono" placeholder="예: MY_API_KEY" value={row.name} onChange={(event) => edit(index, { name: event.target.value })} {...invalidProps(errorId, error)} />
                            <Input aria-label={`환경 변수 값 ${number}`} type="password" autoComplete="off" placeholder={row.saved ? SAVED_HINT : undefined} value={row.value} onChange={(event) => edit(index, { value: event.target.value })} />
                            <Button type="button" variant="ghost" size="icon" aria-label={`환경 변수 ${number} 제거`} onClick={() => onChange(rows.filter((_, at) => at !== index))}><X aria-hidden /></Button>
                        </div>
                        {error === undefined ? null : <FieldError id={errorId}>{error}</FieldError>}
                    </div>
                );
            })}
            {rows.length === 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">적은 환경 변수가 없어요.</p> : null}
            {total === undefined ? null : <FieldError id="environment-env-total-error">{total}</FieldError>}
            <Button type="button" variant="ghost" className="w-fit" disabled={rows.length >= SECRETS_LIMIT} onClick={() => onChange([...rows, { name: "", value: "", saved: false }])}><Plus data-icon="inline-start" aria-hidden />환경 변수 추가</Button>
        </div>
    );
}

export function NetworkSecretFields({ rows, issues, onChange }: { readonly rows: ReadonlyArray<NetworkSecretRow>; readonly issues: Issues; readonly onChange: (rows: ReadonlyArray<NetworkSecretRow>) => void })
{
    const edit = (index: number, patch: Partial<NetworkSecretRow>): void => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
    const total = totalIssue(issues, "secrets.network");

    return (
        <div className="flex flex-col gap-3">
            {rows.map((row, index) =>
            {
                const error = rowIssue(issues, "secrets.network", index);
                const errorId = `environment-network-secret-${index}-error`;
                const number = index + 1;

                return (
                    <div key={index} className="flex flex-col gap-1.5">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,3fr)_auto]">
                            <Input aria-label={`네트워크 시크릿 호스트 ${number}`} className="font-mono" placeholder="예: api.example.com" value={row.host} onChange={(event) => edit(index, { host: event.target.value })} {...invalidProps(errorId, error)} />
                            <Input aria-label={`네트워크 시크릿 헤더 ${number}`} className="font-mono" placeholder={DEFAULT_SECRET_HEADER} value={row.header} onChange={(event) => edit(index, { header: event.target.value })} />
                            <Input aria-label={`네트워크 시크릿 값 ${number}`} type="password" autoComplete="off" placeholder={row.saved ? SAVED_HINT : "예: Bearer sk-…"} value={row.value} onChange={(event) => edit(index, { value: event.target.value })} />
                            <Button type="button" variant="ghost" size="icon" aria-label={`네트워크 시크릿 ${number} 제거`} onClick={() => onChange(rows.filter((_, at) => at !== index))}><X aria-hidden /></Button>
                        </div>
                        {error === undefined ? null : <FieldError id={errorId}>{error}</FieldError>}
                    </div>
                );
            })}
            {rows.length === 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">적은 네트워크 시크릿이 없어요.</p> : null}
            {total === undefined ? null : <FieldError id="environment-network-secret-total-error">{total}</FieldError>}
            <Button type="button" variant="ghost" className="w-fit" disabled={rows.length >= SECRETS_LIMIT} onClick={() => onChange([...rows, { host: "", header: DEFAULT_SECRET_HEADER, value: "", saved: false }])}><Plus data-icon="inline-start" aria-hidden />네트워크 시크릿 추가</Button>
        </div>
    );
}
