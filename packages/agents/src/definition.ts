import { Schema } from "effect";

/**
 * 정의. Managed Agents 의 Agent 처럼 버전이 쌓이는 설정이다(`POST /v1/agents` · `POST /v1/agents/{id}`).
 *
 * ⚠ **칸은 Managed Agents 의 것을 빌린다.** 이름 · 설명 · 모델(`{id, effort}`) · 시스템 프롬프트 · 도구와 권한 정책 ·
 *    MCP 서버 · 스킬. 여기에 Agent SDK 의 권한 방식과 훅을 더한다. 실행이 Anthropic 컨테이너가 아니라 클로드 코드이기 때문이다.
 * ⚠ **바꾸면 새 버전이 선다.** 버전은 1 부터 차례로 붙고, 지난 버전은 고치지 않는다. 아무것도 바뀌지 않은 고침은 지금 버전을
 *    그대로 돌려준다. 고칠 때 버전을 주면 지금 버전과 다를 때 거절한다(낙관적 동시성).
 * ⚠ 도구의 권한 정책은 Managed Agents 의 `always_allow` · `always_ask` 에 `never` 를 더했다. 정책이 없는 도구는 권한 방식이 정한다.
 */
export const ToolPolicy = Schema.Literals(["always_allow", "always_ask", "never"]);

export type ToolPolicy = typeof ToolPolicy.Type;

export const PermissionMode = Schema.Literals(["auto", "default", "acceptEdits", "plan", "bypassPermissions"]);

export const McpServer = Schema.Union([
    Schema.Struct({ name: Schema.String, type: Schema.Literal("stdio"), command: Schema.String, args: Schema.optionalKey(Schema.Array(Schema.String)) }),
    Schema.Struct({ name: Schema.String, type: Schema.Literal("http"), url: Schema.String }),
]);

export const AgentConfig = Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    model: Schema.Struct({ id: Schema.String, effort: Schema.optionalKey(Schema.String) }),
    system: Schema.optionalKey(Schema.String),
    tools: Schema.Array(Schema.Struct({ name: Schema.String, policy: ToolPolicy })),
    permissionMode: Schema.optionalKey(PermissionMode),
    mcpServers: Schema.Array(McpServer),
    skills: Schema.Array(Schema.String),
    /** Agent SDK 훅. 사건 이름과 부를 명령 */
    hooks: Schema.Array(Schema.Struct({ event: Schema.String, command: Schema.String })),
});

export type AgentConfig = typeof AgentConfig.Type;

export const decodeAgentConfig = Schema.decodeUnknownOption(AgentConfig);

export interface Agent
{
    readonly id: string;
    readonly tenantId: string;
    /** 지금 버전. 1 부터 */
    readonly version: number;
    readonly config: AgentConfig;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly archived: boolean;
}

export interface AgentVersion
{
    readonly agentId: string;
    readonly version: number;
    readonly config: AgentConfig;
    readonly createdAt: string;
}

/** 칸의 차례가 달라도 같은 설정이면 같다고 본다. 고침이 새 버전을 세울지 정한다 */
const canonical = (value: unknown): unknown =>
{
    if (Array.isArray(value))
    {
        return value.map(canonical);
    }

    if (typeof value === "object" && value !== null)
    {
        return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, canonical(item)]));
    }

    return value;
};

export const sameConfig = (left: AgentConfig, right: AgentConfig): boolean => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

export type UpdateOutcome =
    | { readonly kind: "unchanged" }
    | { readonly kind: "conflict"; readonly current: number }
    | { readonly kind: "created"; readonly version: number };

/** 고침의 결과. 버전을 주었는데 지금과 다르면 같은 설정이어도 거절한다(Managed Agents 와 같다) */
export const updateOutcome = (current: AgentVersion, next: AgentConfig, expected?: number): UpdateOutcome =>
{
    if (expected !== undefined && expected !== current.version)
    {
        return { kind: "conflict", current: current.version };
    }

    return sameConfig(current.config, next) ? { kind: "unchanged" } : { kind: "created", version: current.version + 1 };
};

/** 빈 정의. 모델만 고르면 클로드 코드의 기본 세션과 같다 */
export const blankConfig = (name: string, model = "opus-5.5"): AgentConfig => ({ name, model: { id: model }, tools: [], mcpServers: [], skills: [], hooks: [] });
