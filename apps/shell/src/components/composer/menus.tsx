"use client";

import { Button } from "@os-playground/ui/components/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@os-playground/ui/components/dropdown-menu";
import { Switch } from "@os-playground/ui/components/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { Check, Paperclip, Plus, SlidersHorizontal, TriangleAlert } from "@os-playground/ui/icons";
import { EFFORTS, effortOf, MODELS, modelOf, modeOf, MODES, type TurnOptions } from "@os-playground/session";

import { tokens } from "@/lib/format";

import { ToggleSubmenus } from "./ToggleMenus";
import type { TogglesHandle } from "./useToggles";

/**
 * 입력칸 아래의 선택하는 버튼들과 왼쪽의 「+」 메뉴. 생김새와 이름과 차례는 실물 앱의 화면 사진을 따른다(2026-11-04).
 *
 * ⚠ 모델 메뉴: 모델 넷(1~4) · 「노력 ▸」(설명 · 다섯 단계 · Ultracode 스위치) · 「더 많은 모델 ▸」.
 * ⚠ 「+」 메뉴: 「파일 또는 사진 추가 ⌘U」 · 「커넥터 ▸」. 실물의 「슬래시 명령어」 줄은 사람의 결정으로 없앴다(2026-11-09).
 *    DM · DM 스레드 · 첫 메시지 화면은 「커넥터 ▸」 · 「스킬 ▸」에서 켜고 끈다(`ToggleMenus`, 2026-11-11).
 * ⚠ 권한 방식 메뉴는 실물 사진이 아직 없다. 「자동」 말고는 추측한 이름이다(`docs/findings.md`).
 */
const EFFORT_NOTE = "노력을 높이면 더 꼼꼼히 답하지만 더 오래 걸리고 한도를 빨리 써요.";

export function ModelMenu({ options, onChange }: { readonly options: TurnOptions; readonly onChange: (options: TurnOptions) => void })
{
    const model = modelOf(options.model);
    const effort = effortOf(options.effort);
    const choose = (change: Partial<TurnOptions>): void => onChange({ ...options, ...change });

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="gap-2 px-1.5" aria-label="모델과 노력" />}>
                {model.label}
                <span className="text-muted-foreground">{effort.label}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuGroup>
                    {MODELS.filter((choice) => choice.primary).map((choice, index) => (
                        <DropdownMenuItem key={choice.key} onClick={() => choose({ model: choice.key })}>
                            {choice.label}
                            {choice.key === model.key ? <Check className="ml-auto text-primary" aria-label="선택됨" /> : <DropdownMenuShortcut>{index + 1}</DropdownMenuShortcut>}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                        노력
                        <span className="ml-auto pl-4 text-muted-foreground">{effort.label}</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-80">
                        <p className="px-2 py-1.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{EFFORT_NOTE}</p>
                        {EFFORTS.map((choice) => (
                            <DropdownMenuItem key={choice.key} onClick={() => choose({ effort: choice.key })}>
                                {choice.label}
                                {choice.note === undefined
                                    ? null
                                    : choice.key === "max"
                                        ? <span className="flex items-center gap-1 rounded-full bg-warning-soft px-2 text-[length:var(--ui-text-xs)] text-warning"><TriangleAlert className="size-3" aria-hidden />{choice.note}</span>
                                        : <span className="rounded-full border border-border px-2 text-[length:var(--ui-text-xs)] text-muted-foreground">{choice.note}</span>}
                                {choice.key === effort.key ? <Check className="ml-auto text-primary" aria-label="선택됨" /> : null}
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem closeOnClick={false} onClick={() => choose({ ultracode: options.ultracode !== true })}>
                            Ultracode
                            <Switch className="pointer-events-none ml-auto" checked={options.ultracode === true} aria-label="Ultracode" />
                        </DropdownMenuItem>
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>더 많은 모델</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                        {MODELS.filter((choice) => !choice.primary).map((choice) => (
                            <DropdownMenuItem key={choice.key} onClick={() => choose({ model: choice.key })}>
                                {choice.label}
                                {choice.key === model.key ? <Check className="ml-auto text-primary" aria-label="선택됨" /> : null}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function ModeMenu({ options, onChange }: { readonly options: TurnOptions; readonly onChange: (options: TurnOptions) => void })
{
    const mode = modeOf(options.mode);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="px-1.5" aria-label="권한 방식" />}>{mode.label}</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
                {MODES.map((choice) => (
                    <DropdownMenuItem key={choice.key} className="items-start" onClick={() => onChange({ ...options, mode: choice.key })}>
                        <span className="flex flex-col gap-0.5">
                            <span>{choice.label}</span>
                            <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{choice.description}</span>
                        </span>
                        {choice.key === mode.key ? <Check className="ml-auto text-primary" aria-label="선택됨" /> : null}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function PlusMenu({ onAttach, connectors, toggles }: {
    readonly onAttach: () => void;
    readonly connectors: ReadonlyArray<{ readonly name: string; readonly status: string }>;
    /** DM · DM 스레드 · 첫 메시지 화면의 켜고 끄기. 주면 「커넥터 ▸」 · 「스킬 ▸」가 스위치로 선다(`ToggleMenus`) */
    readonly toggles?: TogglesHandle;
})
{
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="첨부와 도구" />}>
                <Plus aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-56">
                <DropdownMenuItem onClick={onAttach}>
                    <Paperclip aria-hidden />
                    파일 또는 사진 추가
                    <DropdownMenuShortcut>⌘U</DropdownMenuShortcut>
                </DropdownMenuItem>
                {toggles !== undefined
                    ? <ToggleSubmenus handle={toggles} />
                    : (
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                                <SlidersHorizontal aria-hidden />
                                커넥터
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                {connectors.length === 0
                                    ? <DropdownMenuItem disabled>연결된 커넥터가 없어요</DropdownMenuItem>
                                    : connectors.map((connector) => (
                                        <DropdownMenuItem key={connector.name}>
                                            {connector.name}
                                            <span className="ml-auto text-[length:var(--ui-text-xs)] text-muted-foreground">{connector.status}</span>
                                        </DropdownMenuItem>
                                    ))}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                    )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 문맥 고리. 마지막 모델 호출이 읽은 문맥이 창의 몇 할인지 원으로 보인다 */
export function ContextRing({ used, window }: { readonly used?: number; readonly window: number })
{
    const ratio = used === undefined ? 0 : Math.min(1, used / window);
    const circumference = 2 * Math.PI * 7;
    const label = used === undefined ? "아직 측정한 문맥이 없어요" : `문맥 ${tokens(used)} / ${tokens(window)} (${Math.round(ratio * 100)}%)`;

    return (
        <Tooltip>
            <TooltipTrigger render={<span role="img" aria-label={label} className="inline-flex size-[var(--control-height-sm)] items-center justify-center" />}>
                <svg viewBox="0 0 18 18" className="size-4 -rotate-90" aria-hidden>
                    <circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="2" className="text-border" />
                    <circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - ratio)} className="text-primary" strokeLinecap="round" />
                </svg>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}
