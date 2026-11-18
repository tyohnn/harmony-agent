import { Schema } from "effect";

import { GET as purposeGet } from "@/app/api/channels/[kind]/[id]/purpose/route";
import { GET as rulesGet } from "@/app/api/projects/[id]/rules/route";
import { GET as triggersGet } from "@/app/api/projects/[id]/triggers/route";
import { GET as togglesGet } from "@/app/api/channels/[kind]/[id]/toggles/route";
import { GET as connectionsGet } from "@/app/api/connections/route";
import { GET as instancesGet } from "@/app/api/instances/route";
import { GET as teamTemplateGet } from "@/app/api/teams/[id]/template/route";
import { ConnectionListing } from "@/components/apps/connectionRows";
import { InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { ChannelPurpose, ProjectRules } from "@/lib/teamsApi";
import { TeamTemplateView } from "@/lib/templatesApi";
import { ChannelToggles } from "@/lib/toggles";
import { ProjectTriggers } from "@/lib/triggersApi";
import { choiceFrom, type Params } from "@/lib/urlState";

import { readRoute } from "./route";

/**
 * 채널의 창(팀 정보 · 참여자 · 프로젝트 설정 · 연결)은 주소에 두고, 서버가 연 창의 값만 읽는다(2026-11-12, `.claude/rules/data-fetching.md`).
 *
 * - 팀: `?details=info|members|settings` 가 팀 정보 창과 처음 선택할 탭이다. 창 안에서 탭을 옮겨도 다시 읽지 않게 창을 열 때 탭 셋의 값을 함께 읽는다.
 * - 프로젝트: `?people=1`(참여자) · `?settings=1`(프로젝트 설정) · `?connections=1`(연결: 켜기와 연결). 마지막은 인가 서버에 다녀와 돌아오는 주소이기도 하다.
 *
 * ⚠ 읽지 못한 값은 `undefined` 이고 창은 그 조각에 「읽지 못했어요」를 세운다. 배포된 에이전트 목록은 읽지 못하면 비어 있다.
 */
export const TEAM_DETAILS_TABS = ["info", "members", "settings"] as const;

export type TeamDetailsTab = typeof TEAM_DETAILS_TABS[number];

export interface TeamDialogValues
{
    readonly purpose: ChannelPurpose | undefined;
    /** 설정 탭의 커넥터 · 스킬 켜기 */
    readonly toggles: ChannelToggles | undefined;
    /** 이 팀이 넣어진 템플릿. 템플릿에서 오지 않았거나 읽지 못했으면 `null` */
    readonly template: TeamTemplateView;
    readonly deployments: ReadonlyArray<InstanceChoice>;
    readonly connections: Sent<ConnectionListing>;
}

/** 팀 정보 창. 닫혀 있으면 아무것도 읽지 않는다 */
export type TeamDialogs = { readonly details: undefined } | ({ readonly details: TeamDetailsTab } & TeamDialogValues);

export interface ProjectDialogs
{
    /** 참여자 창이 열렸으면 초대할 수 있는 배포된 에이전트 */
    readonly people?: ReadonlyArray<InstanceChoice>;
    readonly settings?: { readonly purpose: ChannelPurpose | undefined; readonly rules: ProjectRules | undefined; readonly triggers: ProjectTriggers | undefined };
    readonly connections?: { readonly toggles: ChannelToggles | undefined; readonly listed: Sent<ConnectionListing> };
}

const valueOf = <A>(sent: Sent<A>): A | undefined => (sent.ok ? sent.value : undefined);

/** 조직의 배포된 에이전트. 창의 초대 목록과 프로젝트 화면 「에이전트」 탭의 「에이전트 추가」가 읽는다 */
export const deployments = async (): Promise<ReadonlyArray<InstanceChoice>> =>
    valueOf(await readRoute(Schema.Array(InstanceChoice), instancesGet, paths.instancesApi(), { params: {} })) ?? [];

const purpose = async (kind: "team" | "project", id: string): Promise<ChannelPurpose | undefined> =>
    valueOf(await readRoute(ChannelPurpose, purposeGet, paths.channelPurposeApi(kind, id), { params: { kind, id } }));

const toggles = async (kind: "team" | "project", id: string): Promise<ChannelToggles | undefined> =>
    valueOf(await readRoute(ChannelToggles, togglesGet, paths.channelTogglesApi(kind, id), { params: { kind, id } }));

const connections = (target: string): Promise<Sent<ConnectionListing>> => readRoute(ConnectionListing, connectionsGet, paths.connectionsApi(target), { params: {} });

export const loadTeamDialogs = async (id: string, search: Params): Promise<TeamDialogs> =>
{
    if (search.get("details") === null)
    {
        return { details: undefined };
    }

    const details = choiceFrom(search, "details", TEAM_DETAILS_TABS, "info");
    const [purposeOf, togglesOf, template, choices, listed] = await Promise.all([
        purpose("team", id),
        toggles("team", id),
        readRoute(TeamTemplateView, teamTemplateGet, paths.teamTemplateApi(id), { params: { id } }),
        deployments(),
        connections(`team:${id}`),
    ]);

    return { details, purpose: purposeOf, toggles: togglesOf, template: valueOf(template) ?? null, deployments: choices, connections: listed };
};

export const loadProjectDialogs = async (id: string, search: Params): Promise<ProjectDialogs> =>
{
    const [people, settings, rules, triggers, listed] = await Promise.all([
        search.get("people") === null ? undefined : deployments(),
        search.get("settings") === null ? undefined : purpose("project", id),
        search.get("settings") === null ? undefined : readRoute(ProjectRules, rulesGet, paths.projectRulesApi(id), { params: { id } }).then((sent) => valueOf(sent)),
        search.get("settings") === null ? undefined : readRoute(ProjectTriggers, triggersGet, paths.projectTriggersApi(id), { params: { id } }).then((sent) => valueOf(sent)),
        search.get("connections") === null ? undefined : Promise.all([toggles("project", id), connections(`project:${id}`)]),
    ]);

    return {
        ...(people === undefined ? {} : { people }),
        ...(search.get("settings") === null ? {} : { settings: { purpose: settings, rules, triggers } }),
        ...(listed === undefined ? {} : { connections: { toggles: listed[0], listed: listed[1] } }),
    };
};
