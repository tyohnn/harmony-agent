import type { ToolPolicy } from "@os-playground/apps";
import { Schema } from "effect";

import type { AgentConfig } from "./definition";
import { BUILTIN_TOOLS, toolEnabled, type ToolChoice } from "./toolsets";

/**
 * 고용한 에이전트의 도구 권한(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`).
 * 기본 제공 도구와 에이전트 정의에 적힌 앱의 도구마다 네 값(자동 · 늘 허용 · 늘 묻기 · 끄기) 가운데 하나를 고용한 사람이 정한다.
 *
 * ⚠ **권한은 세 겹이고 아래 겹은 위 겹을 넘지 못한다.** 조직(설치한 앱의 도구 권한, `@os-playground/apps` 의 `tool-permission.ts`)이 상한이고,
 *    그 아래가 고용한 에이전트(여기), 맨 아래가 세션의 「항상 허용」(`permission-rule.ts`)이다. 화면은 조직이 넘지 못하게 한 값을 고르지 못하게 하고
 *    (`choicesWithin`), 실행은 두 겹을 따로 실어 클로드 코드가 막기 > 묻기 > 허용 차례로 더 좁은 쪽을 남기게 한다(`deploymentToolGates`).
 * ⚠ **정하지 않은 도구는 자동이다.** 자동은 세션의 권한 방식이 정한다. 그래서 줄이 없는 고용한 에이전트는 지금 동작 그대로 돌고, 자동으로 되돌리면 줄을 지운다.
 * ⚠ **앱 도구 하나의 값은 그 도구의 줄 → 앱 통째 기본값 → 자동 차례로 정한다.** 앱 통째 기본값을 바꾸면 그 앱의 도구마다의 줄을 걷는다.
 * ⚠ 기본 제공 도구는 에이전트 정의가 켠 것만 권한을 받는다. 에이전트 정의가 끈 도구는 고용한 에이전트가 늘 허용이어도 꺼진다.
 * ⚠ **사람이 없는 턴에서는 늘 묻기를 늘 허용으로 싣는다**(2026-11-18, 2026-11-19 에 넓혔다, 사람의 결정). 말한 사람이 없는 말(프로젝트의 트리거 ·
 *    에이전트가 전한 말 · 스레드 끝 알림 · 재실행)로 시작한 턴은 물을 사람이 없어 늘 묻기면 그 도구를 쓰지 못했다(`deploymentToolGates` 의 `presence`).
 *    끄기는 그대로 막는다. 조직의 「승인 필요」도 사람이 없는 턴에서는 허용으로 싣되(2026-11-19) 여기 섞지 않고 `orgToolGates` 가 따로 옮긴다.
 */
export const ToolChoiceSchema = Schema.Literals(["auto", "always_allow", "always_ask", "off"]);

const AppToolPermissions = Schema.Struct({
    /** 앱 통째 기본값. 없으면 자동이다 */
    default: Schema.optionalKey(ToolChoiceSchema),
    /** 도구 이름(앱이 낸 그대로)마다의 값 */
    tools: Schema.optionalKey(Schema.Record(Schema.String, ToolChoiceSchema)),
});

export const DeploymentToolPermissions = Schema.Struct({
    /** 기본 제공 도구(Managed Agents 의 이름, `BUILTIN_TOOLS`)마다의 값 */
    builtin: Schema.optionalKey(Schema.Record(Schema.String, ToolChoiceSchema)),
    /** 앱 번호마다의 값 */
    apps: Schema.optionalKey(Schema.Record(Schema.String, AppToolPermissions)),
});

export type DeploymentToolPermissions = typeof DeploymentToolPermissions.Type;

type AppLine = typeof AppToolPermissions.Type;

export const decodeDeploymentToolPermissions = Schema.decodeUnknownOption(DeploymentToolPermissions);

/** 받는 값의 상한. 도구 이름은 커넥터의 도구 권한(`TOOL_NAME_LIMIT`)과 같은 200자, 줄은 한 고용한 에이전트에 500줄까지다 */
export const TOOL_PERMISSION_LIMITS = { name: 200, lines: 500 } as const;

const own = <V>(record: Readonly<Record<string, V>> | undefined, key: string): V | undefined =>
    record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;

export const builtinChoiceOf = (permissions: DeploymentToolPermissions, name: string): ToolChoice => own(permissions.builtin, name) ?? "auto";

export const appDefaultOf = (permissions: DeploymentToolPermissions, appId: string): ToolChoice => own(permissions.apps, appId)?.default ?? "auto";

/** 앱 도구 하나의 값. 그 도구의 줄 → 앱 통째 기본값 → 자동 */
export const appToolChoiceOf = (permissions: DeploymentToolPermissions, appId: string, tool: string): ToolChoice =>
{
    const app = own(permissions.apps, appId);

    return own(app?.tools, tool) ?? app?.default ?? "auto";
};

/** 키 하나를 바꾼 모음. 값이 없으면(자동) 그 키를 지운다 */
const withKey = <V>(record: Readonly<Record<string, V>> | undefined, key: string, value: V | undefined): Readonly<Record<string, V>> =>
{
    const rest = Object.fromEntries(Object.entries(record ?? {}).filter(([name]) => name !== key));

    return value === undefined ? rest : { ...rest, [key]: value };
};

/** 빈 칸을 걷은 모음. 저장할 것이 없으면 빈 객체다 */
const tidy = (permissions: DeploymentToolPermissions): DeploymentToolPermissions =>
{
    const apps = Object.fromEntries(Object.entries(permissions.apps ?? {}).flatMap(([appId, app]) =>
    {
        const tools = app.tools === undefined || Object.keys(app.tools).length === 0 ? undefined : app.tools;
        const kept = { ...(app.default === undefined ? {} : { default: app.default }), ...(tools === undefined ? {} : { tools }) };

        return Object.keys(kept).length === 0 ? [] : [[appId, kept]];
    }));

    return {
        ...(permissions.builtin === undefined || Object.keys(permissions.builtin).length === 0 ? {} : { builtin: permissions.builtin }),
        ...(Object.keys(apps).length === 0 ? {} : { apps }),
    };
};

const stored = (choice: ToolChoice): ToolChoice | undefined => (choice === "auto" ? undefined : choice);

export const withBuiltinChoice = (permissions: DeploymentToolPermissions, name: string, choice: ToolChoice): DeploymentToolPermissions =>
    tidy({ ...permissions, builtin: withKey(permissions.builtin, name, stored(choice)) });

/** 앱 통째 기본값을 바꾼다. 그 앱의 도구마다의 줄은 걷는다 */
export const withAppDefault = (permissions: DeploymentToolPermissions, appId: string, choice: ToolChoice): DeploymentToolPermissions =>
{
    const value = stored(choice);

    return tidy({ ...permissions, apps: withKey<AppLine>(permissions.apps, appId, value === undefined ? undefined : { default: value }) });
};

/** 앱 도구 하나의 값을 바꾼다. 앱 통째 기본값과 같은 값이면 줄을 두지 않는다 */
export const withAppToolChoice = (permissions: DeploymentToolPermissions, appId: string, tool: string, choice: ToolChoice): DeploymentToolPermissions =>
{
    const app = own(permissions.apps, appId) ?? {};
    const inherited = app.default ?? "auto";
    const tools = withKey(app.tools, tool, choice === inherited ? undefined : choice);

    return tidy({ ...permissions, apps: withKey<AppLine>(permissions.apps, appId, { ...app, tools }) });
};

export type ToolPermissionsIssue = "unknown_builtin" | "long_name" | "too_many";

/** 받을 수 없는 값. 모르는 기본 제공 도구 · 200자를 넘는 이름 · 500줄을 넘는 모음이다 */
export const toolPermissionsIssue = (permissions: DeploymentToolPermissions): ToolPermissionsIssue | undefined =>
{
    const builtin = Object.keys(permissions.builtin ?? {});
    const apps = Object.entries(permissions.apps ?? {});
    const names = [...apps.map(([appId]) => appId), ...apps.flatMap(([, app]) => Object.keys(app.tools ?? {}))];
    const lines = builtin.length + apps.reduce((sum, [, app]) => sum + 1 + Object.keys(app.tools ?? {}).length, 0);

    if (builtin.some((name) => !BUILTIN_TOOLS.some((tool) => tool.name === name)))
    {
        return "unknown_builtin";
    }

    if (names.some((name) => name === "" || name.length > TOOL_PERMISSION_LIMITS.name))
    {
        return "long_name";
    }

    return lines > TOOL_PERMISSION_LIMITS.lines ? "too_many" : undefined;
};

/**
 * 조직의 정책 아래에서 고용한 에이전트가 고를 수 있는 값. 조직이 막았으면 끄기뿐이고, 조직이 늘 묻기면 늘 허용을 고르지 못한다.
 * 조직이 정하지 않았거나 허용이면 넷 모두다. 기본 제공 도구는 조직의 정책이 없어 늘 넷이다.
 */
export const choicesWithin = (org: ToolPolicy | undefined): ReadonlyArray<ToolChoice> =>
{
    switch (org)
    {
        case "block":
            return ["off"];
        case "ask":
            return ["auto", "always_ask", "off"];
        default:
            return ["auto", "always_allow", "always_ask", "off"];
    }
};

/** 그 턴에 답할 사람이 있는가. 말한 사람이 없는 말로 시작한 턴이 `unattended` 다(`@os-playground/session` 의 `unattendedTurn`) */
export type TurnPresence = "attended" | "unattended";

/** SDK 에 실을 세 목록. `ask` 는 이름 그대로이거나 `__` 로 끝나면 그 이름으로 시작하는 도구 모두다(`mustAsk`) */
export interface SdkToolGates
{
    readonly allowed: ReadonlyArray<string>;
    readonly disallowed: ReadonlyArray<string>;
    readonly ask: ReadonlyArray<string>;
}

const placeIn = (into: { allowed: Array<string>; disallowed: Array<string>; ask: Array<string> }, name: string, choice: ToolChoice, askName: string = name): void =>
{
    switch (choice)
    {
        case "always_allow":
            into.allowed.push(name);
            break;
        case "off":
            into.disallowed.push(name);
            break;
        case "always_ask":
            into.ask.push(askName);
            break;
        case "auto":
            break;
    }
};

/**
 * 고용한 에이전트의 도구 권한을 SDK 의 이름으로 옮긴다. 기본 제공 도구는 클로드 코드의 도구로(bash → Bash), 앱 통째는 `mcp__<앱>`(늘 묻기는 `mcp__<앱>__` 접두),
 * 앱 도구 하나는 `mcp__<앱>__<도구>` 다. 자동은 어디에도 두지 않는다.
 *
 * ⚠ 에이전트 정의가 끈 기본 제공 도구는 늘 막는다. `apps` 는 이 턴에 실린 앱과 그 앱의 도구 이름이고, 실리지 않은 앱의 줄은 싣지 않는다.
 * ⚠ **도구마다의 줄이 있는 앱은 도구마다 싣는다.** 클로드 코드는 막기 > 묻기 > 허용 차례로 이겨서, 앱 통째를 접두로 막거나 물으면 도구 하나를 그보다 넓게
 *    풀 수 없다. 그래서 줄이 없는 앱만 접두 하나로 싣고, 줄이 있는 앱은 아는 도구마다 그 값(줄 → 앱 통째 → 자동)으로 싣는다.
 * ⚠ 조직의 정책은 여기 섞지 않는다. 커널이 따로 싣고(`app-turn.ts`) 클로드 코드가 더 좁은 쪽을 남긴다.
 * ⚠ 사람이 없는 턴(`unattended`)은 늘 묻기를 늘 허용으로 싣는다. 끄기 · 자동 · 에이전트 정의가 끈 도구는 사람이 있는 턴과 같다.
 */
export const deploymentToolGates = (
    definition: AgentConfig,
    permissions: DeploymentToolPermissions,
    apps: ReadonlyArray<{ readonly id: string; readonly tools: ReadonlyArray<string> }>,
    presence: TurnPresence = "attended",
): SdkToolGates =>
{
    const into = { allowed: new Array<string>(), disallowed: new Array<string>(), ask: new Array<string>() };
    const place = (name: string, choice: ToolChoice, askName?: string): void =>
        placeIn(into, name, presence === "unattended" && choice === "always_ask" ? "always_allow" : choice, askName);

    for (const tool of BUILTIN_TOOLS)
    {
        place(tool.sdk, toolEnabled(definition, tool.name) ? builtinChoiceOf(permissions, tool.name) : "off");
    }

    for (const { id, tools } of apps)
    {
        const app = own(permissions.apps, id);
        const prefix = `mcp__${id}`;
        const lines = Object.keys(app?.tools ?? {});

        if (lines.length === 0)
        {
            place(prefix, app?.default ?? "auto", `${prefix}__`);

            continue;
        }

        for (const tool of [...new Set([...tools, ...lines])])
        {
            place(`${prefix}__${tool}`, appToolChoiceOf(permissions, id, tool));
        }
    }

    return into;
};

/** 조직의 도구 권한 가운데 턴에 실을 두 목록. 묻지 않을 도구(`allowed`)와 「승인 필요」라 훅이 물을 도구(`ask`)다 */
export interface OrgToolGates
{
    readonly allowed: ReadonlyArray<string>;
    readonly ask: ReadonlyArray<string>;
}

/**
 * 조직의 도구 권한을 그 턴의 처지로 옮긴다(2026-11-19, 사람의 결정). 사람이 없는 턴은 조직이 「승인 필요」로 정한 도구도 물을 사람이 없어 허용으로 싣는다.
 * 지금은 사람이 없는 턴에서 멈추는 것보다 끝까지 도는 것이 낫다고 정했다.
 *
 * ⚠ 조직의 「막기」는 여기 오지 않는다. 커널이 `disallowedTools` 로 따로 싣고(`app-turn.ts`) 클로드 코드에서 막기가 이겨서 사람이 없는 턴에서도 그대로 막힌다.
 *    고용한 에이전트의 끄기와 에이전트 정의가 끈 도구도 같다(`deploymentToolGates`). 「도구 권한」 탭이 고를 수 있는 값(`choicesWithin`)은 그대로다.
 */
export const orgToolGates = (org: OrgToolGates, presence: TurnPresence): OrgToolGates =>
    (presence === "unattended" ? { allowed: [...org.allowed, ...org.ask.filter((name) => !org.allowed.includes(name))], ask: [] } : org);
