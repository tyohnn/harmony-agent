"use client";

import { useState } from "react";

import type { AgentConfig } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@os-playground/ui/components/command";
import { Popover, PopoverContent, PopoverTrigger } from "@os-playground/ui/components/popover";
import { Plus } from "@os-playground/ui/icons";

import { listSkills, type SkillRow } from "@/lib/skillsApi";

import { ANTHROPIC_SKILLS } from "./pickers";

/**
 * 구성 › 「Skill 추가」. 조직의 스킬(보관하지 않은 것)과 Anthropic 스킬을 검색해 선택한다. 목록에 없는 번호는 아래 입력칸에 그대로 적는다.
 *
 * ⚠ 조직 스킬은 `custom`, Anthropic 스킬은 `anthropic` 으로 적는다. 이미 에이전트 정의에 든 스킬은 흐리게 보이고 선택할 수 없다.
 */
type Skill = AgentConfig["skills"][number];

export function SkillPicker({ chosen, onAdd }: { readonly chosen: ReadonlyArray<string>; readonly onAdd: (skill: Skill) => void })
{
    const [open, setOpen] = useState(false);
    const [rows, setRows] = useState<ReadonlyArray<SkillRow> | undefined | null>(null);
    const add = (skill: Skill): void =>
    {
        onAdd(skill);
        setOpen(false);
    };

    return (
        <Popover
            open={open}
            onOpenChange={(next) =>
            {
                setOpen(next);

                if (next && rows === null)
                {
                    void listSkills().then(setRows);
                }
            }}
        >
            <PopoverTrigger render={<Button type="button" variant="ghost" className="w-fit" />}><Plus data-icon="inline-start" aria-hidden />Skill 선택</PopoverTrigger>
            <PopoverContent align="start" className="w-96 p-0">
                <Command>
                    <CommandInput aria-label="Skill 검색" placeholder="Skill 을 찾아요" />
                    <CommandList>
                        <CommandEmpty>{rows === null ? "목록을 읽는 중이에요." : "맞는 Skill 이 없어요."}</CommandEmpty>
                        <CommandGroup heading="조직의 Skill">
                            {(rows ?? []).filter((row) => !row.archived).map((row) => (
                                <CommandItem key={row.id} value={`${row.name} ${row.description ?? ""}`} disabled={chosen.includes(row.id)} onSelect={() => add({ type: "custom", skill_id: row.id })}>
                                    <span className="flex min-w-0 flex-col">
                                        <span>{row.name}</span>
                                        {row.description === undefined ? null : <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{row.description}</span>}
                                    </span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandGroup heading="Anthropic Skill">
                            {ANTHROPIC_SKILLS.map((skill) => (
                                <CommandItem key={skill.id} value={`${skill.id} ${skill.label} ${skill.note}`} disabled={chosen.includes(skill.id)} onSelect={() => add({ type: "anthropic", skill_id: skill.id })}>
                                    <span className="flex min-w-0 flex-col">
                                        <span>{skill.label}<span className="ml-2 font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{skill.id}</span></span>
                                        <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{skill.note}</span>
                                    </span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
