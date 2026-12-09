import { Schema } from "effect";

import { GET as agentGet } from "@/app/api/agents/[id]/route";
import { GET as togglesGet } from "@/app/api/channels/[kind]/[id]/toggles/route";
import { GET as connectionsGet } from "@/app/api/connections/route";
import { GET as purposeGet } from "@/app/api/channels/[kind]/[id]/purpose/route";
import { GET as projectAppsGet } from "@/app/api/projects/[id]/apps/route";
import { GET as rulesGet } from "@/app/api/projects/[id]/rules/route";
import { GET as triggersGet } from "@/app/api/projects/[id]/triggers/route";
import { ConnectionListing } from "@/components/apps/connectionRows";
import { AgentDetail, type InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { projectAgents } from "@/lib/projectAgents";
import { projectApps, type ProjectAgentApps } from "@/lib/projectApps";
import { serverTabFrom } from "@/lib/projectTabs";
import type { Sent } from "@/lib/request";
import { ChannelPurpose, ProjectRules, type Staffing } from "@/lib/projectApi";
import { ChannelToggles } from "@/lib/toggles";
import { ProjectTriggers } from "@/lib/triggersApi";
import type { Params } from "@/lib/urlState";

import { readRoute } from "../../_lib/route";

/**
 * 프로젝트 화면 오른쪽의 서버 탭(`?tab=`)이 그리는 값(2026-11-18, `lib/projectTabs.ts`). 연 탭의 값만 읽는다(`.claude/rules/data-fetching.md`).
 *
 * - 설정(`?tab=settings`): 목적 · 규칙 · 프로젝트의 트리거.
 * - 앱(`?tab=apps`): 에이전트마다 에이전트 정의에 적힌 앱과 연결 상태(`projectApps`), 커넥터 · 스킬 켜기. 걷은 「연결」 창의 자리다.
 *   프로젝트는 만든 사람 하나의 것이고 턴은 그 사람이 추가한 앱으로 돈다. 그래서 앱 목록은 누가 보든 만든 사람의 것이다(`GET /api/projects/[id]/apps`, 2026-11-19).
 *   연결 상태는 보는 사람의 연결로 짓고 만든 사람에게만 보인다(`ProjectAppsPanel` 의 `viewOnly`). 연결은 앱 상세에서 맺는다.
 *
 * ⚠ 읽지 못한 값은 `undefined` 이고 탭은 그 칸을 세우지 않는다. 탭이 닫혀 있으면 아무것도 읽지 않는다.
 * ⚠ 에이전트 정의는 에이전트 정의마다 하나씩 함께 읽는다(`Promise.all`). 프로젝트의 에이전트는 몇 안 되고, 정의와 버전을 한 번에 주는 창구가 따로 없다.
 * ⚠ 구성원 · 고용한 에이전트 목록은 페이지가 이미 읽는 약속을 받아 다시 읽지 않는다.
 */
export interface ProjectSettingsValues
{
    readonly purpose: ChannelPurpose | undefined;
    readonly rules: ProjectRules | undefined;
    readonly triggers: ProjectTriggers | undefined;
}

export interface ProjectAppsValues
{
    readonly agents: ReadonlyArray<ProjectAgentApps>;
    /** 이 프로젝트의 커넥터 · 스킬 켜기 */
    readonly toggles: ChannelToggles | undefined;
}

export interface ProjectTabValues
{
    readonly settings?: ProjectSettingsValues;
    readonly apps?: ProjectAppsValues;
}

/** 페이지가 함께 읽는 값. 앱 탭이 다시 읽지 않고 받는다 */
export interface ProjectContext
{
    readonly staffing: Promise<Staffing | undefined>;
    readonly choices: Promise<ReadonlyArray<InstanceChoice>>;
}

/** 프로젝트를 만든 사람이 추가한 앱 */
const MakerApps = Schema.Struct({ apps: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })) });

const valueOf = <A>(sent: Sent<A>): A | undefined => (sent.ok ? sent.value : undefined);

const loadSettings = async (id: string): Promise<ProjectSettingsValues> =>
{
    const [purpose, rules, triggers] = await Promise.all([
        readRoute(ChannelPurpose, purposeGet, paths.channelPurposeApi("project", id), { params: { kind: "project", id } }),
        readRoute(ProjectRules, rulesGet, paths.projectRulesApi(id), { params: { id } }),
        readRoute(ProjectTriggers, triggersGet, paths.projectTriggersApi(id), { params: { id } }),
    ]);

    return { purpose: valueOf(purpose), rules: valueOf(rules), triggers: valueOf(triggers) };
};

const loadDefinition = async (agentId: string): Promise<readonly [string, AgentDetail] | undefined> =>
{
    const sent = await readRoute(AgentDetail, agentGet, paths.agentApi(agentId), { params: { id: agentId } });

    return sent.ok ? [agentId, sent.value] : undefined;
};

const loadApps = async (id: string, context: ProjectContext): Promise<ProjectAppsValues> =>
{
    const [staffing, choices, installed, toggles, listed] = await Promise.all([
        context.staffing,
        context.choices,
        readRoute(MakerApps, projectAppsGet, paths.projectAppsApi(id), { params: { id } }),
        readRoute(ChannelToggles, togglesGet, paths.channelTogglesApi("project", id), { params: { kind: "project", id } }),
        readRoute(ConnectionListing, connectionsGet, paths.connectionsApi(), { params: {} }),
    ]);
    const agents = staffing === undefined ? { coordinator: undefined, members: [] } : projectAgents(staffing, choices);
    const rows = [...(agents.coordinator === undefined ? [] : [{ ...agents.coordinator, lead: true }]), ...agents.members.map((member) => ({ ...member, lead: false }))]
        .map((agent) => ({ instanceId: agent.id, name: agent.name, lead: agent.lead }));
    const agentIds = [...new Set(rows.flatMap((row) => choices.filter((choice) => choice.id === row.instanceId).flatMap((choice) => (choice.agentId === undefined ? [] : [choice.agentId]))))];
    const definitions = await Promise.all(agentIds.map(loadDefinition));

    return {
        agents: projectApps({
            agents: rows,
            choices,
            definitions: new Map(definitions.flatMap((entry) => (entry === undefined ? [] : [entry]))),
            installed: valueOf(installed)?.apps ?? [],
            connections: valueOf(listed)?.rows ?? [],
        }),
        toggles: valueOf(toggles),
    };
};

export const loadProjectTab = async (id: string, search: Params, context: ProjectContext): Promise<ProjectTabValues> =>
{
    const tab = serverTabFrom(search);

    return tab === "settings" ? { settings: await loadSettings(id) } : tab === "apps" ? { apps: await loadApps(id, context) } : {};
};
