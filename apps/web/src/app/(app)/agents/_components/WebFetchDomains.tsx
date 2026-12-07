"use client";

import { useId, useState } from "react";

import { webFetchDomains, withWebFetchDomains, type AgentConfig } from "@os-playground/agents";
import { Textarea } from "@os-playground/ui/components/textarea";

/**
 * 기본 제공 도구 › `web_fetch` 아래의 허용 도메인 칸. 줄이나 쉼표로 나누어 적는다. 비우면 모든 주소를 가져올 수 있다.
 *
 * ⚠ 에이전트 정의에만 적고 이 창의 실행(클로드 코드)에는 아직 넘기지 않는다. 칸의 글은 이 컴포넌트가 따로 들고(적는 도중에 줄바꿈이 삭제되지 않게), 에이전트 정의에는 걷은 도메인만 쓴다.
 */
export function WebFetchDomains({ config, onChange }: { readonly config: AgentConfig; readonly onChange: (config: AgentConfig) => void })
{
    const id = useId();
    const [text, setText] = useState(() => webFetchDomains(config).join("\n"));

    return (
        <li className="flex flex-col gap-1.5 border-t border-border bg-muted/20 px-4 py-3">
            <label htmlFor={id} className="text-[length:var(--ui-text-sm)]">web_fetch 허용 도메인</label>
            <Textarea
                id={id}
                rows={2}
                className="font-mono"
                placeholder="docs.example.com"
                value={text}
                onChange={(event) =>
                {
                    setText(event.target.value);
                    onChange(withWebFetchDomains(config, event.target.value.split(/[\s,]+/)));
                }}
            />
            <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">줄이나 쉼표로 나눠 적어요. 비워 두면 모든 주소를 가져와요.</span>
        </li>
    );
}
