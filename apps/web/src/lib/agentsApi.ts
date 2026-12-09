import { Option, Schema } from "effect";

import { AgentConfig } from "@os-playground/agents";

import { orgDefinitions } from "./managedAgent";
import { paths } from "./paths";
import { send, type Sent } from "./request";

/**
 * 에이전트 정의 · 인스턴스 · 메모리 창구를 호출하는 함수들. 받은 JSON 은 Schema 로 읽고, 모양이 다르면 없는 것으로 친다.
 */
export const AgentRow = Schema.Struct({ id: Schema.String, version: Schema.Number, config: AgentConfig, updatedAt: Schema.String, instances: Schema.Number, archived: Schema.optionalKey(Schema.Boolean) });

export type AgentRow = typeof AgentRow.Type;

const Version = Schema.Struct({ version: Schema.Number, createdAt: Schema.String, config: AgentConfig });

export const AgentInstanceRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    home: Schema.String,
    hiredAt: Schema.String,
    agentVersion: Schema.optionalKey(Schema.Number),
    /** 게시본으로 고용했으면 그 게시본(2026-11-23) */
    listingId: Schema.optionalKey(Schema.String),
    /** 마켓 게시본으로 고용했으면 그 게시본(2026-11-23) */
    marketListingId: Schema.optionalKey(Schema.String),
    initialMessage: Schema.optionalKey(Schema.String),
    budgetUsd: Schema.optionalKey(Schema.Number),
    status: Schema.Literals(["active", "paused", "archived"]),
    pausedReason: Schema.optionalKey(Schema.Union([
        Schema.Struct({ type: Schema.Literal("manual") }),
        Schema.Struct({ type: Schema.Literal("error"), error: Schema.Struct({ type: Schema.String, message: Schema.String }) }),
    ])),
    statusChangedAt: Schema.optionalKey(Schema.String),
    environmentId: Schema.optionalKey(Schema.String),
});

export type DeploymentRow = typeof AgentInstanceRow.Type;

const MarketCategory = Schema.Literals(["engineering", "docs", "operations", "research"]);

/** 내 정의의 마켓 게시본(`lib/agentMarket.ts` 의 `OwnMarket` 과 같은 칸) */
export const OwnMarketRow = Schema.Struct({
    id: Schema.String,
    version: Schema.optionalKey(Schema.Number),
    latestVersion: Schema.Number,
    latestReview: Schema.Literals(["in_review", "approved", "rejected"]),
    rejectReason: Schema.optionalKey(Schema.String),
    withdrawn: Schema.Boolean,
    categories: Schema.Array(MarketCategory),
});

/** 마켓플레이스의 에이전트 한 줄(`GET /api/agent-market`, 2026-11-23). 올린 사람의 번호는 싣지 않고 올린 쪽의 이름만 싣는다 */
export const MarketAgentRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    categories: Schema.Array(MarketCategory),
    version: Schema.optionalKey(Schema.Number),
    publisherName: Schema.String,
    operator: Schema.Boolean,
    mine: Schema.Boolean,
});

export type MarketAgentRow = typeof MarketAgentRow.Type;

/** 마켓플레이스의 에이전트 하나(`GET /api/agent-market/[id]`): 보이는 버전의 설정과 이 에이전트가 쓰는 앱, 고용할 수 있는지 */
export const MarketAgent = Schema.Struct({
    entry: MarketAgentRow,
    config: AgentConfig,
    apps: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, added: Schema.Boolean })),
    hireable: Schema.Boolean,
});

export type MarketAgent = typeof MarketAgent.Type;

/** 심사를 기다리는 마켓 게시본 한 줄(`GET /api/agent-market/review`) */
export const MarketReviewRow = Schema.Struct({
    entry: MarketAgentRow,
    version: Schema.Number,
    config: AgentConfig,
    submittedAt: Schema.String,
    standing: Schema.optionalKey(Schema.Number),
});

export type MarketReviewRow = typeof MarketReviewRow.Type;

export const AgentDetail = Schema.Struct({
    agent: Schema.Struct({ id: Schema.String, version: Schema.Number, config: AgentConfig, createdAt: Schema.String, updatedAt: Schema.String, archived: Schema.optionalKey(Schema.Boolean) }),
    versions: Schema.Array(Version),
    instances: Schema.Array(AgentInstanceRow),
    /** 이 정의의 조직 공유(2026-11-23). 공유한 적이 없으면 없다 */
    listing: Schema.optionalKey(Schema.Struct({ id: Schema.String, version: Schema.Number, status: Schema.Literals(["published", "withdrawn", "in_review", "rejected"]) })),
    /** 이 정의의 마켓 게시본과 심사 상태(2026-11-23). 올린 적이 없으면 없다 */
    market: Schema.optionalKey(OwnMarketRow),
});

export type AgentDetail = typeof AgentDetail.Type;

/** 우리 조직에 공유된 에이전트 한 줄(`GET /api/agent-listings`, 2026-11-23) */
export const SharedAgentRow = Schema.Struct({ id: Schema.String, name: Schema.String, description: Schema.optionalKey(Schema.String), version: Schema.Number, mine: Schema.Boolean });

export type SharedAgentRow = typeof SharedAgentRow.Type;

/** 공유된 에이전트 하나(`GET /api/agent-listings/[id]`): 공유한 버전의 설정과 이 에이전트가 쓰는 앱 */
export const SharedAgent = Schema.Struct({
    listing: Schema.Struct({ id: Schema.String, name: Schema.String, description: Schema.optionalKey(Schema.String), version: Schema.Number, status: Schema.String, publishedAt: Schema.String }),
    config: AgentConfig,
    mine: Schema.Boolean,
    apps: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, added: Schema.Boolean })),
});

export type SharedAgent = typeof SharedAgent.Type;

export const InstanceChoice = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** 내 정의로 고용했으면 그 정의. 게시본으로 고용했으면 비고 `listingId` 가 찬다(2026-11-23) */
    agentId: Schema.optionalKey(Schema.String),
    listingId: Schema.optionalKey(Schema.String),
    /** 마켓 게시본으로 고용했으면 그 게시본(2026-11-23) */
    marketListingId: Schema.optionalKey(Schema.String),
    /** 게시본으로 고용했으면 그 게시본 버전의 앱 칸. 칸이 없는 버전이면 없다(프로젝트 「앱」 탭이 읽는다) */
    listingApps: Schema.optionalKey(Schema.Array(Schema.String)),
    agentName: Schema.String,
    version: Schema.Number,
    status: Schema.Literals(["active", "paused", "archived"]),
    hiredAt: Schema.optionalKey(Schema.String),
    model: Schema.String,
    effort: Schema.optionalKey(Schema.String),
    mode: Schema.optionalKey(Schema.String),
    /** 하모니의 내부 줄(agent_instance)인가. 「에이전트 추가」의 선택지에서 빠진다 */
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

/** 내가 만든 에이전트 정의(2026-11-20). 하모니는 서지 않는다(`orgDefinitions`, 2026-11-19) */
export const listAgents = async (): Promise<ReadonlyArray<AgentRow>> => orgDefinitions((await read(Schema.Array(AgentRow), paths.agentsApi())) ?? []);

/** 마켓플레이스의 에이전트(2026-11-23). 「에이전트 고용하기」 대화 상자가 열 때 읽는다. 읽지 못하면 비어 있다 */
export const listMarketAgents = async (): Promise<ReadonlyArray<MarketAgentRow>> => (await read(Schema.Array(MarketAgentRow), paths.agentMarketApi())) ?? [];

export const agentDetail = (id: string): Promise<AgentDetail | undefined> => read(AgentDetail, paths.agentApi(id));

/* 에이전트 만들기는 Server Action 이다(`(app)/_lib/agentActions.ts`, 2026-11-12) */

/* 에이전트 고치기는 Server Action 이다(`(app)/_lib/agentActions.ts`, 판정은 `lib/agentSave.ts`) */

export interface DeploymentDraft
{
    readonly name: string;
    readonly agentVersion?: number;
    readonly initialMessage?: string;
    readonly budgetUsd?: number;
    readonly environmentId?: string;
}

/* 고용한 에이전트의 상태 · 실행은 Server Action 이다(`(app)/_lib/deploymentActions.ts`) */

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

export const listAgentInstances = async (): Promise<ReadonlyArray<InstanceChoice>> => (await read(Schema.Array(InstanceChoice), paths.instancesApi())) ?? [];

/* 인스턴스의 메모리는 세션 화면이 서버에서 읽는다(`(app)/sessions/_lib/loadSession.ts`) */
