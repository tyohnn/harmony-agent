"use client";

import { useCallback, useEffect, useState } from "react";

import { TOOL_POLICIES, TOOL_POLICY_LABELS, type ToolKind, type ToolPermissionChange, type ToolPolicy } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { ChevronDown, ChevronRight, CircleCheck, MessageCircleQuestion, MoreHorizontal, OctagonX, Undo } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { changesForGroup, groupLabel, groupPolicy, groupTools, storedPolicy, withPolicies, type PermissionTool, type Policies } from "@/lib/toolPermissions";
import { readToolPermissions, saveToolPermissions } from "@/lib/toolPermissionsApi";

/**
 * 커넥터의 도구 권한(2026-11-08). claude.ai 의 「도구 권한」을 따른다: 설명 한 줄 · 접히는 묶음(읽기 도구 · 쓰기 · 지우기 도구) · 묶음 오른쪽의 전체 단추
 * (늘 허용 · 승인 필요 · 막기, 줄마다 다르면 사용자 지정) · 줄마다 아이콘 셋의 선택(늘 허용 ✓ · 승인 필요 · 막기).
 *
 * ⚠ 이것이 조직의 **위 한계**다. 에이전트 정의의 도구 칸은 이보다 좁히기만 한다. 조직 소유자만 고치고 다른 구성원에게는 읽기만 한다.
 * ⚠ 정하지 않은 도구는 아무 칸도 고르지 않고 묶음 단추에 「정하지 않음」으로 보인다. 실제로는 에이전트 설정과 대화의 권한 방식을 따른다(`@os-playground/apps` 의 `tool-permission.ts`).
 * ⚠ 고른 칸을 한 번 더 누르면 풀려 정하지 않음으로 돌아가고, 묶음 메뉴의 「정하지 않음으로 되돌리기」는 그 묶음의 줄을 모두 지운다.
 * ⚠ 도구 목록은 마지막 스캔에서 읽는다(`tools`). 이 조각은 라우트에 붙이지 않고 커넥터 상세가 끼운다.
 */
const ICONS: Readonly<Record<ToolPolicy, typeof CircleCheck>> = { allow: CircleCheck, ask: MessageCircleQuestion, block: OctagonX };

const TIPS: Readonly<Record<ToolPolicy, string>> = { allow: "늘 허용", ask: "승인 필요", block: "막기" };

function Segment({ tool, value, disabled, onChange }: { readonly tool: string; readonly value: ToolPolicy | undefined; readonly disabled: boolean; readonly onChange: (policy: ToolPolicy | undefined) => void })
{
    return (
        <div role="radiogroup" aria-label={`${tool} 권한`} className="flex gap-0.5">
            {TOOL_POLICIES.map((policy) =>
            {
                const Icon = ICONS[policy];

                return (
                    <Tooltip key={policy}>
                        <TooltipTrigger
                            render={(
                                <Button type="button" role="radio" aria-checked={value === policy} aria-label={TIPS[policy]} variant={value === policy ? "secondary" : "ghost"} size="icon-sm" disabled={disabled} onClick={() => onChange(value === policy ? undefined : policy)}>
                                    <Icon aria-hidden />
                                </Button>
                            )}
                        />
                        <TooltipContent>{TIPS[policy]}</TooltipContent>
                    </Tooltip>
                );
            })}
        </div>
    );
}

function GroupMenu({ kind, value, disabled, onChange }: { readonly kind: ToolKind; readonly value: ToolPolicy | "unset" | "mixed"; readonly disabled: boolean; readonly onChange: (policy: ToolPolicy | undefined) => void })
{
    const Icon = value === "mixed" || value === "unset" ? MoreHorizontal : ICONS[value];
    const label = kind === "read" ? "읽기 도구 전체 권한" : "쓰기 · 지우기 도구 전체 권한";

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="secondary" size="sm" aria-label={label} disabled={disabled} />}>
                <Icon data-icon="inline-start" aria-hidden />
                {value === "mixed" ? "사용자 지정" : value === "unset" ? "정하지 않음" : TOOL_POLICY_LABELS[value]}
                <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {TOOL_POLICIES.map((policy) =>
                {
                    const ItemIcon = ICONS[policy];

                    return <DropdownMenuItem key={policy} onClick={() => onChange(policy)}><ItemIcon aria-hidden />{TOOL_POLICY_LABELS[policy]}</DropdownMenuItem>;
                })}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => onChange(undefined)}><Undo aria-hidden />정하지 않음으로 되돌리기</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Group({ kind, tools, policies, disabled, onChange }: {
    readonly kind: ToolKind;
    readonly tools: ReadonlyArray<PermissionTool>;
    readonly policies: Policies;
    readonly disabled: boolean;
    readonly onChange: (changes: ReadonlyArray<ToolPermissionChange>) => void;
})
{
    const [open, setOpen] = useState(false);

    if (tools.length === 0)
    {
        return null;
    }

    return (
        <div data-slot="tool-group" data-kind={kind} className="rounded-lg border">
            <div className="flex items-center gap-2 px-4 py-2">
                <button type="button" aria-expanded={open} className="flex items-center gap-2" onClick={() => setOpen((current) => !current)}>
                    {open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                    {groupLabel(kind, tools.length)}
                </button>
                <div className="ml-auto"><GroupMenu kind={kind} value={groupPolicy(tools, policies)} disabled={disabled} onChange={(policy) => onChange(changesForGroup(tools, policy))} /></div>
            </div>
            {open
                ? (
                    <ul className="flex flex-col">
                        {tools.map((tool) => (
                            <li key={tool.name} className="flex items-center gap-4 border-t px-4 py-2">
                                <span className="min-w-0 flex-1 truncate text-[length:var(--ui-text-sm)]">{tool.title ?? tool.name}</span>
                                <Segment tool={tool.title ?? tool.name} value={storedPolicy(policies, tool.name)} disabled={disabled} onChange={(policy) => onChange(policy === undefined ? [{ tool: tool.name }] : [{ tool: tool.name, policy }])} />
                            </li>
                        ))}
                    </ul>
                )
                : null}
        </div>
    );
}

export function ToolPermissions({ appId, tools }: { readonly appId: string; readonly tools: ReadonlyArray<PermissionTool> })
{
    const [state, setState] = useState<{ readonly policies: Policies; readonly canManage: boolean } | null | undefined>(null);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(() =>
    {
        void readToolPermissions(appId).then((sent) => setState(sent.ok ? sent.value : undefined));
    }, [appId]);

    useEffect(load, [load]);

    if (state === null)
    {
        return null;
    }

    if (state === undefined)
    {
        return <ErrorText size="sm">도구 권한을 읽지 못했어요.</ErrorText>;
    }

    const { policies, canManage } = state;
    const { read, write } = groupTools(tools);

    // ⚠ 먼저 화면을 바꾸고 저장한다. 저장이 틀리면 서버의 값으로 되돌리고 까닭을 보인다
    const change = (changes: ReadonlyArray<ToolPermissionChange>): void =>
    {
        setError(null);
        setState({ policies: withPolicies(policies, changes), canManage });
        void saveToolPermissions(appId, changes).then((sent) =>
        {
            if (sent.ok)
            {
                setState(sent.value);
            }
            else
            {
                setError(sent.error);
                load();
            }
        });
    };

    return (
        <section aria-labelledby="tool-permissions" data-slot="tool-permissions" className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
                <h2 id="tool-permissions" className="font-medium">도구 권한</h2>
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">에이전트가 이 커넥터의 도구를 어떻게 쓸지 정해요. 에이전트는 이보다 넓게 쓸 수 없어요.</p>
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">정하지 않은 도구는 에이전트 설정과 대화의 권한 방식을 따라요.</p>
            </div>
            {canManage ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">조직 소유자만 바꿀 수 있어요.</p>}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            {tools.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 볼 수 있는 도구가 없어요.</p>
                : (
                    <div className="flex flex-col gap-2">
                        <Group kind="read" tools={read} policies={policies} disabled={!canManage} onChange={change} />
                        <Group kind="write" tools={write} policies={policies} disabled={!canManage} onChange={change} />
                    </div>
                )}
        </section>
    );
}
