"use client";

import { useEffect, useRef, useState } from "react";

import { chosenApps, ruleLines, RULE_LINE_LIMITS, withAppChosen, type AgentConfig, type TriggerTemplate } from "@os-playground/agents";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Plus, X } from "@os-playground/ui/icons";

import type { AppEventList } from "@/lib/appEvents";
import type { Sent } from "@/lib/request";
import type { TenantToolPermissions } from "@/lib/toolPermissionsApi";
import { triggerKindLabel } from "@/lib/triggerLabels";

import { appEventsAction } from "../../_lib/appEventActions";

import { AppEventField } from "./AppEventField";

/**
 * 구성 › 앱 · 규칙 · 트리거(2026-11-18, 도메인의 `definition-parts.ts`). 에이전트가 쓰는 설치한 앱, 행동의 약속(사실은 메모리), 프로젝트에 더할 때
 * 프로젝트의 트리거로 복사될 에이전트 정의의 트리거(스케줄러 · 웹훅 · 앱 이벤트)다.
 *
 * ⚠ 앱 칸이 없는 옛 에이전트 정의는 설치한 앱을 모두 싣는다. 그래서 처음에는 모두 체크된 채로 서고, 하나를 끄면 나머지를 적은 앱 칸이 선다(`withAppChosen`).
 * ⚠ 앱 이벤트는 설치한 앱 하나와 그 앱이 내는 이벤트의 이름이다. 프로젝트에는 꺼진 채로 복사되고, 프로젝트 설정에서 켜면 앱에 구독을 신청한다.
 * ⚠ 이벤트 이름은 그 앱의 `events/list` 에서 고른다(`AppEventField`). 목록은 앱 서버를 부르는 느린 읽기라 첫 그림에 싣지 않고, 앱 이벤트 줄이 고른 앱마다
 *    칸이 선 뒤 한 번씩 Server Action 으로 읽는다(`appEventsAction`). 바깥 앱 서버를 부르는 읽기라 `useEffect` 에 둔다(SkillPicker 의 열 때 읽기와 같은 예외).
 */
type Change = (next: AgentConfig) => void;

export function AppsSection({ config, installed, onChange }: { readonly config: AgentConfig; readonly installed: TenantToolPermissions; readonly onChange: Change })
{
    const ids = installed.map((app) => app.appId);
    const chosen = chosenApps(config, ids);

    if (installed.length === 0)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">조직에 설치한 앱이 없어요.</p>;
    }

    return (
        <ul aria-label="앱" className="flex flex-col gap-2">
            {installed.map((app) => (
                <li key={app.appId}>
                    <label className="flex items-center gap-2">
                        <Checkbox checked={chosen.includes(app.appId)} onCheckedChange={(on) => onChange(withAppChosen(config, app.appId, on, ids))} />
                        <span>{app.name}</span>
                        <span className="font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{app.appId}</span>
                    </label>
                </li>
            ))}
        </ul>
    );
}

export function RulesSection({ config, onChange }: { readonly config: AgentConfig; readonly onChange: Change })
{
    // ⚠ 적는 동안은 글 그대로 두고, 에이전트 정의에는 걷은 줄(`ruleLines`)을 적는다. 빈 줄을 쳐도 칸이 줄을 먹지 않게 하려는 것이다
    const [text, setText] = useState((config.rules ?? []).join("\n"));
    const lines = ruleLines(text);

    return (
        <div className="flex flex-col gap-1.5">
            <Textarea
                aria-label="규칙"
                rows={4}
                placeholder={"한 줄에 하나씩 적어요\n예: 보고는 결론부터 써요"}
                value={text}
                onChange={(event) =>
                {
                    const next = ruleLines(event.target.value);
                    const { rules: _old, ...rest } = config;

                    setText(event.target.value);
                    onChange(next.length === 0 && config.rules === undefined ? rest : { ...rest, rules: next });
                }}
            />
            <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{lines.length}/{RULE_LINE_LIMITS.count}줄 · 사실은 메모리에 적어요</span>
        </div>
    );
}

/** 앱 이벤트 줄이 고른 앱마다 이벤트 목록을 한 번씩 읽어 둔다. 앱을 바꾸면 그 앱의 목록을 읽는다 */
const useEventLists = (appIds: ReadonlyArray<string>): Readonly<Record<string, Sent<AppEventList>>> =>
{
    const [lists, setLists] = useState<Readonly<Record<string, Sent<AppEventList>>>>({});
    const asked = useRef(new Set<string>());
    const key = [...new Set(appIds)].sort().join("\n");

    useEffect(() =>
    {
        for (const appId of key === "" ? [] : key.split("\n"))
        {
            if (!asked.current.has(appId))
            {
                asked.current.add(appId);
                void appEventsAction(appId)
                    .catch(() => ({ ok: false as const, status: 0, error: "앱의 이벤트 목록을 읽지 못했어요." }))
                    .then((sent) => setLists((now) => ({ ...now, [appId]: sent })));
            }
        }
    }, [key]);

    return lists;
};

const replaceAt = (triggers: ReadonlyArray<TriggerTemplate>, index: number, next: TriggerTemplate): ReadonlyArray<TriggerTemplate> => triggers.map((other, at) => (at === index ? next : other));

export function TriggersSection({ config, installed, onChange }: { readonly config: AgentConfig; readonly installed: TenantToolPermissions; readonly onChange: Change })
{
    const triggers = config.triggers ?? [];
    const firstApp = installed[0]?.appId;
    const set = (next: ReadonlyArray<TriggerTemplate>): void => onChange({ ...config, triggers: next });
    const lists = useEventLists(triggers.flatMap((trigger) => (trigger.kind === "app_event" && trigger.app_id !== "" ? [trigger.app_id] : [])));

    return (
        <div className="flex flex-col gap-3">
            {triggers.length === 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 트리거가 없어요.</p> : null}
            {triggers.map((trigger, index) => (
                <div key={index} aria-label={`트리거 ${index + 1}`} role="group" className="flex flex-col gap-2 rounded-md border border-border px-3 py-2">
                    <div className="flex items-center gap-2">
                        <Badge variant="outline">{triggerKindLabel(trigger.kind)}</Badge>
                        <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" aria-label="트리거 제거" onClick={() => set(triggers.filter((_, at) => at !== index))}><X aria-hidden /></Button>
                    </div>
                    {trigger.kind === "schedule"
                        ? (
                            <div className="flex gap-2">
                                <Input aria-label="cron" className="flex-1 font-mono" value={trigger.cron} onChange={(event) => set(replaceAt(triggers, index, { ...trigger, cron: event.target.value }))} />
                                <Input aria-label="시간대" className="flex-1" value={trigger.timezone} onChange={(event) => set(replaceAt(triggers, index, { ...trigger, timezone: event.target.value }))} />
                            </div>
                        )
                        : null}
                    {trigger.kind === "app_event"
                        ? (
                            <div className="flex items-start gap-2">
                                <NativeSelect aria-label="앱" className="flex-1" value={trigger.app_id} onChange={(event) => set(replaceAt(triggers, index, { ...trigger, app_id: event.target.value, event: "" }))}>
                                    {installed.some((app) => app.appId === trigger.app_id) ? null : <NativeSelectOption value={trigger.app_id}>{trigger.app_id}</NativeSelectOption>}
                                    {installed.map((app) => <NativeSelectOption key={app.appId} value={app.appId}>{app.name}</NativeSelectOption>)}
                                </NativeSelect>
                                <AppEventField listed={lists[trigger.app_id]} value={trigger.event} onChange={(event) => set(replaceAt(triggers, index, { ...trigger, event }))} />
                            </div>
                        )
                        : null}
                    <Input aria-label="보낼 메시지" placeholder="에이전트에게 보낼 메시지" value={trigger.message} onChange={(event) => set(replaceAt(triggers, index, { ...trigger, message: event.target.value }))} />
                </div>
            ))}
            <div className="flex gap-2">
                <Button type="button" variant="ghost" onClick={() => set([...triggers, { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Asia/Seoul", message: "" }])}><Plus data-icon="inline-start" aria-hidden />스케줄러 추가</Button>
                <Button type="button" variant="ghost" onClick={() => set([...triggers, { kind: "webhook", message: "" }])}><Plus data-icon="inline-start" aria-hidden />웹훅 추가</Button>
                <Button type="button" variant="ghost" disabled={firstApp === undefined} onClick={() => set([...triggers, { kind: "app_event", app_id: firstApp ?? "", event: "", message: "" }])}><Plus data-icon="inline-start" aria-hidden />앱 이벤트 추가</Button>
            </div>
        </div>
    );
}
