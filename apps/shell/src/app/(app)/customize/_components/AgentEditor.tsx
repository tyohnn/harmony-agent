"use client";

import { useState } from "react";

import type { AgentConfig } from "@os-playground/agents";
import { EFFORTS, MODELS, MODES } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Plus, X } from "@os-playground/ui/icons";

/**
 * 정의 고치기. 이름 · 설명 · 모델 · 노력 · 권한 방식 · 시스템 프롬프트 · 도구 정책 · 훅을 고치고 저장하면 새 버전이 선다.
 *
 * ⚠ MCP 서버와 스킬은 장부와 창구에는 있지만 여기서는 고치지 않는다. 고치는 화면은 7단계(App SDK)에서 커넥터와 함께 세운다.
 */
const POLICIES = [
    { key: "always_allow", label: "늘 허용" },
    { key: "always_ask", label: "늘 묻기" },
    { key: "never", label: "쓰지 않기" },
] as const;

const HOOK_EVENTS = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop", "SessionStart", "Notification"] as const;

const isPolicy = (value: string): value is AgentConfig["tools"][number]["policy"] => POLICIES.some((policy) => policy.key === value);

const isMode = (value: string): value is NonNullable<AgentConfig["permissionMode"]> => MODES.some((mode) => mode.key === value);

function Row({ label, children }: { readonly label: string; readonly children: React.ReactNode })
{
    return (
        <label className="flex flex-col gap-1.5">
            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{label}</span>
            {children}
        </label>
    );
}

export function AgentEditor({ initial, onSave }: { readonly initial: AgentConfig; readonly onSave: (config: AgentConfig) => Promise<void> })
{
    const [config, setConfig] = useState<AgentConfig>(initial);
    const [saving, setSaving] = useState(false);
    const change = (patch: Partial<AgentConfig>): void => setConfig((current) => ({ ...current, ...patch }));

    return (
        <form
            className="flex flex-col gap-4"
            onSubmit={(event) =>
            {
                event.preventDefault();
                setSaving(true);
                void onSave(config).finally(() => setSaving(false));
            }}
        >
            <div className="grid gap-4 sm:grid-cols-2">
                <Row label="이름"><Input value={config.name} onChange={(event) => change({ name: event.target.value })} /></Row>
                <Row label="설명"><Input value={config.description ?? ""} placeholder="무엇을 맡기는 에이전트인지" onChange={(event) => change({ description: event.target.value })} /></Row>
                <Row label="모델">
                    <NativeSelect value={config.model.id} onChange={(event) => change({ model: { ...config.model, id: event.target.value } })}>
                        {MODELS.map((model) => <NativeSelectOption key={model.key} value={model.key}>{model.label}</NativeSelectOption>)}
                    </NativeSelect>
                </Row>
                <Row label="노력">
                    <NativeSelect value={config.model.effort ?? ""} onChange={(event) => change({ model: { id: config.model.id, ...(event.target.value === "" ? {} : { effort: event.target.value }) } })}>
                        <NativeSelectOption value="">모델의 기본값</NativeSelectOption>
                        {EFFORTS.map((effort) => <NativeSelectOption key={effort.key} value={effort.key}>{effort.label}</NativeSelectOption>)}
                    </NativeSelect>
                </Row>
                <Row label="권한 방식">
                    <NativeSelect
                        value={config.permissionMode ?? ""}
                        onChange={(event) =>
                        {
                            const value = event.target.value;
                            const { permissionMode: _old, ...rest } = config;

                            setConfig(isMode(value) ? { ...rest, permissionMode: value } : rest);
                        }}
                    >
                        <NativeSelectOption value="">입력칸에서 고른 것</NativeSelectOption>
                        {MODES.map((mode) => <NativeSelectOption key={mode.key} value={mode.key}>{mode.label}</NativeSelectOption>)}
                    </NativeSelect>
                </Row>
            </div>
            <Row label="시스템 프롬프트(클로드 코드의 기본 프롬프트 뒤에 덧붙어요)">
                <Textarea rows={5} value={config.system ?? ""} placeholder="예: 코드를 고치기 전에 늘 테스트부터 돌려요." onChange={(event) => change({ system: event.target.value })} />
            </Row>

            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-[length:var(--ui-text-sm)] text-muted-foreground">도구 정책</legend>
                {config.tools.map((tool, index) => (
                    <div key={index} className="flex items-center gap-2">
                        <Input aria-label="도구 이름" className="flex-1" value={tool.name} placeholder="Bash" onChange={(event) => change({ tools: config.tools.map((other, at) => (at === index ? { ...other, name: event.target.value } : other)) })} />
                        <NativeSelect aria-label="정책" value={tool.policy} onChange={(event) => isPolicy(event.target.value) && change({ tools: config.tools.map((other, at) => (at === index && isPolicy(event.target.value) ? { ...other, policy: event.target.value } : other)) })}>
                            {POLICIES.map((policy) => <NativeSelectOption key={policy.key} value={policy.key}>{policy.label}</NativeSelectOption>)}
                        </NativeSelect>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="도구 정책 빼기" onClick={() => change({ tools: config.tools.filter((_, at) => at !== index) })}><X aria-hidden /></Button>
                    </div>
                ))}
                <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => change({ tools: [...config.tools, { name: "", policy: "always_ask" }] })}><Plus data-icon="inline-start" aria-hidden />도구 정책 더하기</Button>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-[length:var(--ui-text-sm)] text-muted-foreground">훅</legend>
                {config.hooks.map((hook, index) => (
                    <div key={index} className="flex items-center gap-2">
                        <NativeSelect aria-label="훅 사건" value={hook.event} onChange={(event) => change({ hooks: config.hooks.map((other, at) => (at === index ? { ...other, event: event.target.value } : other)) })}>
                            {HOOK_EVENTS.map((name) => <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>)}
                        </NativeSelect>
                        <Input aria-label="훅 명령" className="flex-1 font-mono" value={hook.command} placeholder="echo $CLAUDE_TOOL_NAME" onChange={(event) => change({ hooks: config.hooks.map((other, at) => (at === index ? { ...other, command: event.target.value } : other)) })} />
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="훅 빼기" onClick={() => change({ hooks: config.hooks.filter((_, at) => at !== index) })}><X aria-hidden /></Button>
                    </div>
                ))}
                <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => change({ hooks: [...config.hooks, { event: "PostToolUse", command: "" }] })}><Plus data-icon="inline-start" aria-hidden />훅 더하기</Button>
            </fieldset>

            <div className="flex items-center gap-2">
                <Button type="submit" disabled={saving || config.name.trim() === ""}>새 버전으로 저장</Button>
                <Button type="button" variant="ghost" disabled={saving} onClick={() => setConfig(initial)}>되돌리기</Button>
            </div>
        </form>
    );
}
