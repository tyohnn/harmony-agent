"use client";

import { createContext, use, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@os-playground/ui/components/collapsible";
import { Input } from "@os-playground/ui/components/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { ChevronDown } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

/**
 * AI Elements 의 Web Preview(`npx ai-elements@latest add web-preview`, https://registry.ai-sdk.dev/web-preview.json)를
 * 이 저장소의 ui 위로 옮긴 것. 조각의 이름과 구조는 그대로 두고 아래만 바꿨다.
 *
 * - Radix 의 `asChild` 대신 Base UI 의 `render` 로 버튼을 끼운다. 아이콘은 `@os-playground/ui/icons` 의 의미 이름이다.
 * - `WebPreview` 가 `url` 도 받는다. 주면 주소는 항상 그 값이고(자리의 브라우저에 지금 떠 있는 주소), 주소 줄은 적는 동안만 적은 텍스트를 보인다.
 * - `WebPreviewBody` 는 `children` 만 그린다. 원본의 iframe 은 들이지 않았다. 자리의 브라우저는 스트림을 캔버스에 그리고, iframe 이 필요해지면
 *   드라이브 링크 패널의 sandbox 규칙(셸과 같은 출처를 넣지 않는다)에 맞춰 따로 들인다.
 * - 콘솔의 문구와 시각의 모양은 `labels` · `formatTime` 으로 받는다. 화면의 문구를 여기에 적지 않고, 보는 사람 브라우저의 언어를 따르지 않는다.
 * - 크기는 원본의 것(주소 줄 `h-8`)을 둔다. 이 저장소의 `Input` 에는 `size` 가 없다.
 * - 콘솔을 밖의 메뉴가 여닫도록 `useWebPreview` 를 내보낸다.
 */
interface WebPreviewContextValue
{
    readonly url: string;
    readonly setUrl: (url: string) => void;
    readonly consoleOpen: boolean;
    readonly setConsoleOpen: (open: boolean) => void;
}

const WebPreviewContext = createContext<WebPreviewContextValue | null>(null);

export const useWebPreview = (): WebPreviewContextValue =>
{
    const context = use(WebPreviewContext);

    if (context === null)
    {
        throw new Error("WebPreview 의 조각은 WebPreview 안에 둔다");
    }

    return context;
};

type WebPreviewProps = ComponentProps<"div"> & {
    readonly defaultUrl?: string;
    /** 밖에서 정하는 주소. 주면 주소는 이 값을 따른다 */
    readonly url?: string;
    readonly onUrlChange?: (url: string) => void;
};

export function WebPreview({ className, children, defaultUrl = "", url: controlled, onUrlChange, ...props }: WebPreviewProps)
{
    const [own, setOwn] = useState(defaultUrl);
    const [consoleOpen, setConsoleOpen] = useState(false);

    const setUrl = (next: string): void =>
    {
        setOwn(next);
        onUrlChange?.(next);
    };

    return (
        <WebPreviewContext value={{ url: controlled ?? own, setUrl, consoleOpen, setConsoleOpen }}>
            <div data-slot="web-preview" className={cn("flex size-full flex-col rounded-lg border bg-card", className)} {...props}>
                {children}
            </div>
        </WebPreviewContext>
    );
}

export function WebPreviewNavigation({ className, children, ...props }: ComponentProps<"div">)
{
    return (
        <div data-slot="web-preview-navigation" className={cn("flex items-center gap-1 border-b p-2", className)} {...props}>
            {children}
        </div>
    );
}

type WebPreviewNavigationButtonProps = ComponentProps<typeof Button> & {
    /** 버튼의 이름. 풍선 도움말과 `aria-label` 에 함께 쓴다 */
    readonly tooltip: string;
};

export function WebPreviewNavigationButton({ tooltip, children, className, ...props }: WebPreviewNavigationButtonProps)
{
    return (
        <Tooltip>
            <TooltipTrigger
                render={<Button type="button" variant="ghost" size="icon-sm" aria-label={tooltip} className={cn("hover:text-foreground", className)} {...props} />}
            >
                {children}
            </TooltipTrigger>
            <TooltipContent side="bottom">{tooltip}</TooltipContent>
        </Tooltip>
    );
}

type WebPreviewUrlProps = Omit<ComponentProps<typeof Input>, "value" | "defaultValue">;

/** 주소 줄. 적는 동안만 적은 텍스트를 보이고, Enter 로 보내거나 Escape · 포커스를 떠나면 지금 주소로 돌아온다 */
export function WebPreviewUrl({ onChange, onKeyDown, onBlur, className, ...props }: WebPreviewUrlProps)
{
    const { url, setUrl } = useWebPreview();
    const [draft, setDraft] = useState<string | null>(null);

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void =>
    {
        if (event.key === "Enter" && !event.nativeEvent.isComposing)
        {
            event.preventDefault();
            setDraft(null);
            setUrl(event.currentTarget.value);
        }
        else if (event.key === "Escape")
        {
            setDraft(null);
        }

        onKeyDown?.(event);
    };

    return (
        <Input
            data-slot="web-preview-url"
            className={cn("h-8 min-w-0 flex-1 text-sm", className)}
            value={draft ?? url}
            onChange={(event) =>
            {
                setDraft(event.target.value);
                onChange?.(event);
            }}
            onKeyDown={handleKeyDown}
            onBlur={(event) =>
            {
                setDraft(null);
                onBlur?.(event);
            }}
            {...props}
        />
    );
}

/** 화면 영역. `children` 을 그리고 `loading` 을 그 위에 겹친다 */
export function WebPreviewBody({ children, loading }: { readonly children: ReactNode; readonly loading?: ReactNode })
{
    return (
        <div data-slot="web-preview-body" className="relative min-h-0 flex-1">
            {children}
            {loading}
        </div>
    );
}

export interface WebPreviewLog
{
    readonly level: "log" | "warn" | "error";
    readonly message: string;
    readonly timestamp: Date;
}

type WebPreviewConsoleProps = Omit<ComponentProps<typeof Collapsible>, "children"> & {
    readonly logs?: ReadonlyArray<WebPreviewLog>;
    readonly labels: { readonly title: string; readonly empty: string };
    readonly formatTime?: (timestamp: Date) => string;
    readonly children?: ReactNode;
};

export function WebPreviewConsole({ className, logs = [], labels, formatTime = (timestamp) => timestamp.toLocaleTimeString(), children, ...props }: WebPreviewConsoleProps)
{
    const { consoleOpen, setConsoleOpen } = useWebPreview();

    return (
        <Collapsible
            data-slot="web-preview-console"
            className={cn("shrink-0 border-t bg-muted/50 font-mono text-sm", className)}
            open={consoleOpen}
            onOpenChange={(open) => setConsoleOpen(open)}
            {...props}
        >
            <CollapsibleTrigger render={<Button variant="ghost" className="w-full justify-between rounded-none font-medium hover:bg-muted/50" />}>
                {labels.title}
                <ChevronDown className={cn("size-4 transition-transform duration-200", consoleOpen && "rotate-180")} aria-hidden />
            </CollapsibleTrigger>
            <CollapsibleContent className="px-4 pb-3">
                <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                    {logs.length === 0
                        ? <p className="text-muted-foreground">{labels.empty}</p>
                        : logs.map((log, index) => (
                            <div
                                key={`${log.timestamp.getTime()}-${index}`}
                                data-level={log.level}
                                className={cn(
                                    "text-xs break-words",
                                    log.level === "error" && "text-destructive",
                                    log.level === "warn" && "text-warning",
                                    log.level === "log" && "text-foreground",
                                )}
                            >
                                <span className="text-muted-foreground">{formatTime(log.timestamp)}</span>{" "}
                                {log.message}
                            </div>
                        ))}
                    {children}
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
}
