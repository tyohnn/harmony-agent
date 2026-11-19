"use client";

import { useState } from "react";
import Link from "next/link";

import { BUILTIN_TOOLS, toolEnabled, type Template, type TemplateMember } from "@os-playground/agents";
import { EFFORTS, MODELS } from "@os-playground/session";
import { CodeBlock } from "@os-playground/ui/blocks/code-block";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ConfigField, ConfigSection } from "@/components/config/ConfigSection";
import { paths } from "@/lib/paths";

/**
 * 템플릿 › 팀원. 팀원마다 단락 하나이고, 오른쪽 칸은 에이전트 상세의 일반 단락과 같다(이름 · 모델과 노력 · 설명 · 시스템 프롬프트).
 * 역할 · 팀 코디네이터 · 첫 메시지 · 예산은 팀원의 칸이다. 넣으면 팀원마다 이 에이전트 정의로 새 에이전트 하나와 그 1 버전을 고정한 고용한 에이전트 하나가 선다.
 *
 * ⚠ 키는 일정 · 팀 코디네이터가 팀원을 가리키는 이름이라 여기서 바꾸지 않는다.
 * ⚠ 일정이 있는 팀원은 일정 메시지가 첫 메시지이다. 그 팀원에게는 첫 메시지 칸을 세우지 않는다.
 * ⚠ 도구 · Skills · MCP 서버는 수만 적고 에이전트 정의 원본에서 본다. 그 칸을 고치는 화면은 에이전트 상세다.
 * ⚠ 예산은 적는 동안의 글(「1.」)을 따로 들고, 수로 읽히면 팀원에 넣는다. 버전을 바꾸면 위가 탭을 다시 세워 글도 새로 읽는다.
 */
const modelChoices = (current: string): ReadonlyArray<string> => (MODELS.some((model) => model.id === current) ? MODELS.map((model) => model.id) : [current, ...MODELS.map((model) => model.id)]);

function MemberSection({ member, lead, scheduled, readOnly, onChange, onLead }: {
    readonly member: TemplateMember;
    readonly lead: boolean;
    readonly scheduled: boolean;
    readonly readOnly: boolean;
    readonly onChange: (next: TemplateMember) => void;
    readonly onLead: (lead: boolean) => void;
})
{
    const [raw, setRaw] = useState(false);
    const agent = member.agent;
    const setAgent = (next: Partial<TemplateMember["agent"]>): void => onChange({ ...member, agent: { ...agent, ...next } });
    const kit = `기본 제공 도구 ${BUILTIN_TOOLS.filter((tool) => toolEnabled(agent, tool.name)).length}개 · 앱 ${agent.apps?.length ?? 0}개`; // ux-writing: 에이전트 상세의 단락 이름 그대로다
    const [budget, setBudget] = useState(member.budgetUsd === undefined ? "" : String(member.budgetUsd));

    return (
        <ConfigSection title={member.role} description={`${lead ? "팀 코디네이터예요. 팀 채널에서 아무도 멘션하지 않은 메시지를 받아요." : "팀원이에요."} 뽑아 온 에이전트 정의 v${member.definitionVersion}.`}>
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[length:var(--ui-text-sm)] text-muted-foreground">{member.key}</span>
                {lead ? <Badge variant="secondary">팀 코디네이터</Badge> : null}
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{kit}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <ConfigField label="역할"><Input value={member.role} onChange={(event) => onChange({ ...member, role: event.target.value })} /></ConfigField>
                <ConfigField label="이름"><Input value={agent.name} onChange={(event) => setAgent({ name: event.target.value })} /></ConfigField>
            </div>
            <label className="flex items-center gap-2">
                <Checkbox checked={lead} disabled={readOnly} onCheckedChange={(checked) => onLead(checked === true)} />
                팀 코디네이터로 정하기
            </label>
            <ConfigField label="모델">
                <div className="flex gap-2">
                    <NativeSelect aria-label="모델" value={agent.model.id} onChange={(event) => setAgent({ model: { ...agent.model, id: event.target.value } })}>
                        {modelChoices(agent.model.id).map((id) => <NativeSelectOption key={id} value={id}>{id}</NativeSelectOption>)}
                    </NativeSelect>
                    <NativeSelect aria-label="노력" value={agent.model.effort ?? ""} onChange={(event) => setAgent({ model: { id: agent.model.id, ...(event.target.value === "" ? {} : { effort: event.target.value }) } })}>
                        <NativeSelectOption value="">기본 노력</NativeSelectOption>
                        {EFFORTS.map((effort) => <NativeSelectOption key={effort.key} value={effort.key}>{`${effort.label} 노력`}</NativeSelectOption>)}
                    </NativeSelect>
                </div>
            </ConfigField>
            <ConfigField label="설명" optional><Textarea rows={2} value={agent.description ?? ""} onChange={(event) => setAgent({ description: event.target.value })} /></ConfigField>
            <ConfigField label="시스템 프롬프트" optional><Textarea rows={8} value={agent.system ?? ""} onChange={(event) => setAgent({ system: event.target.value })} /></ConfigField>
            {scheduled
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">일정이 있어 일정 메시지가 첫 메시지이에요.</p>
                : <ConfigField label="첫 메시지" optional><Textarea rows={2} value={member.initialMessage ?? ""} onChange={(event) => onChange({ ...member, initialMessage: event.target.value })} /></ConfigField>}
            <ConfigField label="예산(USD)" optional>
                <Input
                    inputMode="decimal"
                    className="w-40"
                    value={budget}
                    onChange={(event) =>
                    {
                        const { budgetUsd: _old, ...rest } = member;
                        const value = Number(event.target.value);

                        setBudget(event.target.value);
                        onChange(event.target.value.trim() === "" || Number.isNaN(value) ? rest : { ...rest, budgetUsd: value });
                    }}
                />
            </ConfigField>
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="ghost" size="sm" aria-expanded={raw} onClick={() => setRaw((open) => !open)}>{raw ? "에이전트 정의 원본 접기" : "에이전트 정의 원본 보기"}</Button>
                <Button type="button" variant="ghost" size="sm" nativeButton={false} render={<Link href={paths.agents()} />}>에이전트 목록</Button>
            </div>
            {raw ? <CodeBlock size="sm" title={`${member.key}.agent.json`} code={JSON.stringify(agent, null, 2)} /> : null}
        </ConfigSection>
    );
}

export function TemplateMembersTab({ shown, readOnly, onChange }: { readonly shown: Template; readonly readOnly: boolean; readonly onChange: (next: Template) => void })
{
    const scheduled = new Set(shown.schedules.map((schedule) => schedule.member));
    const { lead: _lead, ...unled } = shown;

    return (
        <>
            {shown.members.map((member, index) => (
                <MemberSection
                    key={member.key}
                    member={member}
                    lead={shown.lead === member.key}
                    scheduled={scheduled.has(member.key)}
                    readOnly={readOnly}
                    onChange={(next) => onChange({ ...shown, members: shown.members.map((other, at) => (at === index ? next : other)) })}
                    onLead={(lead) => onChange(lead ? { ...shown, lead: member.key } : unled)}
                />
            ))}
        </>
    );
}
