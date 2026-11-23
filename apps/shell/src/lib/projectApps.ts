import { appsToLoad, editsDefinition, type AgentConfig } from "@os-playground/agents";

/** 연결 하나의 상태(`components/apps/connection.ts` 의 `ConnectionState` 와 같다) */
type ConnectionState = "not-connected" | "connected" | "needs-reconnect";

/**
 * 프로젝트 화면 오른쪽 「앱」 탭의 줄(2026-11-18). 이 프로젝트의 에이전트(코디네이터 + 더한 에이전트)마다 에이전트 정의에 적힌 앱과 그 앱의 연결 상태를 묶는다.
 *
 * ⚠ 어느 앱을 싣는지는 세션과 같은 규칙(도메인의 `appsToLoad`)이다. 앱 칸이 없는 옛 에이전트 정의는 설치한 앱을 모두 싣고(`all`),
 *   에이전트 정의에 적혔지만 추가하지 않은 앱은 「추가 안 됨」으로 남긴다.
 * ⚠ 고용한 에이전트가 버전을 고정했으면 그 버전의 에이전트 정의를, 아니면 지금 버전을 읽는다. 세션이 싣는 것과 같다. 게시본으로 고용했으면 그 게시본 버전의 앱 칸이다(2026-11-23).
 * ⚠ 연결 상태는 보는 사람의 연결(`GET /api/connections?for=me`, 2026-11-18 부터 연결은 사람마다)이다. 그 목록에 없는 앱은 지켜지지 않아 연결할 것이 없다(`open`).
 * ⚠ 하모니의 에이전트 정의는 고칠 수 없다(관리하는 에이전트, 2026-11-08). 그 줄은 보기만 한다(`editable: false`). 게시본으로 고용한 에이전트도 같다(2026-11-23).
 */
export type ProjectAppStatus = ConnectionState | "open" | "not-installed";

export interface ProjectAppRow
{
    readonly id: string;
    readonly name: string;
    readonly status: ProjectAppStatus;
}

export interface ProjectAgentApps
{
    readonly instanceId: string;
    readonly name: string;
    readonly lead: boolean;
    /** 에이전트 정의의 번호. 읽지 못했으면 없다 */
    readonly agentId?: string;
    readonly editable: boolean;
    /** 에이전트 정의에 앱 칸이 없어 설치한 앱을 모두 싣는다 */
    readonly all: boolean;
    readonly apps: ReadonlyArray<ProjectAppRow>;
    /** 에이전트 정의를 읽지 못했다 */
    readonly unread: boolean;
}

export interface AgentDefinitionSource
{
    readonly agent: { readonly id: string; readonly config: Pick<AgentConfig, "apps"> };
    readonly versions: ReadonlyArray<{ readonly version: number; readonly config: Pick<AgentConfig, "apps"> }>;
    readonly instances: ReadonlyArray<{ readonly id: string; readonly agentVersion?: number }>;
}

export interface ProjectAppsInput
{
    /** 코디네이터가 앞이다 */
    readonly agents: ReadonlyArray<{ readonly instanceId: string; readonly name: string; readonly lead: boolean }>;
    /** 고용한 에이전트 → 에이전트 정의 번호 · 하모니인지 */
    readonly choices: ReadonlyArray<{ readonly id: string; readonly agentId?: string; readonly harmony?: boolean; readonly listingId?: string; readonly marketListingId?: string; readonly listingApps?: ReadonlyArray<string> }>;
    /** 에이전트 정의 번호 → 그 에이전트 정의 */
    readonly definitions: ReadonlyMap<string, AgentDefinitionSource>;
    readonly installed: ReadonlyArray<{ readonly id: string; readonly name: string }>;
    readonly connections: ReadonlyArray<{ readonly appId: string; readonly state: ConnectionState; readonly protected: boolean }>;
}

/** 고용한 에이전트가 싣는 에이전트 정의의 앱 칸 */
const definedApps = (source: AgentDefinitionSource, instanceId: string): Pick<AgentConfig, "apps"> =>
{
    const pinned = source.instances.find((instance) => instance.id === instanceId)?.agentVersion;
    const config = pinned === undefined ? source.agent.config : source.versions.find((version) => version.version === pinned)?.config ?? source.agent.config;

    return config.apps === undefined ? {} : { apps: config.apps };
};

export const projectApps = (input: ProjectAppsInput): ReadonlyArray<ProjectAgentApps> =>
{
    const names = new Map(input.installed.map((app) => [app.id, app.name]));
    const states = new Map(input.connections.filter((row) => row.protected).map((row) => [row.appId, row.state]));
    const statusOf = (appId: string): ProjectAppStatus => states.get(appId) ?? "open";

    return input.agents.map((agent) =>
    {
        const choice = input.choices.find((item) => item.id === agent.instanceId);
        const source = choice?.agentId === undefined ? undefined : input.definitions.get(choice.agentId);
        // ⚠ 게시본으로 고용한 에이전트(`agentId` 가 없다, 2026-11-23)는 정의를 고치지 못한다
        const base = { instanceId: agent.instanceId, name: agent.name, lead: agent.lead, editable: choice !== undefined && choice.harmony !== true && choice.agentId !== undefined && editsDefinition(choice), ...(choice?.agentId === undefined ? {} : { agentId: choice.agentId }) };

        // ⚠ 게시본(조직 공유 · 마켓)으로 고용한 에이전트는 그 게시본 버전의 앱 칸을 읽는다(창구가 `listingApps` 로 싣는다, 칸이 없으면 옛 정의처럼 설치한 앱 모두)
        const config = source !== undefined
            ? definedApps(source, agent.instanceId)
            : choice === undefined || (choice.listingId === undefined && choice.marketListingId === undefined) ? undefined : (choice.listingApps === undefined ? {} : { apps: choice.listingApps });

        if (config === undefined)
        {
            return { ...base, all: false, apps: [], unread: true };
        }

        const loaded = appsToLoad(config, input.installed.map((app) => app.id));

        return {
            ...base,
            all: config.apps === undefined,
            unread: false,
            apps: [
                ...loaded.ids.map((id) => ({ id, name: names.get(id) ?? id, status: statusOf(id) })),
                ...loaded.dropped.map((dropped) => ({ id: dropped.appId, name: dropped.appId, status: "not-installed" as const })),
            ],
        };
    });
};
