"use client";

import { PERMISSIONS } from "@os-playground/apps";
import { PURPOSE_LIMIT, type Template, type TemplateVariable } from "@os-playground/agents";
import { TagInput } from "@os-playground/blocks/tag-input";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ConfigField, ConfigSection } from "@/components/config/ConfigSection";
import { permissionLabel, VARIABLE_KINDS } from "@/lib/templates";

import { AddButton, RowCard } from "./TemplateParts";

/**
 * 템플릿 › 구성. Console 의 구성처럼 왼쪽에 제목과 설명, 오른쪽에 칸이 서는 단락 넷이다: 일반(이름 · 설명 · 팀의 목적) · 채울 칸 · 필요한 앱 · 승인 자리.
 *
 * ⚠ 채울 칸의 이름은 프롬프트 · 일정 메시지 · 템플릿 파일의 `{{이름}}` 자리에 쓰인다. 이름을 바꾸면 그 자리도 함께 고쳐야 한다.
 * ⚠ 선택 칸이 아니면 선택지을 받지 않는다. 저장할 때 다듬는다(`cleanTemplate`).
 */
const isKind = (value: string): value is TemplateVariable["kind"] => VARIABLE_KINDS.some((kind) => kind.key === value);

export function TemplateConfigTab({ shown, readOnly, onChange }: { readonly shown: Template; readonly readOnly: boolean; readonly onChange: (next: Template) => void })
{
    const setVariable = (index: number, next: TemplateVariable): void => onChange({ ...shown, variables: shown.variables.map((other, at) => (at === index ? next : other)) });
    const setApp = (index: number, next: Template["apps"][number]): void => onChange({ ...shown, apps: shown.apps.map((other, at) => (at === index ? next : other)) });
    const setSlot = (index: number, next: Template["approvals"][number]): void => onChange({ ...shown, approvals: shown.approvals.map((other, at) => (at === index ? next : other)) });

    return (
        <>
            <ConfigSection title="일반" description="넣으면 이름은 팀 이름의 기본값이, 목적은 그 팀의 목적이 돼요.">
                <ConfigField label="이름"><Input value={shown.name} onChange={(event) => onChange({ ...shown, name: event.target.value })} /></ConfigField>
                <ConfigField label="설명" optional><Textarea rows={2} value={shown.description ?? ""} onChange={(event) => onChange({ ...shown, description: event.target.value })} /></ConfigField>
                <ConfigField label="목적" optional><Textarea rows={2} maxLength={PURPOSE_LIMIT} placeholder="예: {{company}}의 글이 검색에 잡히도록 매주 발행해요" value={shown.purpose ?? ""} onChange={(event) => onChange({ ...shown, purpose: event.target.value })} /></ConfigField>
            </ConfigSection>

            <ConfigSection title="채울 칸" optional description="넣는 조직이 채우는 값이에요. 프롬프트 · 목적 · 일정 메시지 · 템플릿 파일의 {{이름}} 자리에 들어가요.">
                {shown.variables.map((variable, index) => (
                    <RowCard key={index} title={variable.label === "" ? "새 칸" : variable.label} removeLabel={`${variable.label === "" ? "새 칸" : variable.label} 제거`} readOnly={readOnly} onRemove={() => onChange({ ...shown, variables: shown.variables.filter((_, at) => at !== index) })}>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <ConfigField label="이름"><Input className="font-mono" placeholder="예: company" value={variable.name} onChange={(event) => setVariable(index, { ...variable, name: event.target.value })} /></ConfigField>
                            <ConfigField label="표시 이름"><Input placeholder="예: 회사 이름" value={variable.label} onChange={(event) => setVariable(index, { ...variable, label: event.target.value })} /></ConfigField>
                            <ConfigField label="종류">
                                <NativeSelect className="w-full" value={variable.kind} onChange={(event) => isKind(event.target.value) && setVariable(index, { ...variable, kind: event.target.value })}>
                                    {VARIABLE_KINDS.map((kind) => <NativeSelectOption key={kind.key} value={kind.key}>{kind.label}</NativeSelectOption>)}
                                </NativeSelect>
                            </ConfigField>
                            <ConfigField label="기본값" optional><Input value={variable.default ?? ""} onChange={(event) => setVariable(index, { ...variable, default: event.target.value })} /></ConfigField>
                        </div>
                        {variable.kind === "choice"
                            ? (
                                <div className="flex flex-col gap-1.5">
                                    <span className="font-medium">선택지</span>
                                    <TagInput label="선택지" placeholder="적고 Enter" value={variable.options ?? []} disabled={readOnly} onValueChange={(options) => setVariable(index, { ...variable, options })} />
                                </div>
                            )
                            : null}
                        <label className="flex items-center gap-2">
                            <Checkbox checked={variable.required} disabled={readOnly} onCheckedChange={(checked) => setVariable(index, { ...variable, required: checked === true })} />
                            꼭 채워야 해요
                        </label>
                    </RowCard>
                ))}
                <AddButton label="칸 추가" readOnly={readOnly} onClick={() => onChange({ ...shown, variables: [...shown.variables, { name: "", label: "", kind: "text", required: true }] })} />
            </ConfigSection>

            <ConfigSection title="필요한 앱" optional description="팀원이 쓰는 앱과 그 앱에 줄 권한이에요. 빠진 앱이 있어도 넣을 수 있고, 넣은 뒤에 설치해요.">
                {shown.apps.map((app, index) => (
                    <RowCard key={index} title={app.appId === "" ? "새 앱" : app.appId} removeLabel={`${app.appId === "" ? "새 앱" : app.appId} 제거`} readOnly={readOnly} onRemove={() => onChange({ ...shown, apps: shown.apps.filter((_, at) => at !== index) })}>
                        <ConfigField label="앱 번호"><Input className="font-mono" placeholder="예: search-console" value={app.appId} onChange={(event) => setApp(index, { ...app, appId: event.target.value })} /></ConfigField>
                        <fieldset className="flex flex-col gap-2">
                            <legend className="pb-1.5 font-medium">권한</legend>
                            {PERMISSIONS.map((permission) => (
                                <label key={permission} className="flex items-center gap-2">
                                    <Checkbox
                                        checked={app.permissions.includes(permission)}
                                        disabled={readOnly}
                                        onCheckedChange={(checked) => setApp(index, { ...app, permissions: checked === true ? [...app.permissions, permission] : app.permissions.filter((other) => other !== permission) })}
                                    />
                                    {permissionLabel(permission)}
                                </label>
                            ))}
                        </fieldset>
                        <ConfigField label="쓰는 이유" optional><Input value={app.reason ?? ""} onChange={(event) => setApp(index, { ...app, reason: event.target.value })} /></ConfigField>
                    </RowCard>
                ))}
                <AddButton label="앱 추가" readOnly={readOnly} onClick={() => onChange({ ...shown, apps: [...shown.apps, { appId: "", permissions: [] }] })} />
            </ConfigSection>

            <ConfigSection title="승인 자리" optional description="넣는 조직이 자리마다 사람 하나를 선택해요. 선택한 사람은 팀원으로 들어와요.">
                {shown.approvals.map((slot, index) => (
                    <RowCard key={index} title={slot.label === "" ? "새 자리" : slot.label} removeLabel={`${slot.label === "" ? "새 자리" : slot.label} 제거`} readOnly={readOnly} onRemove={() => onChange({ ...shown, approvals: shown.approvals.filter((_, at) => at !== index) })}>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <ConfigField label="키"><Input className="font-mono" placeholder="예: marketer" value={slot.key} onChange={(event) => setSlot(index, { ...slot, key: event.target.value })} /></ConfigField>
                            <ConfigField label="자리 이름"><Input placeholder="예: 승인 마케터" value={slot.label} onChange={(event) => setSlot(index, { ...slot, label: event.target.value })} /></ConfigField>
                        </div>
                        <ConfigField label="하는 일" optional><Input value={slot.description ?? ""} onChange={(event) => setSlot(index, { ...slot, description: event.target.value })} /></ConfigField>
                    </RowCard>
                ))}
                <AddButton label="자리 추가" readOnly={readOnly} onClick={() => onChange({ ...shown, approvals: [...shown.approvals, { key: "", label: "" }] })} />
            </ConfigSection>
        </>
    );
}
