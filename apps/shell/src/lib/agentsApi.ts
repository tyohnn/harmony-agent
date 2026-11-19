import { Option, Schema } from "effect";

import { AgentConfig } from "@os-playground/agents";

import { paths } from "./paths";
import { send, type Sent } from "./request";

/**
 * 정의 · 인스턴스 · 메모리 창구를 호출하는 함수들. 받은 JSON 은 Schema 로 읽고, 모양이 다르면 없는 것으로 친다.
 */
export const AgentRow = Schema.Struct({ id: Schema.String, version: Schema.Number, config: AgentConfig, updatedAt: Schema.String, instances: Schema.Number, archived: Schema.optionalKey(Schema.Boolean) });

export type AgentRow = typeof AgentRow.Type;

const Version = Schema.Struct({ version: Schema.Number, createdAt: Schema.String, config: AgentConfig });

export const InstanceRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    home: Schema.String,
    hiredAt: Schema.String,
    agentVersion: Schema.optionalKey(Schema.Number),
    initialMessage: Schema.optionalKey(Schema.String),
    budgetUsd: Schema.optionalKey(Schema.Number),
    schedule: Schema.optionalKey(Schema.Struct({ type: Schema.Literal("cron"), expression: Schema.String, timezone: Schema.String })),
    status: Schema.Literals(["active", "paused", "archived"]),
    pausedReason: Schema.optionalKey(Schema.Union([
        Schema.Struct({ type: Schema.Literal("manual") }),
        Schema.Struct({ type: Schema.Literal("error"), error: Schema.Struct({ type: Schema.String, message: Schema.String }) }),
    ])),
    statusChangedAt: Schema.optionalKey(Schema.String),
    hookTarget: Schema.Literals(["new_session", "latest_session"]),
    environmentId: Schema.optionalKey(Schema.String),
});

export type DeploymentRow = typeof InstanceRow.Type;

/** 배포의 실행 한 줄(Managed Agents 의 `deployment_run`) */
export const DeploymentRunRow = Schema.Struct({
    id: Schema.String,
    trigger: Schema.Literals(["schedule", "webhook", "manual"]),
    scheduledAt: Schema.optionalKey(Schema.String),
    eventId: Schema.optionalKey(Schema.String),
    status: Schema.Literals(["started", "succeeded", "failed"]),
    source: Schema.optionalKey(Schema.Union([
        Schema.Struct({ type: Schema.Literal("app_event"), appId: Schema.String, appName: Schema.String, event: Schema.String }),
        Schema.Struct({ type: Schema.Literal("app_schedule"), appId: Schema.String, appName: Schema.String }),
    ])),
    sessionId: Schema.optionalKey(Schema.String),
    error: Schema.optionalKey(Schema.Struct({ type: Schema.String, message: Schema.String })),
    startedAt: Schema.String,
});

export type DeploymentRunRow = typeof DeploymentRunRow.Type;

export const AgentDetail = Schema.Struct({
    agent: Schema.Struct({ id: Schema.String, version: Schema.Number, config: AgentConfig, createdAt: Schema.String, updatedAt: Schema.String, archived: Schema.optionalKey(Schema.Boolean) }),
    versions: Schema.Array(Version),
    instances: Schema.Array(InstanceRow),
    /** 호출한 사람이 고치고 보관할 수 있는가. 다른 사람이 만든 프로젝트의 코디네이터가 쓰는 정의면 거짓이다(보안 리뷰 2026-11-18). 없으면 참이다 */
    editable: Schema.optionalKey(Schema.Boolean),
});

export type AgentDetail = typeof AgentDetail.Type;

export const InstanceChoice = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    agentId: Schema.String,
    agentName: Schema.String,
    version: Schema.Number,
    status: Schema.Literals(["active", "paused", "archived"]),
    hiredAt: Schema.optionalKey(Schema.String),
    schedule: Schema.optionalKey(Schema.Struct({ type: Schema.Literal("cron"), expression: Schema.String, timezone: Schema.String })),
    model: Schema.String,
    effort: Schema.optionalKey(Schema.String),
    mode: Schema.optionalKey(Schema.String),
    /** 하모니의 배포인가. 「새로 만들기」가 처음 선택하는 받는 이다 */
    harmony: Schema.optionalKey(Schema.Boolean),
});

export type InstanceChoice = typeof InstanceChoice.Type;

export const MemoryView = Schema.Struct({
    instance: Schema.Struct({ id: Schema.String, name: Schema.String, home: Schema.String }),
    store: Schema.Struct({ name: Schema.String }),
    memories: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String, updatedAt: Schema.String })),
    versions: Schema.Array(Schema.Struct({ path: Schema.String, operation: Schema.String, actor: Schema.String, createdAt: Schema.String })),
});

export type MemoryView = typeof MemoryView.Type;

const read = async <A, I>(schema: Schema.Codec<A, I>, url: string, init?: RequestInit): Promise<A | undefined> =>
{
    try
    {
        const response = await fetch(url, init);

        if (!response.ok)
        {
            return undefined;
        }

        const decoded = Schema.decodeUnknownOption(schema)(await response.json());

        return Option.isSome(decoded) ? decoded.value : undefined;
    }
    catch
    {
        return undefined;
    }
};

export const listAgents = async (): Promise<ReadonlyArray<AgentRow>> => (await read(Schema.Array(AgentRow), paths.agentsApi())) ?? [];

export const agentDetail = (id: string): Promise<AgentDetail | undefined> => read(AgentDetail, paths.agentApi(id));

/* 에이전트 만들기는 Server Action 이다(`(app)/_lib/agentActions.ts`, 2026-11-12) */

/* 에이전트 고치기는 Server Action 이다(`(app)/_lib/agentActions.ts`, 판정은 `lib/agentSave.ts`) */

export interface DeploymentDraft
{
    readonly name: string;
    readonly agentVersion?: number;
    readonly initialMessage?: string;
    readonly budgetUsd?: number;
    readonly schedule?: { readonly type: "cron"; readonly expression: string; readonly timezone: string };
    readonly hookTarget?: DeploymentRow["hookTarget"];
    readonly environmentId?: string;
}

/* 배포의 상태 · 웹훅 · 실행은 Server Action 이다(`(app)/_lib/deploymentActions.ts`) */

export const AgentSession = Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    status: Schema.String,
    updatedAt: Schema.String,
    instanceName: Schema.String,
    agentVersion: Schema.optionalKey(Schema.Number),
});

export type AgentSession = typeof AgentSession.Type;

export const agentSessions = async (id: string): Promise<ReadonlyArray<AgentSession>> => (await read(Schema.Array(AgentSession), paths.agentSessionsApi(id))) ?? [];

export const listInstances = async (): Promise<ReadonlyArray<InstanceChoice>> => (await read(Schema.Array(InstanceChoice), paths.instancesApi())) ?? [];

/* 인스턴스의 메모리는 세션 화면이 서버에서 읽는다(`(app)/sessions/_lib/loadSession.ts`) */

/** 배포 카드의 「앱 이벤트」에 서는 앱 하나: 보내는 이벤트, 구독하지 못하는 이유, 이 배포의 구독 */
export const AppEventChoice = Schema.Struct({
    appId: Schema.String,
    appName: Schema.String,
    events: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.optionalKey(Schema.String) })),
    unavailable: Schema.optionalKey(Schema.Literals(["permission", "unsupported", "unreachable"])),
    subscription: Schema.optionalKey(Schema.Struct({ id: Schema.String, eventNames: Schema.Array(Schema.String), status: Schema.Literals(["pending", "active"]), callbackUrl: Schema.String })),
});

export type AppEventChoice = typeof AppEventChoice.Type;
