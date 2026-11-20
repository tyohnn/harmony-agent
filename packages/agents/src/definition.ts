import { Option, Schema } from "effect";

/**
 * 에이전트 정의. Managed Agents 의 Agent 처럼 버전이 쌓이는 설정이다(`POST /v1/agents` · `POST /v1/agents/{id}`).
 *
 * ⚠ **칸의 이름과 모양은 Managed Agents 의 요청 본문 그대로다**(snake_case). Console 의 「원본」처럼 설정을 그대로 보이고,
 *    나중에 Managed Agents 로 옮길 때 고치지 않고 넘기려는 것이다.
 *    - 도구: `agent_toolset_20260401`(기본 제공 도구 여섯, `toolsets.ts` 의 `BUILTIN_TOOLS`) 하나다. 도구마다 켜기(`enabled`)를 `default_config` 와 `configs` 로 주고,
 *      `web_fetch` 는 허용 도메인(`allowed_domains`)을 더 든다. 멀티에이전트도 Managed Agents 의 칸 그대로이고 이 창의 실행(클로드 코드)에 아직 넘기지 않는다.
 * ⚠ **MCP 서버 · 커스텀 도구 · 스킬 · 도구 권한은 적지 않는다**(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`).
 *    바깥 도구와 스킬은 앱(`apps`)이 들고, Managed Agents 의 `mcp_servers` · `mcp_toolset` · `skills` 는 보일 때 · 실행할 때 펼친다(`definition-body.ts`).
 *    도구 권한(`permission_policy`)은 고용한 에이전트가 정한다(`deployment-tools.ts`). 옛 버전에 이 칸이 남아 있어도 읽히고, 읽을 때 버린다(`decodeAgentConfig` · `storedConfig`).
 * ⚠ **우리가 더한 칸은 다섯이다.** Agent SDK 의 권한 방식(`permission_mode`)과 훅(`hooks`)은 실행이 Anthropic 컨테이너가 아니라
 *    클로드 코드이기 때문이고, 앱(`apps`) · 규칙(`rules`) · 에이전트 정의의 트리거(`triggers`)은 에이전트를 앱 · 약속 · 깨우는 길까지 에이전트 정의로 묶기 때문이다
 *    (2026-11-18, `definition-parts.ts`). 셋은 없어도 되는 칸이라 옛 버전도 그대로 읽힌다.
 * ⚠ **바꾸면 새 버전이 선다.** 버전은 1 부터 차례로 붙고, 지난 버전은 고치지 않는다. 아무것도 바뀌지 않은 고침은 지금 버전을
 *    그대로 돌려준다. 고칠 때 버전을 주면 지금 버전과 다를 때 거절한다(낙관적 동시성).
 */
const ToolDefault = Schema.Struct({ enabled: Schema.optionalKey(Schema.Boolean) });

/** `allowed_domains` 는 `web_fetch` 만 읽는다. 비우면 모든 주소를 가져올 수 있다(Console 의 「허용 도메인」) */
const ToolConfig = Schema.Struct({
    name: Schema.String,
    enabled: Schema.optionalKey(Schema.Boolean),
    allowed_domains: Schema.optionalKey(Schema.Array(Schema.String)),
});

export const AGENT_TOOLSET = "agent_toolset_20260401";

export const AgentToolset = Schema.Struct({
    type: Schema.Literal(AGENT_TOOLSET),
    default_config: Schema.optionalKey(ToolDefault),
    configs: Schema.optionalKey(Schema.Array(ToolConfig)),
});

export type AgentToolset = typeof AgentToolset.Type;

export const PermissionMode = Schema.Literals(["auto", "default", "acceptEdits", "plan", "bypassPermissions"]);

/** 맡길 수 있는 에이전트의 명단 한 칸. 저장한 에이전트의 번호이거나 자기 자신이다 */
const PredefinedAgent = Schema.Union([Schema.String, Schema.Struct({ type: Schema.Literal("self") })]);

const Switch = Schema.Struct({ type: Schema.Literals(["enabled", "disabled"]), predefined_agents: Schema.optionalKey(Schema.Array(PredefinedAgent)) });

/** 멀티에이전트(`multiagent_20261001`). 워크플로 · 서브에이전트 · 어드바이저를 켜고 끈다 */
export const Multiagent = Schema.Struct({
    type: Schema.Literal("multiagent_20261001"),
    workflows: Schema.optionalKey(Switch),
    subagents: Schema.optionalKey(Schema.Struct({
        type: Schema.Literals(["enabled", "disabled"]),
        predefined_agents: Schema.optionalKey(Schema.Array(PredefinedAgent)),
    })),
    advisor: Schema.optionalKey(Schema.Struct({ type: Schema.Literals(["enabled", "disabled"]), model: Schema.optionalKey(Schema.String) })),
});

export type Multiagent = typeof Multiagent.Type;

/** 에이전트 정의의 스케줄러 트리거. 다섯 칸 cron 을 그 시간대의 벽시계로 맞춘다(`cron.ts`) */
export const ScheduleTrigger = Schema.Struct({ kind: Schema.Literal("schedule"), cron: Schema.String, timezone: Schema.String, message: Schema.String });

/** 에이전트 정의의 웹훅 트리거. 주소는 프로젝트가 소유하므로 여기에는 보낼 말만 있다 */
export const WebhookTrigger = Schema.Struct({ kind: Schema.Literal("webhook"), message: Schema.String });

/** 에이전트 정의의 앱 이벤트 트리거. 설치한 앱의 번호와 그 앱이 내는 MCP Events 의 이름이다. 구독은 프로젝트의 트리거가 갖는다 */
export const AppEventTrigger = Schema.Struct({ kind: Schema.Literal("app_event"), app_id: Schema.String, event: Schema.String, message: Schema.String });

/** 에이전트 정의의 트리거. 에이전트를 프로젝트에 더하면 프로젝트의 트리거로 복사된다(옮기는 차례 4) */
export const TriggerTemplate = Schema.Union([ScheduleTrigger, WebhookTrigger, AppEventTrigger]);

export type TriggerTemplate = typeof TriggerTemplate.Type;

export const AgentConfig = Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    model: Schema.Struct({ id: Schema.String, effort: Schema.optionalKey(Schema.String), speed: Schema.optionalKey(Schema.Literals(["standard", "fast"])) }),
    system: Schema.optionalKey(Schema.String),
    tools: Schema.Array(AgentToolset),
    multiagent: Schema.optionalKey(Multiagent),
    /** Agent SDK 의 권한 방식. 비우면 입력칸에서 선택한 것을 쓴다 */
    permission_mode: Schema.optionalKey(PermissionMode),
    /** Agent SDK 훅. 이벤트 이름과 호출할 명령 */
    hooks: Schema.Array(Schema.Struct({ event: Schema.String, command: Schema.String })),
    /** Managed Agents 의 `metadata`. 운영이 관리하는 에이전트 정의의 표시(`harmony.ts` 의 `MANAGED_KEY`)도 여기 둔다 */
    metadata: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    /** 이 에이전트가 쓰는 앱의 번호. 세션은 그 가운데 실행 주체가 추가한 앱만 싣고, 칸이 없는 옛 정의는 추가한 앱을 모두 싣는다(`appsToLoad`) */
    apps: Schema.optionalKey(Schema.Array(Schema.String)),
    /** 행동의 약속(「이렇게 하라 / 하지 마라」) 한 줄씩. 사실은 메모리에 둔다 */
    rules: Schema.optionalKey(Schema.Array(Schema.String)),
    /** 에이전트 정의의 트리거(스케줄러 · 웹훅 · 앱 이벤트) */
    triggers: Schema.optionalKey(Schema.Array(TriggerTemplate)),
});

export type AgentConfig = typeof AgentConfig.Type;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 옛 버전의 도구 줄 가운데 기본 제공 도구 묶음만 남긴다. MCP 도구 묶음 · 커스텀 도구는 걷은 칸이다 */
const withoutLegacyTools = (input: unknown): unknown =>
    isRecord(input) && Array.isArray(input.tools) ? { ...input, tools: input.tools.filter((tool) => isRecord(tool) && tool.type === AGENT_TOOLSET) } : input;

const decodeStrict = Schema.decodeUnknownOption(AgentConfig);

/**
 * 받은 값을 에이전트 정의로 읽는다. 걷은 칸(`mcp_servers` · `skills` · 도구의 `permission_policy` · `mcp_toolset` · `custom` 도구)은 버린다.
 * Effect Schema 는 모르는 칸을 버리고, 도구 줄은 기본 제공 도구 묶음만 남긴다.
 */
export const decodeAgentConfig = (input: unknown): Option.Option<AgentConfig> => decodeStrict(withoutLegacyTools(input));

/** DB 에 저장된 에이전트 정의. 옛 버전의 걷은 칸을 버린다. 읽지 못하면(모양이 깨졌으면) 그대로 둔다 */
export const storedConfig = (config: AgentConfig): AgentConfig => Option.getOrElse(decodeAgentConfig(config), () => config);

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
    /**
     * 만든 사람(2026-11-20, `agent-owner.ts`). 정의는 만든 사람의 것이라 그 사람만 읽고 고치고 보관하고 그 정의로 고용한다.
     * 없는 것은 운영이 관리하는 정의(하모니)뿐이다. 표 `os.agent` 의 `created_by` 와 짝이다(`20261120000000_person_agent.sql`)
     */
    readonly createdBy?: string;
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

/** 칸을 이름 차례로 세우고 비운 칸을 뺀 JSON 글. 같은 설정이면 늘 같은 글이다 */
export const canonicalJson = (value: unknown): string => JSON.stringify(canonical(value));

/** 칸의 차례와 비운 칸을 빼고 견준다. 에이전트 정의와 템플릿처럼 JSON 으로 저장하는 설정이 같은지 본다 */
export const sameJson = (left: unknown, right: unknown): boolean => canonicalJson(left) === canonicalJson(right);

export const sameConfig = (left: AgentConfig, right: AgentConfig): boolean => sameJson(left, right);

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

/**
 * 빈 에이전트 정의. Console 의 「빈 에이전트에서 시작」과 같이 기본 제공 도구를 모두 켠다. 권한은 고용한 에이전트가 정하고 정하지 않으면 자동이다.
 *
 * ⚠ **웹 도구 둘(`web_fetch` · `web_search`)도 켠다.** Managed Agents 의 권장 시작점(웹 도구는 끄고 필요할 때만 켠다)과 다르다. 사람이 정했다
 *    (2026-11-06, `docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md` 「만들며 더 정한 것」).
 */
export const blankConfig = (name: string, model = "claude-opus-5-5"): AgentConfig => ({
    name,
    model: { id: model },
    tools: [{ type: AGENT_TOOLSET, default_config: { enabled: true } }],
    hooks: [],
});
