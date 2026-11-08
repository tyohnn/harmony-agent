"use client";

import { useEffect, useState } from "react";

import { advisorModel, multiagentFlags, subagentIds, withAdvisorModel, withMultiagent, withSubagentIds, withWorkflowAgentIds, workflowAgentIds, type AgentConfig } from "@os-playground/agents";
import { MODELS } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@os-playground/ui/components/command";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@os-playground/ui/components/popover";
import { Plus, X } from "@os-playground/ui/icons";

import { listAgents, type AgentRow } from "@/lib/agentsApi";

/**
 * 구성 › 멀티에이전트. Workflows · Subagents 는 켜면 「맡길 수 있는 에이전트」 명단이 서고(조직의 저장한 에이전트에서 고른다),
 * 어드바이저는 켜면 모델을 고른다.
 *
 * ⚠ 정의에는 적지만 이 창의 실행(클로드 코드)은 아직 이 칸을 넘기지 않는다. 명단의 자기 자신 줄(`{ type: "self" }`)은 화면에 세우지 않고 그대로 둔다.
 */
const GROUPS = [
    { key: "workflows", label: "Workflows", note: "일을 나눠 여러 에이전트가 함께 해요." },
    { key: "subagents", label: "Subagents", note: "일을 다른 에이전트에게 맡겨요. 맡은 에이전트는 따로 일해요." },
] as const;

function AgentList({ label, ids, rows, selfId, onChange }: {
    readonly label: string;
    readonly ids: ReadonlyArray<string>;
    readonly rows: ReadonlyArray<AgentRow> | undefined;
    readonly selfId: string;
    readonly onChange: (ids: ReadonlyArray<string>) => void;
})
{
    const [open, setOpen] = useState(false);
    const nameOf = (id: string): string => rows?.find((row) => row.id === id)?.config.name ?? id;

    return (
        <div data-slot="agent-list" className="ml-7 flex flex-col gap-2">
            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{label}에서 쓸 수 있는 저장한 에이전트</span>
            {ids.map((id) => (
                <div key={id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
                    <span className="flex-1">{nameOf(id)}</span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`${nameOf(id)} 빼기`} onClick={() => onChange(ids.filter((other) => other !== id))}><X aria-hidden /></Button>
                </div>
            ))}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger render={<Button type="button" variant="ghost" className="w-fit" aria-label={`${label} 에이전트 추가`} />}><Plus data-icon="inline-start" aria-hidden />에이전트 추가</PopoverTrigger>
                <PopoverContent align="start" className="w-80 p-0">
                    <Command>
                        <CommandInput aria-label="에이전트 검색" placeholder="에이전트를 찾아요" />
                        <CommandList>
                            <CommandEmpty>{rows === undefined ? "목록을 읽는 중이에요." : "맞는 에이전트가 없어요."}</CommandEmpty>
                            <CommandGroup>
                                {(rows ?? []).filter((row) => row.archived !== true && row.id !== selfId).map((row) => (
                                    <CommandItem key={row.id} value={`${row.config.name} ${row.config.description ?? ""}`} disabled={ids.includes(row.id)} onSelect={() => { onChange([...ids, row.id]); setOpen(false); }}>
                                        <span className="flex min-w-0 flex-col">
                                            <span>{row.config.name}</span>
                                            {row.config.description === undefined ? null : <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{row.config.description}</span>}
                                        </span>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>
        </div>
    );
}

export function MultiagentSection({ config, selfId, onChange }: { readonly config: AgentConfig; readonly selfId: string; readonly onChange: (config: AgentConfig) => void })
{
    const [rows, setRows] = useState<ReadonlyArray<AgentRow> | undefined>(undefined);
    const flags = multiagentFlags(config);
    const advisor = advisorModel(config);
    const toggle = (key: keyof typeof flags, checked: boolean): void => onChange(withMultiagent(config, { ...flags, [key]: checked }));

    useEffect(() =>
    {
        void listAgents().then(setRows);
    }, []);

    return (
        <>
            {GROUPS.map((group) => (
                <div key={group.key} className="flex flex-col gap-3">
                    <label className="flex items-start gap-3">
                        <Checkbox checked={flags[group.key]} onCheckedChange={(checked) => toggle(group.key, checked === true)} />
                        <span className="flex flex-col">
                            <span>{group.label}</span>
                            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{group.note}</span>
                        </span>
                    </label>
                    {flags[group.key]
                        ? (
                            <AgentList
                                label={group.label}
                                ids={group.key === "workflows" ? workflowAgentIds(config) : subagentIds(config)}
                                rows={rows}
                                selfId={selfId}
                                onChange={(ids) => onChange(group.key === "workflows" ? withWorkflowAgentIds(config, ids) : withSubagentIds(config, ids))}
                            />
                        )
                        : null}
                </div>
            ))}
            <div className="flex flex-col gap-3">
                <label className="flex items-start gap-3">
                    <Checkbox checked={flags.advisor} onCheckedChange={(checked) => toggle("advisor", checked === true)} />
                    <span className="flex flex-col">
                        <span>어드바이저</span>
                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">답하는 도중에 더 센 모델에게 물어봐요.</span>
                    </span>
                </label>
                {advisor === undefined
                    ? null
                    : (
                        <div className="ml-7">
                            <NativeSelect aria-label="어드바이저 모델" value={advisor} onChange={(event) => onChange(withAdvisorModel(config, event.target.value))}>
                                {MODELS.some((model) => model.id === advisor) ? null : <NativeSelectOption value={advisor}>{advisor}</NativeSelectOption>}
                                {MODELS.map((model) => <NativeSelectOption key={model.id} value={model.id}>{model.id}</NativeSelectOption>)}
                            </NativeSelect>
                        </div>
                    )}
            </div>
        </>
    );
}
