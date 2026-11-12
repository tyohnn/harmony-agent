"use client";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { MoreHorizontal, Plus, Terminal, X } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { useWebPreview } from "@/components/ai-elements/web-preview";
import { tabLabel, type BrowserTab } from "@/lib/browserStream";

/**
 * 「브라우저」 사이드 패널의 탭 줄. 자리의 브라우저의 탭(스트림의 `tabs`)을 그대로 세우고, 선택 · 닫기 · 새 탭은 사이드 패널이 커널에 시킨다.
 *
 * ⚠ 탭이 아직 없으면(열리는 중) 빈 「새 탭」 하나를 세워 줄의 높이와 자리가 바뀌지 않게 한다.
 * ⚠ 마지막 탭은 닫지 않는다. 닫으면 데몬이 붙든 쪽이 사라져 에이전트의 다음 명령이 실패한다.
 * ⚠ 콘솔은 ⋯ 메뉴가 여닫는다. 열면 사이드 패널 아래에 서고, 닫으면 자리를 차지하지 않는다.
 */
const NEW_TAB = "새 탭";

interface BrowserTabsProps
{
    readonly tabs: ReadonlyArray<BrowserTab>;
    readonly disabled: boolean;
    readonly onSelect: (id: string) => void;
    readonly onClose: (id: string) => void;
    readonly onNew: () => void;
}

export function BrowserTabs({ tabs, disabled, onSelect, onClose, onNew }: BrowserTabsProps)
{
    const shown: ReadonlyArray<BrowserTab> = tabs.length === 0 ? [{ id: undefined, title: "", url: "", active: true }] : tabs;
    const closable = tabs.length > 1;

    return (
        <div data-slot="browser-tabs" className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
            <div role="tablist" aria-label="탭" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                {shown.map((tab, index) =>
                {
                    const label = tabLabel(tab, NEW_TAB);
                    const id = tab.id;

                    return (
                        <div
                            key={id ?? `tab-${index}`}
                            className={cn(
                                "group flex h-7 max-w-44 min-w-0 shrink-0 items-center rounded-md text-[length:var(--ui-text-sm)]",
                                tab.active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60",
                            )}
                        >
                            <button
                                type="button"
                                role="tab"
                                aria-selected={tab.active}
                                title={tab.url === "" ? label : tab.url}
                                disabled={disabled || id === undefined || tab.active}
                                className="min-w-0 truncate py-1 pl-2.5 pr-1 text-left disabled:cursor-default"
                                onClick={() => (id === undefined ? undefined : onSelect(id))}
                            >
                                {label}
                            </button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`${label} 닫기`}
                                disabled={disabled || !closable || id === undefined}
                                className="mr-0.5 shrink-0 text-muted-foreground hover:text-foreground"
                                onClick={() => (id === undefined ? undefined : onClose(id))}
                            >
                                <X aria-hidden />
                            </Button>
                        </div>
                    );
                })}
                <Button type="button" variant="ghost" size="icon-sm" aria-label="새 탭" disabled={disabled} className="shrink-0 text-muted-foreground" onClick={onNew}>
                    <Plus aria-hidden />
                </Button>
            </div>
            <BrowserMenu />
        </div>
    );
}

function BrowserMenu()
{
    const { consoleOpen, setConsoleOpen } = useWebPreview();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="브라우저 메뉴" className="shrink-0 text-muted-foreground" />}>
                <MoreHorizontal aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuCheckboxItem checked={consoleOpen} onCheckedChange={(checked) => setConsoleOpen(checked)}>
                    <Terminal aria-hidden />
                    콘솔
                </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
