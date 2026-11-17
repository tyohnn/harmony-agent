"use client";

import { useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@os-playground/ui/components/command";
import { Dialog, DialogContent, DialogTitle } from "@os-playground/ui/components/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Bot, Code, Folder, MoreHorizontal, Plus, X } from "@os-playground/ui/icons";

import { pinProjectAction } from "@/app/(app)/_lib/channelActions";
import { pinSessionAction } from "@/app/(app)/_lib/sessionActions";
import { putDraft } from "@/lib/draft";
import { paths } from "@/lib/paths";
import { nextTab, recentItems, screenItems, SEARCH_TABS, showsActions, type SearchItem, type SearchTab } from "@/lib/search";

/**
 * 검색 다이얼로그(⌘K). 실물 앱의 검색 다이얼로그를 따른다(화면 사진, 2026-11-04): 맨 위의 검색칸과 ×, 유형 탭, 「최근 항목」과 「작업」,
 * 맨 아래의 키 안내(닫기 Esc · 유형 변경 ← → · 필터 / · 작업 ⌥↵ · 작성 Tab).
 *
 * ⚠ 키: ← · → 는 검색칸이 비었을 때 유형을 바꾼다. / 는 검색칸이 비었을 때 유형 탭으로 옮겨 간다. ⌥↵ 는 선택한 줄의 「…」
 *    메뉴를 연다. Tab 은 적던 텍스트를 들고 하모니와의 DM 입력칸으로 간다(작성).
 * ⚠ 「화면」 그룹(「전체」 유형)은 에이전트 겹의 화면으로 바로 간다(`screenItems`).
 * ⚠ 「작업」 그룹은 실물에서 새 채팅 · 새 작업 · 새 문서 · 새 프레젠테이션이다. 이 다이얼로그에는 그것이 없어 「하모니에게 말하기」 · 새 프로젝트를 둔다(2026-11-10).
 */
const ICON: Readonly<Record<SearchItem["kind"], ReactNode>> = {
    session: <Code aria-hidden />,
    project: <Folder aria-hidden />,
};

const itemPath = (item: SearchItem): string => (item.kind === "session" ? paths.session(item.id) : paths.project(item.id));

function Key({ children }: { readonly children: ReactNode })
{
    return <kbd className="rounded border border-border px-1.5 font-sans text-[length:var(--ui-text-xs)] text-muted-foreground">{children}</kbd>;
}

export function SearchDialog({ open, onOpenChange, items, onCreateProject }: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly items: ReadonlyArray<SearchItem>;
    /** 「새 프로젝트」를 선택하면 검색 다이얼로그를 닫고 「새 프로젝트」 다이얼로그를 연다. 비우면 프로젝트 화면으로 간다 */
    readonly onCreateProject?: () => void;
})
{
    const router = useRouter();
    const [, startTransition] = useTransition();
    const [tab, setTab] = useState<SearchTab>("all");
    const [query, setQuery] = useState("");
    const [highlighted, setHighlighted] = useState("");
    const [menuFor, setMenuFor] = useState<string | null>(null);
    const tabs = useRef<HTMLDivElement>(null);

    const close = (): void =>
    {
        setQuery("");
        setMenuFor(null);
        onOpenChange(false);
    };

    const go = (path: string): void =>
    {
        close();
        router.push(path);
    };

    const pin = (item: SearchItem): void =>
    {
        // ⚠ 액션이 끝나면 `refresh()` 로 서버가 셸을 다시 그려 사이드바의 고정 그룹이 맞춰진다
        startTransition(async () =>
        {
            await (item.kind === "session" ? pinSessionAction(item.id, !item.pinned) : pinProjectAction(item.id, !item.pinned));
        });
        setMenuFor(null);
    };

    const copy = (item: SearchItem): void =>
    {
        void navigator.clipboard?.writeText(new URL(itemPath(item), window.location.origin).href).catch(() => undefined);
        setMenuFor(null);
    };

    const onKeyDown = (event: KeyboardEvent): void =>
    {
        if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && query === "")
        {
            event.preventDefault();
            setTab((current) => nextTab(current, event.key === "ArrowRight" ? 1 : -1));
        }
        else if (event.key === "/" && query === "")
        {
            event.preventDefault();
            tabs.current?.querySelector<HTMLButtonElement>("[aria-selected=true]")?.focus();
        }
        else if (event.key === "Tab" && !event.shiftKey)
        {
            event.preventDefault();
            putDraft(query);
            go(paths.sessions());
        }
        else if (event.key === "Enter" && event.altKey)
        {
            event.preventDefault();
            setMenuFor(highlighted === "" ? null : highlighted);
        }
    };

    const recent = recentItems(items, tab, query);

    return (
        <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
            <DialogContent showCloseButton={false} className="top-[12%] max-w-3xl translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-3xl">
                <DialogTitle className="sr-only">검색</DialogTitle>
                <Command value={highlighted} onValueChange={setHighlighted} onKeyDown={onKeyDown} loop>
                    <div className="flex items-center gap-2 px-4 pt-3">
                        <div className="min-w-0 flex-1">
                            <CommandInput aria-label="검색" placeholder="검색" value={query} onValueChange={setQuery} />
                        </div>
                        <button type="button" aria-label="닫기" className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={close}><X className="size-4" aria-hidden /></button>
                    </div>
                    <div ref={tabs} role="tablist" aria-label="유형" className="flex gap-1 border-b border-border px-3 py-2">
                        {SEARCH_TABS.map((candidate) => (
                            <button
                                key={candidate.key}
                                type="button"
                                role="tab"
                                aria-selected={candidate.key === tab}
                                className={`rounded-md px-3 py-1 text-[length:var(--ui-text-sm)] ${candidate.key === tab ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                                onClick={() => setTab(candidate.key)}
                            >
                                {candidate.label}
                            </button>
                        ))}
                    </div>
                    <CommandList className="max-h-[60vh] px-2 py-2">
                        <CommandEmpty>찾는 것이 없어요.</CommandEmpty>
                        {recent.length === 0
                            ? null
                            : (
                                <CommandGroup heading="최근 항목">
                                    {recent.map((item) => (
                                        <CommandItem key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`} keywords={[item.title]} className="group" onSelect={() => go(itemPath(item))}>
                                            {ICON[item.kind]}
                                            <span className="min-w-0 flex-1 truncate">{item.title}</span>
                                            <DropdownMenu open={menuFor === `${item.kind}:${item.id}`} onOpenChange={(next) => setMenuFor(next ? `${item.kind}:${item.id}` : null)}>
                                                <DropdownMenuTrigger
                                                    render={<button type="button" aria-label={`${item.title} 더 보기`} className="rounded p-0.5 opacity-0 group-data-[selected=true]:opacity-100" onClick={(event) => event.stopPropagation()} />}
                                                >
                                                    <MoreHorizontal className="size-4" aria-hidden />
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem onClick={() => go(itemPath(item))}>열기</DropdownMenuItem>
                                                    <DropdownMenuItem onClick={() => pin(item)}>{item.pinned ? "고정 해제" : "고정"}</DropdownMenuItem>
                                                    <DropdownMenuItem onClick={() => copy(item)}>링크 복사</DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                            <span aria-hidden className="text-muted-foreground opacity-0 group-data-[selected=true]:opacity-100">↵</span>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            )}
                        {screenItems(tab).length === 0
                            ? null
                            : (
                                <CommandGroup heading="화면">
                                    {screenItems(tab).map((screen) => (
                                        <CommandItem key={screen.href} value={`screen:${screen.href}`} keywords={[screen.label]} onSelect={() => go(screen.href)}><Bot aria-hidden />{screen.label}</CommandItem>
                                    ))}
                                </CommandGroup>
                            )}
                        {showsActions(tab)
                            ? (
                                <CommandGroup heading="작업">
                                    <CommandItem value="action:new-session" keywords={["하모니에게 말하기", "하모니"]} onSelect={() => go(paths.sessions())}><Plus aria-hidden />하모니에게 말하기</CommandItem>
                                    <CommandItem value="action:new-project" keywords={["새 프로젝트"]} onSelect={() => (onCreateProject === undefined ? go(paths.projects()) : (close(), onCreateProject()))}><Folder aria-hidden />새 프로젝트</CommandItem>
                                </CommandGroup>
                            )
                            : null}
                    </CommandList>
                    <div data-slot="search-keys" className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border px-4 py-2.5 text-[length:var(--ui-text-xs)] text-muted-foreground">
                        <span className="flex items-center gap-1.5">닫기 <Key>Esc</Key></span>
                        <span className="flex items-center gap-1.5">유형 변경 <Key>←</Key><Key>→</Key></span>
                        <span className="flex items-center gap-1.5">필터 <Key>/</Key></span>
                        <span className="flex items-center gap-1.5">작업 <Key>⌥</Key><Key>↵</Key></span>
                        <span className="ml-auto flex items-center gap-1.5">작성 <Key>Tab</Key></span>
                    </div>
                </Command>
            </DialogContent>
        </Dialog>
    );
}
