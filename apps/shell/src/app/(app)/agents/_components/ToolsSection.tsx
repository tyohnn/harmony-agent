"use client";

import { useEffect, useState } from "react";

import {
    agentToolset,
    BUILTIN_TOOLS,
    customTools,
    mcpChoice,
    TOOL_CHOICES,
    toolChoice,
    withAgentToolset,
    withAllTools,
    withCustomTool,
    withMcpChoice,
    withMcpServer,
    withoutAgentToolset,
    withoutCustomTool,
    withoutMcpServer,
    withToolChoice,
    type AgentConfig,
    type ToolChoice,
} from "@os-playground/agents";
import { agentChoiceWidens, orgLimitText, type OrgLimit } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Briefcase, ChevronDown, ChevronRight, CircleCheck, Globe, MessageCircleQuestion, MoreHorizontal, OctagonX, Plus, Code, X, Zap } from "@os-playground/ui/icons";

import { Hint } from "@/components/form/InfoTip";
import { ErrorText } from "@/components/screen/ErrorText";
import { limitOfServer } from "@/lib/toolPermissions";
import { readTenantToolPermissions, type TenantToolPermissions } from "@/lib/toolPermissionsApi";

import { McpPicker } from "./McpPicker";
import { WebFetchDomains } from "./WebFetchDomains";

/**
 * 구성 › 도구. Console 을 따른다: 기본 제공 도구 카드(`agent_toolset_20260401`)의 도구마다 ⚡ 자동 · ✓ 늘 허용 · ✋ 늘 묻기 ·
 * ⊗ 끄기, 한 메뉴로 모두 바꾸기(도구마다 다르면 「섞여 있음」), MCP 서버 카드(주소 · 연결 · 빼기 · 도구 권한), 「MCP 서버 추가」 · 「커스텀 도구 추가」.
 *
 * ⚠ MCP 서버의 OAuth 연결은 자격 증명 보관소가 서면 단다. 누를 수 없는 단추는 세우지 않는다.
 * ⚠ MCP 서버가 내놓는 도구의 수는 연결해야 알 수 있어 세지 않는다. 권한은 서버 전체에 건다.
 */
const ICONS: Readonly<Record<ToolChoice, typeof Zap>> = { auto: Zap, always_allow: CircleCheck, always_ask: MessageCircleQuestion, off: OctagonX };

/** 권한 아이콘에 다는 짧은 설명 */
const CHOICE_HINTS: Readonly<Record<ToolChoice, string>> = {
    auto: "정해진 기본 방식을 따라요.",
    always_allow: "묻지 않고 늘 실행해요.",
    always_ask: "실행하기 전에 늘 허락을 물어봐요.",
    off: "이 도구를 에이전트에게 주지 않아요.",
};

const labelOf = (choice: ToolChoice): string => TOOL_CHOICES.find((item) => item.key === choice)?.label ?? choice;

function ChoiceButtons({ tool, value, onChange }: { readonly tool: string; readonly value: ToolChoice; readonly onChange: (choice: ToolChoice) => void })
{
    return (
        <div role="radiogroup" aria-label={`${tool} 권한`} className="flex gap-0.5">
            {TOOL_CHOICES.map((choice) =>
            {
                const Icon = ICONS[choice.key];

                return (
                    <Hint key={choice.key} content={`${choice.label}: ${CHOICE_HINTS[choice.key]}`}>
                        <Button type="button" role="radio" aria-checked={value === choice.key} aria-label={choice.label} variant={value === choice.key ? "secondary" : "ghost"} size="icon-sm" onClick={() => onChange(choice.key)}>
                            <Icon aria-hidden />
                        </Button>
                    </Hint>
                );
            })}
        </div>
    );
}

function ChoiceMenu({ label, value, onChange, limit }: { readonly label: string; readonly value: ToolChoice | "mixed"; readonly onChange: (choice: ToolChoice) => void; readonly limit?: OrgLimit })
{
    const Icon = value === "mixed" ? MoreHorizontal : ICONS[value];

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="secondary" size="sm" aria-label={label} />}>
                <Icon data-icon="inline-start" aria-hidden />
                {value === "mixed" ? "섞여 있음" : labelOf(value)}
                <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {TOOL_CHOICES.map((choice) =>
                {
                    const ItemIcon = ICONS[choice.key];

                    return <DropdownMenuItem key={choice.key} disabled={limit !== undefined && agentChoiceWidens(choice.key, limit)} onClick={() => onChange(choice.key)}><ItemIcon aria-hidden />{choice.label}</DropdownMenuItem>;
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function ToolsSection({ config, readOnly, onChange }: { readonly config: AgentConfig; readonly readOnly: boolean; readonly onChange: (config: AgentConfig) => void })
{
    const [open, setOpen] = useState(true);
    const [adding, setAdding] = useState<"mcp" | "custom" | null>(null);
    const [server, setServer] = useState({ name: "", url: "" });
    const [custom, setCustom] = useState({ name: "", description: "", schema: "{\n  \"type\": \"object\",\n  \"properties\": {}\n}" });
    const [error, setError] = useState<string | null>(null);
    const [org, setOrg] = useState<TenantToolPermissions>([]);
    const toolset = agentToolset(config);
    const choices = BUILTIN_TOOLS.map((tool) => toolChoice(config, tool.name));
    const uniform = choices.every((choice) => choice === choices[0]) ? (choices[0] ?? "auto") : "mixed";
    useEffect(() =>
    {
        void readTenantToolPermissions().then((sent) => setOrg(sent.ok ? sent.value : []));
    }, []);

    const change = (next: AgentConfig): void =>
    {
        if (!readOnly)
        {
            onChange(next);
        }
    };

    return (
        <fieldset disabled={readOnly} className="flex flex-col gap-4">
            {toolset === undefined
                ? <Button type="button" variant="outline" className="w-fit" onClick={() => change(withAgentToolset(config))}><Plus data-icon="inline-start" aria-hidden />기본 제공 도구 추가</Button>
                : (
                    <Card data-slot="toolset" className="gap-0 py-0">
                        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                            <Briefcase className="size-5 text-muted-foreground" aria-hidden />
                            <div className="flex flex-col">
                                <span className="font-medium">기본 제공 도구</span>
                                <span className="font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{toolset.type}</span>
                            </div>
                            <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" aria-label="기본 제공 도구 빼기" onClick={() => change(withoutAgentToolset(config))}><X aria-hidden /></Button>
                        </div>
                        <div className="flex items-center gap-2 px-4 py-2">
                            <button type="button" aria-expanded={open} className="flex items-center gap-2" onClick={() => setOpen((current) => !current)}>
                                {open ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                                도구 권한
                                <span className="rounded bg-muted px-1.5 text-[length:var(--ui-text-xs)] tabular-nums">{BUILTIN_TOOLS.length}</span>
                            </button>
                            <div className="ml-auto"><ChoiceMenu label="모든 도구 권한" value={uniform} onChange={(choice) => change(withAllTools(config, choice))} /></div>
                        </div>
                        {open
                            ? (
                                <ul className="flex flex-col">
                                    {BUILTIN_TOOLS.flatMap((tool, index) => [
                                        <li key={tool.name} className="flex items-center gap-4 border-t border-border px-4 py-2">
                                            <span className="w-24 font-mono text-[length:var(--ui-text-sm)]">{tool.name}</span>
                                            <span className="flex-1 truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{tool.label}</span>
                                            <ChoiceButtons tool={tool.name} value={choices[index] ?? "auto"} onChange={(choice) => change(withToolChoice(config, tool.name, choice))} />
                                        </li>,
                                        ...(tool.name === "web_fetch" && choices[index] !== "off" ? [<WebFetchDomains key="web_fetch_domains" config={config} onChange={change} />] : []),
                                    ])}
                                </ul>
                            )
                            : null}
                    </Card>
                )}

            {config.mcp_servers.map((mcp) =>
            {
                const limit = limitOfServer(org, mcp);
                const limitText = limit === undefined ? undefined : orgLimitText(limit);

                return (
                    <Card key={mcp.name} data-slot="mcp-server" className="gap-0 py-0">
                        <div className="flex items-center gap-2 px-4 py-3">
                            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-border px-3 py-1.5">
                                <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                                <span className="font-medium">{mcp.name}</span>
                                <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{mcp.url}</span>
                            </div>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label={`${mcp.name} 빼기`} onClick={() => change(withoutMcpServer(config, mcp.name))}><X aria-hidden /></Button>
                        </div>
                        <div className="flex items-center gap-2 border-t border-border px-4 py-2">
                            <span>도구 권한</span>
                            {limitText === undefined ? null : <span data-slot="org-limit" className="text-[length:var(--ui-text-sm)] text-muted-foreground">{limitText}</span>}
                            <div className="ml-auto"><ChoiceMenu label={`${mcp.name} 도구 권한`} value={mcpChoice(config, mcp.name)} onChange={(choice) => change(withMcpChoice(config, mcp.name, choice))} {...(limit === undefined ? {} : { limit })} /></div>
                        </div>
                    </Card>
                );
            })}

            {customTools(config).map((tool) => (
                <Card key={tool.name} data-slot="custom-tool" className="flex-row items-center gap-3 px-4 py-3">
                    <Code className="size-4 text-muted-foreground" aria-hidden />
                    <span className="font-mono">{tool.name}</span>
                    <span className="flex-1 truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{tool.description}</span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`${tool.name} 빼기`} onClick={() => change(withoutCustomTool(config, tool.name))}><X aria-hidden /></Button>
                </Card>
            ))}

            {adding === "mcp"
                ? (
                    <Card className="gap-3 px-4 py-4">
                        <Input aria-label="MCP 서버 이름" placeholder="이름(예: linear)" value={server.name} onChange={(event) => setServer({ ...server, name: event.target.value })} />
                        <Input aria-label="MCP 서버 주소" placeholder="https://mcp.linear.app/mcp" value={server.url} onChange={(event) => setServer({ ...server, url: event.target.value })} />
                        <div className="flex gap-2">
                            <Button type="button" size="sm" disabled={server.name.trim() === "" || !/^https:\/\//.test(server.url.trim())} onClick={() => { change(withMcpServer(config, { name: server.name.trim(), url: server.url.trim() })); setServer({ name: "", url: "" }); setAdding(null); }}>추가</Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(null)}>닫기</Button>
                        </div>
                    </Card>
                )
                : null}
            {adding === "custom"
                ? (
                    <Card className="gap-3 px-4 py-4">
                        <Input aria-label="커스텀 도구 이름" placeholder="이름(예: get_weather)" value={custom.name} onChange={(event) => setCustom({ ...custom, name: event.target.value })} />
                        <Input aria-label="커스텀 도구 설명" placeholder="모델이 언제 이 도구를 부를지 알 수 있는 설명" value={custom.description} onChange={(event) => setCustom({ ...custom, description: event.target.value })} />
                        <Textarea aria-label="입력 스키마" rows={5} className="font-mono" value={custom.schema} onChange={(event) => setCustom({ ...custom, schema: event.target.value })} />
                        {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                        <div className="flex gap-2">
                            <Button
                                type="button"
                                size="sm"
                                disabled={custom.name.trim() === "" || custom.description.trim() === ""}
                                onClick={() =>
                                {
                                    try
                                    {
                                        const parsed: unknown = JSON.parse(custom.schema);

                                        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
                                        {
                                            setError("입력 스키마는 JSON 객체여야 해요.");

                                            return;
                                        }

                                        change(withCustomTool(config, { name: custom.name.trim(), description: custom.description.trim(), input_schema: Object.fromEntries(Object.entries(parsed)) }));
                                        setError(null);
                                        setAdding(null);
                                    }
                                    catch
                                    {
                                        setError("입력 스키마가 올바른 JSON인지 확인해 주세요.");
                                    }
                                }}
                            >
                                추가
                            </Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(null)}>닫기</Button>
                        </div>
                    </Card>
                )
                : null}

            <div className="flex flex-wrap gap-2">
                <McpPicker existing={config.mcp_servers.map((mcp) => mcp.name)} onAdd={(picked) => change(withMcpServer(config, picked))} onManual={() => setAdding("mcp")} />
                <Button type="button" variant="ghost" onClick={() => setAdding("custom")}><Plus data-icon="inline-start" aria-hidden />커스텀 도구 추가</Button>
            </div>
        </fieldset>
    );
}
