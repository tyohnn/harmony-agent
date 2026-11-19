"use client";

import { useState, useTransition } from "react";

import { withoutSkill, withSkill, type AgentConfig } from "@os-playground/agents";
import { MODES } from "@os-playground/session";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Plus, X } from "@os-playground/ui/icons";

import { ConfigField, ConfigSection } from "@/components/config/ConfigSection";
import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { VersionBar, type ConfigView } from "@/components/config/VersionBar";
import type { AgentDetail, AgentRow } from "@/lib/agentsApi";
import type { TenantToolPermissions } from "@/lib/toolPermissionsApi";

import { AppsSection, RulesSection, TriggersSection } from "./DefinitionParts";
import { ModelPicker } from "./ModelPicker";
import { MultiagentSection } from "./MultiagentSection";
import { RawConfigEditor } from "./RawConfigEditor";
import { SkillPicker } from "./SkillPicker";
import { ToolsSection } from "./ToolsSection";

/**
 * 상세 › 구성. Console 을 따른다: 「버전: N 최신 ▾」과 「렌더링됨 | 원본」, 그리고 왼쪽에 제목과 설명 · 오른쪽에 칸이 서는 단락들
 * (일반 · 도구 · Skills · 멀티에이전트). Console 에 없는 「앱」 · 「규칙」 · 「트리거」(2026-11-18, `DefinitionParts.tsx`)와 「Agent SDK」 단락(권한 방식 · 훅)을 더한다.
 *
 * ⚠ 지난 버전을 선택하면 읽기만 한다. 「이 버전으로 되돌리기」는 그 설정을 새 버전으로 저장한다(지난 버전은 고치지 않는다).
 * ⚠ 고친 것이 있으면 아래에 저장 줄이 선다. 저장하면 새 버전이 서고, 바뀐 것이 없으면 버전을 그대로 둔다.
 * ⚠ 보관한 에이전트는 지난 버전처럼 칸이 모두 꺼지고 저장 줄이 서지 않는다.
 * ⚠ 다른 사람이 만든 프로젝트가 쓰는 에이전트(서버가 준 `editable` 이 거짓)도 칸이 꺼지고 그 까닭을 위에 세운다(보안 리뷰 2026-11-18).
 * ⚠ 바꾼 것이 있는 채로 다른 화면으로 가면 확인 창이 묻는다(`useUnsavedGuard`). 저장 결과는 상세 화면이 토스트로 알린다.
 * ⚠ 멀티에이전트 · 커스텀 도구 · 허용 도메인 · 모델의 속도는 에이전트 정의에 적지만 이 창의 실행(클로드 코드)에는 아직 넘기지 않는다. 스킬은 넘긴다(`skillFilter`).
 * ⚠ 「원본」은 JSON 으로 고친다. 맞는 글만 초안으로 흐르고 틀린 글은 이유만 보인다(`RawConfigEditor`).
 */
const HOOK_EVENTS = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop", "SessionStart", "Notification"] as const;

/** 저장할 에이전트 정의. 명령이 빈 훅과 보낼 메시지가 빈 트리거는 걷는다 */
const savedDraft = (draft: AgentConfig): AgentConfig => ({
    ...draft,
    hooks: draft.hooks.filter((hook) => hook.command.trim() !== ""),
    ...(draft.triggers === undefined ? {} : { triggers: draft.triggers.filter((trigger) => trigger.message.trim() !== "") }),
});

const isMode = (value: string): value is NonNullable<AgentConfig["permission_mode"]> => MODES.some((mode) => mode.key === value);

/** ⚠ 저장의 알림(토스트)은 위(상세 화면)가 띄운다. 저장하면 새 버전으로 이 탭이 다시 서서, 여기서 띄우면 흐름이 끊긴다 */
export function ConfigTab({ detail, agents, org, onSave }: {
    readonly detail: AgentDetail;
    /** 멀티에이전트 칸이 선택하는 조직의 에이전트. 서버가 읽어 넘긴다 */
    readonly agents: ReadonlyArray<AgentRow>;
    /** 도구 칸의 MCP 서버 줄이 보이는 조직의 한계. 서버가 읽어 넘긴다 */
    readonly org: TenantToolPermissions;
    readonly onSave: (config: AgentConfig) => Promise<void>;
})
{
    const latest = detail.agent.version;
    const [version, setVersion] = useState(latest);
    const [view, setView] = useState<ConfigView>("rendered");
    const [draft, setDraft] = useState<AgentConfig>(detail.agent.config);
    const [skill, setSkill] = useState("");
    const [saving, startSaving] = useTransition();
    const shown = version === latest ? draft : (detail.versions.find((item) => item.version === version)?.config ?? draft);
    const archived = detail.agent.archived === true;
    const oldVersion = version !== latest;
    const othersProject = detail.editable === false;
    const readOnly = oldVersion || archived || othersProject;
    const dirty = JSON.stringify(draft) !== JSON.stringify(detail.agent.config);
    const guard = useUnsavedGuard(dirty && !readOnly);
    const createdAt = Object.fromEntries(detail.versions.map((item) => [item.version, item.createdAt]));
    const change = (next: AgentConfig): void => setDraft(next);
    const save = (config: AgentConfig): void => startSaving(async () => { await onSave(config); });

    return (
        <div className="flex flex-col pb-24">
            <VersionBar versions={detail.versions.map((item) => item.version)} version={version} latest={latest} view={view} createdAt={createdAt} onVersion={setVersion} onView={setView} />
            {oldVersion
                ? (
                    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted/40 px-4 py-3 text-[length:var(--ui-text-sm)]">
                        지난 버전(v{version})을 보고 있어요. 지난 버전은 고칠 수 없어요.
                        <Button type="button" size="sm" variant="outline" className="ml-auto" disabled={saving || archived || othersProject} onClick={() => save(shown)}>이 버전으로 되돌리기</Button>
                    </div>
                )
                : null}
            {othersProject && !archived
                ? <p role="status" className="rounded-md border border-border bg-muted/40 px-4 py-3 text-[length:var(--ui-text-sm)]">다른 사람이 만든 프로젝트가 쓰는 에이전트라 그 사람만 고칠 수 있어요.</p>
                : null}

            {view === "raw"
                ? <RawConfigEditor key={version} config={shown} readOnly={readOnly} title={`agent v${version}.json`} onValid={change} />
                : (
                    <fieldset disabled={readOnly} className="flex flex-col">
                        <ConfigSection title="일반">
                            <ConfigField label="이름"><Input value={shown.name} onChange={(event) => change({ ...draft, name: event.target.value })} /></ConfigField>
                            <ConfigField label="모델"><ModelPicker model={shown.model} disabled={readOnly} onChange={(model) => change({ ...draft, model })} /></ConfigField>
                            <ConfigField label="설명" optional><Textarea rows={2} value={shown.description ?? ""} onChange={(event) => change({ ...draft, description: event.target.value })} /></ConfigField>
                            <ConfigField label="시스템 프롬프트" optional><Textarea rows={12} value={shown.system ?? ""} onChange={(event) => change({ ...draft, system: event.target.value })} /></ConfigField>
                        </ConfigSection>

                        <ConfigSection title="도구" optional>
                            <ToolsSection config={shown} org={org} readOnly={readOnly} onChange={change} />
                        </ConfigSection>

                        <ConfigSection title="Skills" optional>
                            {shown.skills.map((item) => (
                                <div key={item.skill_id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
                                    <Badge variant="outline">{item.type}</Badge>
                                    <span className="flex-1 font-mono">{item.skill_id}</span>
                                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`${item.skill_id} 제거`} onClick={() => change(withoutSkill(draft, item.skill_id))}><X aria-hidden /></Button>
                                </div>
                            ))}
                            <SkillPicker chosen={shown.skills.map((item) => item.skill_id)} onAdd={(picked) => change(withSkill(draft, picked))} />
                            <div className="flex gap-2">
                                <Input aria-label="Skill 번호" placeholder="번호를 직접 적어도 돼요(xlsx 또는 skill_…)" value={skill} onChange={(event) => setSkill(event.target.value)} />
                                <Button type="button" variant="ghost" disabled={skill.trim() === ""} onClick={() => { change(withSkill(draft, { type: skill.startsWith("skill_") ? "custom" : "anthropic", skill_id: skill.trim() })); setSkill(""); }}><Plus data-icon="inline-start" aria-hidden />Skill 추가</Button>
                            </div>
                        </ConfigSection>

                        <ConfigSection title="앱" optional description="이 에이전트가 쓰는 설치한 앱이에요.">
                            <AppsSection config={shown} installed={org} onChange={change} />
                        </ConfigSection>

                        <ConfigSection title="규칙" optional description="늘 지킬 약속이에요. 프로젝트의 규칙과 함께 실려요.">
                            <RulesSection key={version} config={shown} onChange={change} />
                        </ConfigSection>

                        <ConfigSection title="트리거" optional description="프로젝트에 더하면 프로젝트의 트리거로 복사돼요. 스케줄러 · 웹훅 · 앱 이벤트를 고를 수 있어요.">
                            <TriggersSection config={shown} installed={org} onChange={change} />
                        </ConfigSection>

                        <ConfigSection title="멀티에이전트" optional>
                            <MultiagentSection config={shown} agents={agents} selfId={detail.agent.id} onChange={change} />
                        </ConfigSection>

                        <ConfigSection title="Agent SDK" optional description="클로드 코드로 실행할 때만 쓰는 칸이에요.">
                            <ConfigField label="권한 방식">
                                <NativeSelect
                                    value={shown.permission_mode ?? ""}
                                    onChange={(event) =>
                                    {
                                        const { permission_mode: _old, ...rest } = draft;

                                        change(isMode(event.target.value) ? { ...rest, permission_mode: event.target.value } : rest);
                                    }}
                                >
                                    <NativeSelectOption value="">입력칸에서 선택한 것</NativeSelectOption>
                                    {MODES.map((mode) => <NativeSelectOption key={mode.key} value={mode.key}>{mode.label}</NativeSelectOption>)}
                                </NativeSelect>
                            </ConfigField>
                            <div className="flex flex-col gap-2">
                                <span className="font-medium">훅</span>
                                {shown.hooks.map((hook, index) => (
                                    <div key={index} className="flex items-center gap-2">
                                        <NativeSelect aria-label="훅 이벤트" value={hook.event} onChange={(event) => change({ ...draft, hooks: draft.hooks.map((other, at) => (at === index ? { ...other, event: event.target.value } : other)) })}>
                                            {HOOK_EVENTS.map((name) => <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>)}
                                        </NativeSelect>
                                        <Input aria-label="훅 명령" className="flex-1 font-mono" value={hook.command} onChange={(event) => change({ ...draft, hooks: draft.hooks.map((other, at) => (at === index ? { ...other, command: event.target.value } : other)) })} />
                                        <Button type="button" variant="ghost" size="icon-sm" aria-label="훅 제거" onClick={() => change({ ...draft, hooks: draft.hooks.filter((_, at) => at !== index) })}><X aria-hidden /></Button>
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
                        <Button type="button" disabled={saving || draft.name.trim() === ""} onClick={() => save(savedDraft(draft))}>새 버전으로 저장</Button>
                    </div>
                )
                : null}
            {guard.dialog}
        </div>
    );
}
