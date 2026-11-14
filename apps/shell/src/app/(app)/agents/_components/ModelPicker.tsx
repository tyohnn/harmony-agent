"use client";

import type { AgentConfig } from "@os-playground/agents";
import { EFFORTS, MODELS, retirementNote } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Switch } from "@os-playground/ui/components/switch";
import { Check, ChevronDown, TriangleAlert } from "@os-playground/ui/icons";

/**
 * 구성 › 모델 선택. Console 처럼 단추 하나가 모델 번호와 흐린 노력을 보이고, 메뉴 안에 모델 목록 · 「노력 ▸」 · 「속도」가 함께 선다.
 *
 * ⚠ 저장하는 모양은 그대로다(`model.id` · `model.effort`). 「속도」는 `model.speed` 로 적고, 끄면 칸을 삭제한다. 이 창의 실행(클로드 코드)은 속도를 넘기지 않는다.
 * ⚠ 내려가는 날이 알려진 모델은 줄에 경고와 날짜를 단다(`retirementNote`). 목록에 없는 모델 번호(Managed Agents 에서 옮겨 온 것)도 그대로 보이고 선택 전까지 바꾸지 않는다.
 */
type Model = AgentConfig["model"];

const EFFORT_NOTE = "노력을 낮추면 토큰을 아끼지만 덜 꼼꼼히 답해요.";

const withEffort = (model: Model, effort: string | undefined): Model =>
{
    const { effort: _old, ...rest } = model;

    return effort === undefined ? rest : { ...rest, effort };
};

const withSpeed = (model: Model, fast: boolean): Model =>
{
    const { speed: _old, ...rest } = model;

    return fast ? { ...rest, speed: "fast" } : rest;
};

export function ModelPicker({ model, disabled, onChange }: { readonly model: Model; readonly disabled?: boolean; readonly onChange: (model: Model) => void })
{
    const effort = EFFORTS.find((item) => item.key === model.effort);
    const fast = model.speed === "fast";

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="outline" aria-label="모델" disabled={disabled} className="w-fit justify-between gap-3 font-normal" />}>
                <span className="font-mono">{model.id}</span>
                <span className="text-muted-foreground">{effort === undefined ? "기본 노력" : `${effort.label} 노력`}{fast ? " · 빠르게" : ""}</span>
                <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-72">
                {MODELS.some((item) => item.id === model.id) ? null : <DropdownMenuItem disabled><span className="font-mono">{model.id}</span><Check className="ml-auto text-primary" aria-label="선택됨" /></DropdownMenuItem>}
                {MODELS.map((item) =>
                {
                    const note = retirementNote(item);

                    return (
                        <DropdownMenuItem key={item.key} onClick={() => onChange({ ...model, id: item.id })}>
                            <span className="font-mono">{item.id}</span>
                            {note === undefined ? null : <span className="flex items-center gap-1 text-[length:var(--ui-text-xs)] text-warning"><TriangleAlert className="size-3" aria-hidden />{note}</span>}
                            {item.id === model.id ? <Check className="ml-auto text-primary" aria-label="선택됨" /> : null}
                        </DropdownMenuItem>
                    );
                })}
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                        노력
                        <span className="ml-auto pl-4 text-muted-foreground">{effort?.label ?? "기본"}</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-72">
                        <p className="px-2 py-1.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{EFFORT_NOTE}</p>
                        <DropdownMenuItem onClick={() => onChange(withEffort(model, undefined))}>
                            기본
                            {effort === undefined ? <Check className="ml-auto text-primary" aria-label="선택됨" /> : null}
                        </DropdownMenuItem>
                        {EFFORTS.map((item) => (
                            <DropdownMenuItem key={item.key} onClick={() => onChange(withEffort(model, item.key))}>
                                {item.label}
                                {item.note === undefined ? null : <span className="rounded-full border border-border px-2 text-[length:var(--ui-text-xs)] text-muted-foreground">{item.note}</span>}
                                {item.key === effort?.key ? <Check className="ml-auto text-primary" aria-label="선택됨" /> : null}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuItem closeOnClick={false} onClick={() => onChange(withSpeed(model, !fast))}>
                    <span className="flex flex-col">
                        <span>속도: 빠르게</span>
                        <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">더 빨리 답하는 대신 값이 더 비싸요.</span>
                    </span>
                    <Switch className="pointer-events-none ml-auto" checked={fast} aria-label="빠르게" />
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
