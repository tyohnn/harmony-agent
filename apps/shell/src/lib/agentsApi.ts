import { Option, Schema } from "effect";

import { AgentConfig } from "@os-playground/agents";

import { paths } from "./paths";
import { send, type Sent } from "./request";

/**
 * 정의 · 인스턴스 · 메모리 창구를 부르는 함수들. 받은 JSON 은 Schema 로 읽고, 모양이 다르면 없는 것으로 친다.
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
    /** 하모니의 배포인가. 「새로 만들기」가 처음 고르는 받는 이다 */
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

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const listAgents = async (): Promise<ReadonlyArray<AgentRow>> => (await read(Schema.Array(AgentRow), paths.agentsApi())) ?? [];

export const agentDetail = (id: string): Promise<AgentDetail | undefined> => read(AgentDetail, paths.agentApi(id));

export const createAgent = (config: AgentConfig): Promise<{ readonly id: string } | undefined> =>
    read(Schema.Struct({ id: Schema.String }), paths.agentsApi(), json("POST", config));

export type SaveResult = { readonly kind: "saved"; readonly version: number } | { readonly kind: "conflict" } | { readonly kind: "archived" } | { readonly kind: "failed" };

export const saveAgent = async (id: string, config: AgentConfig, version: number): Promise<SaveResult> =>
{
    const response = await fetch(paths.agentApi(id), json("PATCH", { config, version })).catch(() => undefined);

    if (response?.status === 409)
    {
        const body = Schema.decodeUnknownOption(Schema.Struct({ archived: Schema.optionalKey(Schema.Boolean) }))(await response.json().catch(() => null));

        return Option.isSome(body) && body.value.archived === true ? { kind: "archived" } : { kind: "conflict" };
    }

    const decoded = response?.ok === true ? Schema.decodeUnknownOption(Schema.Struct({ version: Schema.Number }))(await response.json()) : Option.none();

    return Option.isSome(decoded) ? { kind: "saved", version: decoded.value.version } : { kind: "failed" };
};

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

/** 배포를 만든다(코드 안에서는 고용 · 인스턴스) */
export const createDeployment = (agentId: string, draft: DeploymentDraft): Promise<{ readonly id: string } | undefined> =>
    read(Schema.Struct({ id: Schema.String }), paths.hireApi(agentId), json("POST", draft));

/** 배포의 상태를 바꾼다. 바뀐 배포를 돌려주고, 바꾸지 못했으면 화면에 보일 까닭을 돌려준다(코디네이터인 배포의 보관 등) */
export const setDeploymentStatus = async (id: string, action: "pause" | "unpause" | "archive"): Promise<{ readonly ok: true; readonly deployment: DeploymentRow } | { readonly ok: false; readonly error: string }> =>
{
    const fallback = "배포의 상태를 바꾸지 못했어요. 다시 해 주세요.";

    try
    {
        const response = await fetch(paths.deploymentStatusApi(id, action), { method: "POST" });
        const body: unknown = await response.json().catch(() => null);

        if (!response.ok)
        {
            const decoded = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }))(body);

            return { ok: false, error: Option.isSome(decoded) ? decoded.value.error : fallback };
        }

        const deployment = Schema.decodeUnknownOption(InstanceRow)(body);

        return Option.isSome(deployment) ? { ok: true, deployment: deployment.value } : { ok: false, error: fallback };
    }
    catch
    {
        return { ok: false, error: fallback };
    }
};

export const setHookTarget = (id: string, hookTarget: DeploymentRow["hookTarget"]): Promise<DeploymentRow | undefined> =>
    read(InstanceRow, paths.deploymentApi(id), json("PATCH", { hookTarget }));

/** 배포의 웹훅 비밀. 없으면 이때 만들고, `rotate` 면 새로 만든다 */
export const deploymentSecret = async (id: string, rotate: boolean): Promise<string | undefined> =>
    (await read(Schema.Struct({ secret: Schema.String }), paths.deploymentSecretApi(id), json("POST", { rotate })))?.secret;

export const deploymentRuns = (id: string): Promise<ReadonlyArray<DeploymentRunRow> | undefined> => read(Schema.Array(DeploymentRunRow), paths.deploymentRunsApi(id));

/** 배포를 지금 실행한다. 연 세션의 번호를 돌려준다 */
export const runDeployment = (id: string): Promise<{ readonly id: string } | undefined> =>
    read(Schema.Struct({ id: Schema.String }), paths.runDeploymentApi(id), { method: "POST" });

export const AgentSession = Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    status: Schema.String,
    updatedAt: Schema.String,
    instanceName: Schema.String,
    agentVersion: Schema.optionalKey(Schema.Number),
});

export type AgentSession = typeof AgentSession.Type;

/** 에이전트를 보관한다. 보관은 끝이라 되돌리는 길이 없다 */
export const archiveAgent = (id: string): Promise<Sent<{ readonly archived: boolean }>> => send(Schema.Struct({ archived: Schema.Boolean }), paths.agentArchiveApi(id), { method: "POST" });

export const agentSessions = async (id: string): Promise<ReadonlyArray<AgentSession>> => (await read(Schema.Array(AgentSession), paths.agentSessionsApi(id))) ?? [];

export const listInstances = async (): Promise<ReadonlyArray<InstanceChoice>> => (await read(Schema.Array(InstanceChoice), paths.instancesApi())) ?? [];

export const instanceMemory = (id: string): Promise<MemoryView | undefined> => read(MemoryView, paths.instanceMemoryApi(id));

/** 배포 카드의 「앱 이벤트」에 서는 앱 하나: 보내는 이벤트, 구독하지 못하는 까닭, 이 배포의 구독 */
export const AppEventChoice = Schema.Struct({
    appId: Schema.String,
    appName: Schema.String,
    events: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.optionalKey(Schema.String) })),
    unavailable: Schema.optionalKey(Schema.Literals(["permission", "unsupported", "unreachable"])),
    subscription: Schema.optionalKey(Schema.Struct({ id: Schema.String, eventNames: Schema.Array(Schema.String), status: Schema.Literals(["pending", "active"]), callbackUrl: Schema.String })),
});

export type AppEventChoice = typeof AppEventChoice.Type;

export const appEventChoices = (id: string): Promise<ReadonlyArray<AppEventChoice> | undefined> => read(Schema.Array(AppEventChoice), paths.deploymentAppEventsApi(id));

/** 구독하거나 바꾼다. 실패하면 화면에 보일 까닭을 돌려준다 */
export const subscribeAppEvents = async (id: string, appId: string, events: ReadonlyArray<string>): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> =>
{
    const fallback = "구독하지 못했어요. 다시 해 주세요.";

    try
    {
        const response = await fetch(paths.deploymentAppEventApi(id, appId), json("PUT", { events }));

        if (response.ok)
        {
            return { ok: true };
        }

        const decoded = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }))(await response.json().catch(() => null));

        return { ok: false, error: Option.isSome(decoded) ? decoded.value.error : fallback };
    }
    catch
    {
        return { ok: false, error: fallback };
    }
};

export const unsubscribeAppEvents = async (id: string, appId: string): Promise<boolean> =>
    (await fetch(paths.deploymentAppEventApi(id, appId), { method: "DELETE" }).catch(() => undefined))?.ok === true;
