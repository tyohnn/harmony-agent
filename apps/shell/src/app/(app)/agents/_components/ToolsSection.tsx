"use client";

import { agentToolset, BUILTIN_TOOLS, toolEnabled, withAgentToolset, withoutAgentToolset, withToolEnabled, type AgentConfig } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Switch } from "@os-playground/ui/components/switch";
import { Briefcase, Plus, X } from "@os-playground/ui/icons";

import { WebFetchDomains } from "./WebFetchDomains";

/**
 * 구성 › 도구. 기본 제공 도구 카드(`agent_toolset_20260401`)에서 도구마다 켜고 끄고, `web_fetch` 의 허용 도메인을 적는다.
 *
 * ⚠ **도구 권한은 여기서 정하지 않는다**(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`).
 *    도구마다 자동 · 늘 허용 · 늘 묻기 · 끄기는 고용한 에이전트 상세의 「도구 권한」 탭이 정한다. 여기서 끈 도구는 고용한 에이전트가 되살리지 못한다.
 * ⚠ MCP 서버 · 커스텀 도구는 걷었다. 바깥 도구는 「앱」 칸에서 조직이 설치한 앱으로 더한다.
 */
export function ToolsSection({ config, readOnly, onChange }: {
    readonly config: AgentConfig;
    readonly readOnly: boolean;
    readonly onChange: (config: AgentConfig) => void;
})
{
    const toolset = agentToolset(config);

    const change = (next: AgentConfig): void =>
    {
        if (!readOnly)
        {
            onChange(next);
        }
    };

    if (toolset === undefined)
    {
        return <Button type="button" variant="outline" className="w-fit" disabled={readOnly} onClick={() => change(withAgentToolset(config))}><Plus data-icon="inline-start" aria-hidden />기본 제공 도구 추가</Button>;
    }

    return (
        <Card data-slot="toolset" className="gap-0 py-0">
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                <Briefcase className="size-5 text-muted-foreground" aria-hidden />
                <div className="flex flex-col">
                    <span className="font-medium">기본 제공 도구</span>
                    <span className="font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{toolset.type}</span>
                </div>
                <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" aria-label="기본 제공 도구 제거" disabled={readOnly} onClick={() => change(withoutAgentToolset(config))}><X aria-hidden /></Button>
            </div>
            <ul aria-label="기본 제공 도구" className="flex flex-col">
                {BUILTIN_TOOLS.flatMap((tool) =>
                {
                    const on = toolEnabled(config, tool.name);

                    return [
                        <li key={tool.name} className="flex items-center gap-4 border-t border-border px-4 py-2 first:border-t-0">
                            <span className="w-24 font-mono text-[length:var(--ui-text-sm)]">{tool.name}</span>
                            <span className="flex-1 truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{tool.label}</span>
                            <Switch aria-label={`${tool.name} 켜기`} checked={on} disabled={readOnly} onCheckedChange={(next) => change(withToolEnabled(config, tool.name, next))} />
                        </li>,
                        ...(tool.name === "web_fetch" && on ? [<WebFetchDomains key="web_fetch_domains" config={config} onChange={change} />] : []),
                    ];
                })}
            </ul>
        </Card>
    );
}
