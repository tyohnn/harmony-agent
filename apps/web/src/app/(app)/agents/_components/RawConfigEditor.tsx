"use client";

import { useId, useState } from "react";

import type { AgentConfig, ManagedAgentsBody } from "@os-playground/agents";
import { Textarea } from "@os-playground/ui/components/textarea";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { parseRawConfig } from "@/lib/rawConfig";

/**
 * 구성 › 원본. 설정을 Managed Agents 의 요청 본문으로 펼친 JSON 으로 보이고 고칠 수 있다(저장소에 YAML 라이브러리가 없어 JSON 이다).
 *
 * ⚠ 펼친 칸(`mcp_servers` · `mcp_toolset` · `skills`)은 에이전트 정의의 앱에서 지은 것이라 고쳐도 남지 않는다. 읽을 때 버려진다(`parseRawConfig`).
 * ⚠ 맞는 글만 초안(`onValid`)으로 흐른다. 틀린 글은 칸 아래에 이유를 보이고 초안은 그대로 둔다. 칸의 글은 이 편집기가 따로 들고 있어서
 *    고치는 도중에 초안이 다시 써 주지 않는다. 「렌더링됨」으로 갔다 오면 초안에서 다시 짓는다(편집기가 다시 선다).
 */
export function RawConfigEditor({ body, readOnly, title, onValid }: { readonly body: ManagedAgentsBody; readonly readOnly: boolean; readonly title: string; readonly onValid: (config: AgentConfig) => void })
{
    const id = useId();
    const [text, setText] = useState(() => JSON.stringify(body, null, 2));
    const [error, setError] = useState<string | undefined>(undefined);

    return (
        <div className="flex flex-col gap-2 py-4">
            <label htmlFor={id} className="font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{title}</label>
            <Textarea
                id={id}
                rows={24}
                spellCheck={false}
                readOnly={readOnly}
                className="font-mono"
                value={text}
                {...invalidProps(`${id}-error`, error)}
                onChange={(event) =>
                {
                    setText(event.target.value);

                    const result = parseRawConfig(event.target.value);

                    if (result.ok)
                    {
                        setError(undefined);
                        onValid(result.config);
                    }
                    else
                    {
                        setError(result.error);
                    }
                }}
            />
            {error === undefined ? null : <FieldError id={`${id}-error`}>{error}</FieldError>}
        </div>
    );
}
