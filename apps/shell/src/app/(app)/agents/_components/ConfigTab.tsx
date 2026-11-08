"use client";

import { useState } from "react";

import { multiagentFlags, withMultiagent, withoutSkill, withSkill, type AgentConfig } from "@os-playground/agents";
import { EFFORTS, MODELS, MODES } from "@os-playground/session";
import { CodeBlock } from "@os-playground/ui/blocks/code-block";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Plus, X } from "@os-playground/ui/icons";

import { ConfigField, ConfigSection } from "@/components/config/ConfigSection";
import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { VersionBar, type ConfigView } from "@/components/config/VersionBar";
import type { AgentDetail } from "@/lib/agentsApi";

import { ToolsSection } from "./ToolsSection";

/**
 * 상세 › 구성. Console 을 따른다: 「버전: N 최신 ▾」과 「렌더링됨 | 원본」, 그리고 왼쪽에 제목과 설명 · 오른쪽에 칸이 서는 단락들
 * (일반 · 도구 · Skills · 멀티에이전트). Console 에 없는 「Agent SDK」 단락(권한 방식 · 훅)을 맨 아래에 더한다.
 *
 * ⚠ 지난 버전을 고르면 읽기만 한다. 「이 버전으로 되돌리기」는 그 설정을 새 버전으로 저장한다(지난 버전은 고치지 않는다).
 * ⚠ 고친 것이 있으면 아래에 저장 줄이 선다. 저장하면 새 버전이 서고, 바뀐 것이 없으면 버전을 그대로 둔다.
 * ⚠ 보관한 에이전트는 지난 버전처럼 칸이 모두 꺼지고 저장 줄이 서지 않는다.
 * ⚠ 바꾼 것이 있는 채로 다른 화면으로 가면 확인 창이 묻는다(`useUnsavedGuard`). 저장 결과는 상세 화면이 토스트로 알린다.
 * ⚠ 스킬 · 멀티에이전트 · 커스텀 도구는 정의에 적지만 이 창의 실행(클로드 코드)에는 아직 넘기지 않는다.
 */
const HOOK_EVENTS = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop", "SessionStart", "Notification"] as const;

const MULTIAGENT = [
    { key: "workflows", label: "Workflows", note: "일을 나눠 여러 에이전트가 함께 해요." },
    { key: "subagents", label: "Subagents", note: "일을 다른 에이전트에게 맡겨요. 맡은 에이전트는 따로 일해요." },
    { key: "advisor", label: "어드바이저", note: "답하는 도중에 더 센 모델에게 물어봐요." },
] as const;

const isMode = (value: string): value is NonNullable<AgentConfig["permission_mode"]> => MODES.some((mode) => mode.key === value);

/** ⚠ 저장의 알림(토스트)은 위(상세 화면)가 띄운다. 저장하면 새 버전으로 이 탭이 다시 서서, 여기서 띄우면 흐름이 끊긴다 */
export function ConfigTab({ detail, onSave }: { readonly detail: AgentDetail; readonly onSave: (config: AgentConfig) => Promise<void> })
{
    const latest = detail.agent.version;
    const [version, setVersion] = useState(latest);
    const [view, setView] = useState<ConfigView>("rendered");
    const [draft, setDraft] = useState<AgentConfig>(detail.agent.config);
    const [skill, setSkill] = useState("");
    const [saving, setSaving] = useState(false);
    const shown = version === latest ? draft : (detail.versions.find((item) => item.version === version)?.config ?? draft);
    const archived = detail.agent.archived === true;
    const oldVersion = version !== latest;
    const readOnly = oldVersion || archived;
    const dirty = JSON.stringify(draft) !== JSON.stringify(detail.agent.config);
    const guard = useUnsavedGuard(dirty && !readOnly);
    const flags = multiagentFlags(shown);
    const change = (next: AgentConfig): void => setDraft(next);
    const save = (config: AgentConfig): void =>
    {
        setSaving(true);
        void onSave(config).finally(() => setSaving(false));
    };

    return (
        <div className="flex flex-col pb-24">
            <VersionBar versions={detail.versions.map((item) => item.version)} version={version} latest={latest} view={view} onVersion={setVersion} onView={setView} />
            {oldVersion
                ? (
                    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted/40 px-4 py-3 text-[length:var(--ui-text-sm)]">
                        지난 버전(v{version})을 보고 있어요. 지난 버전은 고칠 수 없어요.
                        <Button type="button" size="sm" variant="outline" className="ml-auto" disabled={saving || archived} onClick={() => save(shown)}>이 버전으로 되돌리기</Button>
                    </div>
                )
                : null}

            {view === "raw"
                ? <div className="py-4"><CodeBlock size="sm" title={`agent v${version}.json`} code={JSON.stringify(shown, null, 2)} /></div>
                : (
                    <fieldset disabled={readOnly} className="flex flex-col">
                        <ConfigSection title="일반">
                            <ConfigField label="이름"><Input value={shown.name} onChange={(event) => change({ ...draft, name: event.target.value })} /></ConfigField>
                            <ConfigField label="모델">
                                <div className="flex gap-2">
                                    <NativeSelect aria-label="모델" value={shown.model.id} onChange={(event) => change({ ...draft, model: { ...draft.model, id: event.target.value } })}>
                                        {MODELS.map((model) => <NativeSelectOption key={model.id} value={model.id}>{model.id}</NativeSelectOption>)}
                                    </NativeSelect>
                                    <NativeSelect aria-label="노력" value={shown.model.effort ?? ""} onChange={(event) => change({ ...draft, model: { id: draft.model.id, ...(event.target.value === "" ? {} : { effort: event.target.value }) } })}>
                                        <NativeSelectOption value="">기본 노력</NativeSelectOption>
                                        {EFFORTS.map((effort) => <NativeSelectOption key={effort.key} value={effort.key}>{`${effort.label} 노력`}</NativeSelectOption>)}
                                    </NativeSelect>
                                </div>
                            </ConfigField>
                            <ConfigField label="설명" optional><Textarea rows={2} value={shown.description ?? ""} onChange={(event) => change({ ...draft, description: event.target.value })} /></ConfigField>
                            <ConfigField label="시스템 프롬프트" optional><Textarea rows={12} value={shown.system ?? ""} onChange={(event) => change({ ...draft, system: event.target.value })} /></ConfigField>
                        </ConfigSection>

                        <ConfigSection title="도구" optional>
                            <ToolsSection config={shown} readOnly={readOnly} onChange={change} />
                        </ConfigSection>

                        <ConfigSection title="Skills" optional>
                            {shown.skills.map((item) => (
                                <div key={item.skill_id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
                                    <Badge variant="outline">{item.type}</Badge>
                                    <span className="flex-1 font-mono">{item.skill_id}</span>
                                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`${item.skill_id} 빼기`} onClick={() => change(withoutSkill(draft, item.skill_id))}><X aria-hidden /></Button>
                                </div>
                            ))}
                            <div className="flex gap-2">
                                <Input aria-label="Skill 번호" placeholder="xlsx 또는 skill_…" value={skill} onChange={(event) => setSkill(event.target.value)} />
                                <Button type="button" variant="ghost" disabled={skill.trim() === ""} onClick={() => { change(withSkill(draft, { type: skill.startsWith("skill_") ? "custom" : "anthropic", skill_id: skill.trim() })); setSkill(""); }}><Plus data-icon="inline-start" aria-hidden />Skill 추가</Button>
                            </div>
                        </ConfigSection>

                        <ConfigSection title="멀티에이전트" optional>
                            {MULTIAGENT.map((item) => (
                                <label key={item.key} className="flex items-start gap-3">
                                    <Checkbox checked={flags[item.key]} onCheckedChange={(checked) => change(withMultiagent(draft, { ...multiagentFlags(draft), [item.key]: checked === true }))} />
                                    <span className="flex flex-col">
                                        <span>{item.label}</span>
                                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{item.note}</span>
                                    </span>
                                </label>
                            ))}
                        </ConfigSection>

                        <ConfigSection title="Agent SDK" optional description="클로드 코드로 돌릴 때만 쓰는 칸이에요.">
                            <ConfigField label="권한 방식">
                                <NativeSelect
                                    value={shown.permission_mode ?? ""}
                                    onChange={(event) =>
                                    {
                                        const { permission_mode: _old, ...rest } = draft;

                                        change(isMode(event.target.value) ? { ...rest, permission_mode: event.target.value } : rest);
                                    }}
                                >
                                    <NativeSelectOption value="">입력칸에서 고른 것</NativeSelectOption>
                                    {MODES.map((mode) => <NativeSelectOption key={mode.key} value={mode.key}>{mode.label}</NativeSelectOption>)}
                                </NativeSelect>
                            </ConfigField>
                            <div className="flex flex-col gap-2">
                                <span className="font-medium">훅</span>
                                {shown.hooks.map((hook, index) => (
                                    <div key={index} className="flex items-center gap-2">
                                        <NativeSelect aria-label="훅 사건" value={hook.event} onChange={(event) => change({ ...draft, hooks: draft.hooks.map((other, at) => (at === index ? { ...other, event: event.target.value } : other)) })}>
                                            {HOOK_EVENTS.map((name) => <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>)}
                                        </NativeSelect>
                                        <Input aria-label="훅 명령" className="flex-1 font-mono" value={hook.command} onChange={(event) => change({ ...draft, hooks: draft.hooks.map((other, at) => (at === index ? { ...other, command: event.target.value } : other)) })} />
                                        <Button type="button" variant="ghost" size="icon-sm" aria-label="훅 빼기" onClick={() => change({ ...draft, hooks: draft.hooks.filter((_, at) => at !== index) })}><X aria-hidden /></Button>
                                    </div>
                                ))}
                                <Button type="button" variant="ghost" className="w-fit" onClick={() => change({ ...draft, hooks: [...draft.hooks, { event: "PostToolUse", command: "" }] })}><Plus data-icon="inline-start" aria-hidden />훅 추가</Button>
                            </div>
                        </ConfigSection>
                    </fieldset>
                )}

            {dirty && !readOnly
                ? (
                    <div data-slot="save-bar" className="sticky bottom-0 mt-4 flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">저장하지 않은 변경 사항이 있어요.</span>
                        <Button type="button" variant="ghost" className="ml-auto" disabled={saving} onClick={() => setDraft(detail.agent.config)}>되돌리기</Button>
                        <Button type="button" disabled={saving || draft.name.trim() === ""} onClick={() => save({ ...draft, hooks: draft.hooks.filter((hook) => hook.command.trim() !== "") })}>새 버전으로 저장</Button>
                    </div>
                )
                : null}
            {guard.dialog}
        </div>
    );
}
