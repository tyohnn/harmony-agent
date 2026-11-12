"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { Alert, AlertDescription, AlertTitle } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";
import { TriangleAlert } from "@os-playground/ui/icons";

import { MEMORY_PER_VCPU_MB, PACKAGE_MANAGERS, type EnvironmentIssue, type PackageManager } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { issuesAt, itemIssues, parseList, type EnvironmentForm } from "@/lib/environments";
import { paths } from "@/lib/paths";

/**
 * 환경 양식의 단락. Console 의 환경 만들기를 따른다: 일반(이름 · 설명) · 네트워크 · 패키지, 그리고 우리가 더한 컴퓨터(사양 · 앱 자격 증명).
 *
 * ⚠ **양식에서는 어느 칸이 Managed Agents 의 것이고 어느 칸이 우리 것인지 단락 머리의 꼬리표로 보인다.** 네트워크 · 패키지는
 *    「Managed Agents」, 컴퓨터는 「harmonybot」이다. 원본에서도 `config` 와 `computer` 로 나뉜다. 상세는 꼬리표를 달지 않는다.
 * ⚠ 단락은 `aria-label` 로 제목을 이름 삼는다. e2e 가 단락을 이름으로 찾는다.
 */
export type FormChange = (patch: Partial<EnvironmentForm>) => void;

/** 양식이 단락마다 받는 서버의 고칠 곳 */
export type Issues = ReadonlyArray<EnvironmentIssue>;

const VCPUS = [1, 2, 4, 6, 8] as const;

export const MCP_TOGGLE = "MCP 서버 허용"; // ux-writing: 에이전트 구성의 「MCP 서버」와 같은 이름이다
const MCP_HINT = "에이전트에 적은 MCP 서버에 연결할 수 있어요."; // ux-writing: 에이전트 구성의 「MCP 서버」와 같은 이름이다

const EXAMPLES: Readonly<Record<PackageManager, string>> = {
    apt: "예: graphviz",
    cargo: "예: hyperfine@1.18.0",
    gem: "예: rails:7.1.0",
    go: "예: golang.org/x/tools/cmd/goimports@latest",
    npm: "예: express@4.18.0",
    pip: "예: sqlalchemy==2.0.30",
};

export function Section({ title, source, description, children }: {
    readonly title: string;
    readonly source?: "Managed Agents" | "harmonybot";
    readonly description?: string;
    readonly children: ReactNode;
})
{
    return (
        <section aria-label={title} className="grid gap-6 border-b border-border py-8 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex flex-col items-start gap-1.5">
                <h2 className="font-medium">{title}</h2>
                {source === undefined ? null : <Badge variant={source === "harmonybot" ? "secondary" : "outline"}>{source}</Badge>}
                {description === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{description}</p>}
            </div>
            <div className="flex min-w-0 flex-col gap-5">
                {children}
            </div>
        </section>
    );
}

export function Field({ label, optional, hint, children }: { readonly label: string; readonly optional?: boolean; readonly hint?: string; readonly children: ReactNode })
{
    return (
        <label className="flex flex-col gap-1.5">
            <span className="font-medium">{label}{optional === true ? <span className="ml-1 font-normal text-muted-foreground">(선택)</span> : null}</span>
            {children}
            {hint === undefined ? null : <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{hint}</span>}
        </label>
    );
}

function Toggle({ id, label, hint, checked, onChange }: { readonly id: string; readonly label: string; readonly hint: string; readonly checked: boolean; readonly onChange: (checked: boolean) => void })
{
    return (
        <div className="flex items-start gap-2">
            <Checkbox id={id} checked={checked} onCheckedChange={(next) => onChange(next === true)} className="mt-0.5" />
            <div className="flex flex-col gap-0.5">
                <label htmlFor={id} className="font-medium">{label}</label>
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{hint}</span>
            </div>
        </div>
    );
}

export function Choice<T extends string>({ label, value, options, onChange }: { readonly label: string; readonly value: T; readonly options: ReadonlyArray<{ readonly value: T; readonly label: string }>; readonly onChange: (value: T) => void })
{
    return (
        <div role="radiogroup" aria-label={label} className="grid grid-cols-2 rounded-md bg-muted p-1">
            {options.map((option) => (
                <Button key={option.value} type="button" role="radio" aria-checked={value === option.value} variant={value === option.value ? "secondary" : "ghost"} onClick={() => onChange(option.value)}>
                    {option.label}
                </Button>
            ))}
        </div>
    );
}

export function NetworkFields({ form, issues, onChange }: { readonly form: EnvironmentForm; readonly issues: Issues; readonly onChange: FormChange })
{
    const hostIssues = itemIssues(issues, "config.networking.allowed_hosts", parseList(form.hosts));
    const managerIssues = issuesAt(issues, "config.networking.allow_package_managers");
    // 허용이 하나도 없을 때만 알린다. 호스트 칸은 저장할 때처럼 나눠 세어서, 쉼표나 빈 줄만 적은 것도 없는 것으로 본다
    const nothing = form.mode === "limited" && parseList(form.hosts).length === 0 && !form.packageManagers && !form.mcpServers;

    return (
        <>
            <Choice label="네트워크" value={form.mode} options={[{ value: "limited", label: "제한" }, { value: "unrestricted", label: "제한 없음" }]} onChange={(mode) => onChange({ mode })} />
            {form.mode === "unrestricted"
                ? (
                    <Alert variant="destructive">
                        <TriangleAlert aria-hidden />
                        <AlertTitle>어디로든 요청을 보낼 수 있어요</AlertTitle>
                        <AlertDescription>읽은 글에 숨은 지시가 있으면 파일과 키가 새어 나갈 수 있어요.</AlertDescription>
                    </Alert>
                )
                : (
                    <>
                        <Field label="허용 호스트" optional hint="한 줄에 하나씩 적어요. *.example.com은 example.com 자체를 포함하지 않아요.">
                            <Textarea aria-label="허용 호스트" rows={3} className="font-mono" placeholder="예: api.example.com" value={form.hosts} onChange={(event) => onChange({ hosts: event.target.value })} {...invalidProps("environment-hosts-error", hostIssues[0])} />
                        </Field>
                        {hostIssues.map((issue) => <FieldError key={issue} id="environment-hosts-error">{issue}</FieldError>)}
                        <Toggle id="allow-package-managers" label="패키지 관리자 허용" hint="npm · PyPI 같은 패키지 저장소와 GitHub에 연결할 수 있어요." checked={form.packageManagers} onChange={(packageManagers) => onChange({ packageManagers })} />
                        {managerIssues.map((issue) => <FieldError key={issue} id="environment-package-managers-error">{issue}</FieldError>)}
                        <Toggle id="allow-mcp-servers" label={MCP_TOGGLE} hint={MCP_HINT} checked={form.mcpServers} onChange={(mcpServers) => onChange({ mcpServers })} />
                        {nothing ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">지금은 어디로도 요청을 보낼 수 없어요.</p> : null}
                    </>
                )}
        </>
    );
}

export function PackageFields({ form, issues, onChange }: { readonly form: EnvironmentForm; readonly issues: Issues; readonly onChange: FormChange })
{
    return (
        <div className="grid gap-4 sm:grid-cols-2">
            {PACKAGE_MANAGERS.map((manager) =>
            {
                const errors = issuesAt(issues, `config.packages.${manager}`);
                const errorId = `environment-${manager}-error`;

                return (
                    <div key={manager} className="flex flex-col gap-1.5">
                        <Field label={manager}>
                            <Input aria-label={`${manager} 패키지`} className="font-mono" placeholder={EXAMPLES[manager]} value={form.packages[manager]} onChange={(event) => onChange({ packages: { ...form.packages, [manager]: event.target.value } })} {...invalidProps(errorId, errors[0])} />
                        </Field>
                        {errors.map((issue) => <FieldError key={issue} id={errorId}>{issue}</FieldError>)}
                    </div>
                );
            })}
        </div>
    );
}

export function ComputerFields({ form, apps, issues, onChange }: { readonly form: EnvironmentForm; readonly apps: ReadonlyArray<{ readonly id: string; readonly name: string }>; readonly issues: Issues; readonly onChange: FormChange })
{
    const vcpuIssues = issuesAt(issues, "computer.resources");
    const appIssues = issuesAt(issues, "computer.app_credentials");
    const toggleApp = (appId: string, on: boolean): void =>
        onChange({ apps: on ? [...form.apps.filter((item) => item !== appId), appId] : form.apps.filter((item) => item !== appId) });

    return (
        <>
            <Field label="vCPU">
                <NativeSelect aria-label="vCPU" value={String(form.vcpus)} onChange={(event) => onChange({ vcpus: Number(event.target.value) })} {...invalidProps("environment-vcpus-error", vcpuIssues[0])}>
                    {VCPUS.map((vcpus) => <NativeSelectOption key={vcpus} value={String(vcpus)}>{`${vcpus}개 · 메모리 ${(vcpus * MEMORY_PER_VCPU_MB) / 1024}GB`}</NativeSelectOption>)}
                </NativeSelect>
            </Field>
            {vcpuIssues.map((issue) => <FieldError key={issue} id="environment-vcpus-error">{issue}</FieldError>)}
            <div className="flex flex-col gap-2">
                <span className="font-medium">앱 자격 증명</span>
                <Choice label="앱 자격 증명" value={form.vault} options={[{ value: "all", label: "모든 앱" }, { value: "listed", label: "선택한 앱만" }]} onChange={(vault) => onChange({ vault })} />
                {form.vault === "all"
                    ? null
                    : apps.length === 0
                        ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">설치한 앱이 없어요. <Link href={paths.apps()} className="text-primary hover:underline">앱 설치하기</Link></p>
                        : apps.map((app) => (
                            <div key={app.id} className="flex items-center gap-2">
                                <Checkbox id={`vault-${app.id}`} checked={form.apps.includes(app.id)} onCheckedChange={(on) => toggleApp(app.id, on === true)} />
                                <label htmlFor={`vault-${app.id}`}>{app.name}</label>
                            </div>
                        ))}
                {appIssues.map((issue) => <FieldError key={issue} id="environment-apps-error">{issue}</FieldError>)}
            </div>
        </>
    );
}
