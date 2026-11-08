"use client";

import type { ReactNode } from "react";

import type { CredentialIssue } from "@os-playground/agents";
import { Alert, AlertDescription } from "@os-playground/ui/components/alert";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Input } from "@os-playground/ui/components/input";
import { Label } from "@os-playground/ui/components/label";
import { Textarea } from "@os-playground/ui/components/textarea";
import { TriangleAlert } from "@os-playground/ui/icons";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import type { McpServer } from "@/lib/vaultsApi";

import { Choice } from "../../environments/_components/EnvironmentFields";
import type { CredentialForm } from "./credentialForm";
import { issueAt } from "./vaultText";

/**
 * 「자격 증명 넣기」의 종류별 칸. MCP 서버를 고르는 칸(MCP OAuth · Bearer 토큰)과 환경 변수의 칸이다.
 *
 * ⚠ 값 칸(`type="password"`)은 자동 완성을 끄고 보이지 않게 둔다. 한 번 보내면 어디서도 다시 볼 수 없다.
 */
type Change = (patch: Partial<CredentialForm>) => void;

function Row({ id, label, optional, hint, error, children }: { readonly id: string; readonly label: string; readonly optional?: boolean; readonly hint?: string; readonly error?: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-2">
            <Label htmlFor={id}>{label}{optional === true ? <span className="font-normal text-muted-foreground"> (선택)</span> : null}</Label>
            {children}
            {error === undefined ? (hint === undefined ? null : <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{hint}</span>) : <FieldError id={`${id}-error`}>{error}</FieldError>}
        </div>
    );
}

export function NameField({ form, issues, onChange }: { readonly form: CredentialForm; readonly issues: ReadonlyArray<CredentialIssue>; readonly onChange: Change })
{
    const error = issueAt(issues, "name");

    return (
        <Row id="credential-name" label="이름" optional error={error}>
            <Input id="credential-name" placeholder="예: 노션 연결" value={form.name} onChange={(event) => onChange({ name: event.target.value })} {...invalidProps("credential-name-error", error)} />
        </Row>
    );
}

/** MCP 서버. 알려진 커넥터는 이름으로 찾고(`datalist`), 목록에 없는 서버는 주소를 그대로 적는다 */
export function ServerField({ form, servers, issues, onChange }: { readonly form: CredentialForm; readonly servers: ReadonlyArray<McpServer>; readonly issues: ReadonlyArray<CredentialIssue>; readonly onChange: Change })
{
    const error = issueAt(issues, "serverUrl");
    const known = servers.find((server) => server.url === form.serverUrl.trim());

    return (
        <Row id="credential-server" label="MCP 서버" error={error} hint={known === undefined ? "등록된 커넥터는 이름으로 찾을 수 있어요." : known.name}>
            <Input
                id="credential-server"
                list="credential-servers"
                placeholder="예: https://mcp.example.com/mcp"
                className="font-mono"
                autoComplete="off"
                value={form.serverUrl}
                onChange={(event) => onChange({ serverUrl: event.target.value })}
                {...invalidProps("credential-server-error", error)}
            />
            <datalist id="credential-servers">
                {servers.map((server) => <option key={server.slug} value={server.url}>{server.name}</option>)}
            </datalist>
        </Row>
    );
}

export function TokenField({ form, issues, onChange }: { readonly form: CredentialForm; readonly issues: ReadonlyArray<CredentialIssue>; readonly onChange: Change })
{
    const error = issueAt(issues, "token");

    return (
        <Row id="credential-token" label="토큰" error={error} hint="넣은 뒤에는 다시 볼 수 없어요.">
            <Input id="credential-token" type="password" autoComplete="off" className="font-mono" value={form.token} onChange={(event) => onChange({ token: event.target.value })} {...invalidProps("credential-token-error", error)} />
        </Row>
    );
}

export function EnvFields({ form, issues, onChange }: { readonly form: CredentialForm; readonly issues: ReadonlyArray<CredentialIssue>; readonly onChange: Change })
{
    const nameError = issueAt(issues, "envName");
    const valueError = issueAt(issues, "value");
    const hostsError = issueAt(issues, "networking.allowedHosts");
    const injectionError = issueAt(issues, "injection");
    const acknowledgedError = issueAt(issues, "acknowledged");

    return (
        <>
            <div className="grid grid-cols-2 gap-3">
                <Row id="credential-env-name" label="변수 이름" error={nameError}>
                    <Input id="credential-env-name" placeholder="MY_API_KEY" className="font-mono" autoComplete="off" value={form.envName} onChange={(event) => onChange({ envName: event.target.value })} {...invalidProps("credential-env-name-error", nameError)} />
                </Row>
                <Row id="credential-value" label="값" error={valueError}>
                    <Input id="credential-value" type="password" autoComplete="off" className="font-mono" value={form.value} onChange={(event) => onChange({ value: event.target.value })} {...invalidProps("credential-value-error", valueError)} />
                </Row>
            </div>
            <div className="flex flex-col gap-2">
                <span className="text-[length:var(--ui-text-sm)] font-medium">네트워크</span>
                <Choice label="네트워크" value={form.mode} options={[{ value: "limited", label: "제한" }, { value: "unrestricted", label: "제한 없음" }]} onChange={(mode) => onChange({ mode })} />
            </div>
            {form.mode === "limited"
                ? (
                    <Row id="credential-hosts" label="허용 호스트" error={hostsError} hint="쉼표나 줄바꿈으로 나눠요.">
                        <Textarea id="credential-hosts" rows={3} className="font-mono" placeholder="api.example.com, *.example.com" value={form.hosts} onChange={(event) => onChange({ hosts: event.target.value })} {...invalidProps("credential-hosts-error", hostsError)} />
                    </Row>
                )
                : null}
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-[length:var(--ui-text-sm)] font-medium">넣을 곳</legend>
                <label className="flex items-center gap-2"><Checkbox checked={form.headers} onCheckedChange={(next) => onChange({ headers: next === true })} />요청 머리</label>
                <label className="flex items-center gap-2"><Checkbox checked={form.body} onCheckedChange={(next) => onChange({ body: next === true })} />요청 본문</label>
                {injectionError === undefined
                    ? <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">서비스가 본문에서 비밀을 읽을 때만 본문도 골라요.</span>
                    : <FieldError id="credential-injection-error">{injectionError}</FieldError>}
            </fieldset>
            <Alert variant="destructive">
                <TriangleAlert aria-hidden />
                <AlertDescription>조직 모두에게 공유돼요. 조직의 누구나 에이전트 세션에서 이 자격 증명으로 서비스의 데이터를 읽고 일을 할 수 있어요.</AlertDescription>
            </Alert>
            <div className="flex flex-col gap-2">
                <label className="flex items-start gap-2">
                    <Checkbox className="mt-0.5" checked={form.acknowledged} onCheckedChange={(next) => onChange({ acknowledged: next === true })} {...invalidProps("credential-ack-error", acknowledgedError)} />
                    공유된다는 것을 알고, 보관과 사용에 책임져요.
                </label>
                {acknowledgedError === undefined ? null : <FieldError id="credential-ack-error">{acknowledgedError}</FieldError>}
            </div>
        </>
    );
}
