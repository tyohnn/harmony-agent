import { Schema } from "effect";

/**
 * 커넥터(설치한 앱)의 도구 권한(2026-11-08). 조직이 앱마다 도구별로 늘 허용 · 승인 필요 · 막기를 정하고, 이것이 에이전트 정의의 도구 칸이
 * 넘지 못하는 **위 한계**다. 에이전트 정의는 더 좁히기만 한다.
 *
 * ⚠ **정하지 않은 도구는 지금 동작 그대로다.** 읽기(`readOnlyHint` 가 참)는 묻지 않고, 쓰기는 에이전트 정의의 선택과 대화의 권한 방식(자동이면 묻지
 *    않고 승인 요청이면 묻는다)을 따른다(`app-turn.ts` 의 `autoAllowedTools`). 그래서 줄이 없는 쓰기 도구는 화면에 「승인 필요」로 보이지만 조직이 한계를
 *    걸지는 않는다(`narrowToolPolicy` 의 `mode`). 사람이 「승인 필요」를 직접 고르면 그때부터 대화의 권한 방식과 상관없이 묻는다.
 * ⚠ 읽기와 쓰기는 앱이 스스로 적은 힌트(`readOnlyHint`)로 가른다. 힌트가 없으면 쓰기다.
 * ⚠ 조직이 막은 도구는 모델의 맥락에서 빠지고, 승인 필요는 PreToolUse 훅이 「묻기」로 돌려보낸다. 도구 이름은 앱이 낸 그대로다.
 */
export const TOOL_POLICIES = ["allow", "ask", "block"] as const;

export type ToolPolicy = (typeof TOOL_POLICIES)[number];

export const ToolPolicySchema = Schema.Literals(TOOL_POLICIES);

/** 에이전트 정의의 도구 칸(`ToolChoice`, `@os-playground/agents`)과 같은 네 값 */
export type AgentChoice = "auto" | "always_allow" | "always_ask" | "off";

export type ToolKind = "read" | "write";

/** 도구가 스스로 적은 힌트. 가르는 데는 `readOnlyHint` 만 쓴다 */
export interface ToolHints
{
    readonly readOnlyHint?: boolean;
    readonly destructiveHint?: boolean;
}

/** 조직이 도구 하나에 건 정책 한 줄. 줄이 없으면 정하지 않은 것이다 */
export interface ToolPermission
{
    readonly tenantId: string;
    readonly appId: string;
    readonly tool: string;
    readonly policy: ToolPolicy;
    /** 마지막으로 고친 사람. 사람이 아니면(시스템) 없다 */
    readonly updatedBy?: string;
    readonly updatedAt: string;
}

/** 줄 하나를 바꾸는 요청. `policy` 가 없으면 줄을 지워 정하지 않은 상태로 돌린다 */
export interface ToolPermissionChange
{
    readonly tool: string;
    readonly policy?: ToolPolicy;
}

export const toolKind = (tool: { readonly annotations?: ToolHints }): ToolKind =>
    tool.annotations?.readOnlyHint === true ? "read" : "write";

/** 화면이 정하지 않은 도구에 보이는 정책 */
export const defaultToolPolicy = (kind: ToolKind): ToolPolicy => (kind === "read" ? "allow" : "ask");

export const shownToolPolicy = (kind: ToolKind, stored: ToolPolicy | undefined): ToolPolicy => stored ?? defaultToolPolicy(kind);

/** 사람이 읽는 이름. 클로드 코드의 권한 이름과 같은 말이다 */
export const TOOL_POLICY_LABELS: Readonly<Record<ToolPolicy, string>> = { allow: "늘 허용", ask: "승인 필요", block: "막기" };

export type Narrowed = ToolPolicy | "mode";

/**
 * 조직의 한계와 에이전트의 선택 가운데 더 좁은 쪽. `mode` 는 조직이 정하지 않은 쓰기 도구를 에이전트도 정하지 않아(자동) 대화의 권한 방식이 정한다는 뜻이다.
 *
 * ⚠ 조직이 막았거나 에이전트가 끄면 막힌다. 조직이 승인 필요면 에이전트가 늘 허용으로 넓히지 못한다.
 */
export const narrowToolPolicy = (org: ToolPolicy | undefined, kind: ToolKind, agent: AgentChoice): Narrowed =>
{
    if (org === "block" || agent === "off")
    {
        return "block";
    }

    if (org === "ask")
    {
        return "ask";
    }

    if (org === undefined && kind === "write" && agent === "auto")
    {
        return "mode";
    }

    return agent === "always_ask" ? "ask" : "allow";
};

export interface OrgLimit
{
    readonly ask: number;
    readonly block: number;
}

/** 에이전트 화면이 보일 조직 한계. 조직이 정한 승인 필요와 막기의 수다(허용은 한계가 아니고, 정하지 않은 도구는 세지 않는다) */
export const orgLimitOf = (policies: Readonly<Record<string, ToolPolicy>>): OrgLimit =>
{
    const given = Object.values(policies);

    return { ask: given.filter((policy) => policy === "ask").length, block: given.filter((policy) => policy === "block").length };
};

/** 「조직: 승인 필요 2 · 막기 1」. 한계가 없으면 `undefined` */
export const orgLimitText = (limit: OrgLimit): string | undefined =>
{
    const parts = [limit.ask > 0 ? `승인 필요 ${limit.ask}` : undefined, limit.block > 0 ? `막기 ${limit.block}` : undefined].filter((part) => part !== undefined);

    return parts.length === 0 ? undefined : `조직: ${parts.join(" · ")}`;
};

/** 이 선택이 조직 한계를 넘으려는 것인가. 늘 허용만 넓히는 선택이고, 한계가 있는 서버에서는 고를 수 없다 */
export const agentChoiceWidens = (choice: AgentChoice, limit: OrgLimit): boolean => choice === "always_allow" && (limit.ask > 0 || limit.block > 0);

export interface ToolGates
{
    readonly allow: ReadonlyArray<string>;
    readonly ask: ReadonlyArray<string>;
    readonly block: ReadonlyArray<string>;
}

/**
 * 앱의 도구를 조직의 정책으로 세 갈래에 놓는다. 에이전트의 선택은 더하지 않는다. 에이전트 정의의 `allowedTools` · `alwaysAsk` · `disallowedTools` 가 따로
 * 실리고, 클로드 코드가 막기 > 묻기 > 허용 차례로 이기므로 두 쪽의 더 좁은 쪽이 남는다. 정하지 않은 쓰기 도구는 어느 갈래에도 놓지 않는다.
 */
export const gateOfTools = (tools: ReadonlyArray<{ readonly name: string; readonly annotations?: ToolHints }>, policies: Readonly<Record<string, ToolPolicy>>): ToolGates =>
{
    const allow: Array<string> = [];
    const ask: Array<string> = [];
    const block: Array<string> = [];

    for (const tool of tools)
    {
        const stored = Object.hasOwn(policies, tool.name) ? policies[tool.name] : undefined;
        const policy = stored ?? (toolKind(tool) === "read" ? "allow" : undefined);

        if (policy === "allow")
        {
            allow.push(tool.name);
        }
        else if (policy === "ask")
        {
            ask.push(tool.name);
        }
        else if (policy === "block")
        {
            block.push(tool.name);
        }
    }

    return { allow, ask, block };
};
