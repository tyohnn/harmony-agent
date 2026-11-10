import { Schema } from "effect";

import type { Actor } from "@os-playground/agents";

import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";

/**
 * 팀 · 프로젝트의 함께하는 이 창구를 부르는 함수들. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 사람과 배포는 이름을 붙여 온다(`NamedActor`). 판정받는 쪽의 모양(`Actor`)으로 돌려보낼 때는 `actorOf` 로 이름을 뗀다.
 */
export const NamedActor = Schema.Union([
    Schema.Struct({ type: Schema.Literal("user"), userId: Schema.String, name: Schema.String }),
    Schema.Struct({ type: Schema.Literal("instance"), instanceId: Schema.String, name: Schema.String }),
]);

export type NamedActor = typeof NamedActor.Type;

export const actorOf = (actor: NamedActor): Actor => (actor.type === "user" ? { type: "user", userId: actor.userId } : { type: "instance", instanceId: actor.instanceId });

export const actorKey = (actor: Actor): string => (actor.type === "user" ? `user:${actor.userId}` : `instance:${actor.instanceId}`);

/** 채널의 공개 여부(12b) */
export const Visibility = Schema.Literals(["public", "private"]);

export type Visibility = typeof Visibility.Type;

const TeamRow = Schema.Struct({ id: Schema.String, name: Schema.String, createdAt: Schema.String, visibility: Visibility, members: Schema.Number, lead: Schema.NullOr(Schema.String), everyone: Schema.optionalKey(Schema.Boolean) });

export type TeamRow = typeof TeamRow.Type;

const TeamMemberRow = Schema.Union([
    Schema.Struct({ type: Schema.Literal("user"), userId: Schema.String, name: Schema.String, joinedAt: Schema.String, removable: Schema.Boolean }),
    Schema.Struct({ type: Schema.Literal("instance"), instanceId: Schema.String, name: Schema.String, joinedAt: Schema.String, removable: Schema.Boolean }),
]);

export const TeamDetail = Schema.Struct({
    team: Schema.Struct({ id: Schema.String, name: Schema.String, createdAt: Schema.String, visibility: Visibility, everyone: Schema.Boolean, lead: Schema.NullOr(Schema.String), leadInstanceId: Schema.optionalKey(Schema.String) }),
    members: Schema.Array(TeamMemberRow),
    projects: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, createdAt: Schema.String, origin: Schema.Boolean })),
    /** 창의 사람. 팀원으로 더할 수 있는 사람이다 */
    me: Schema.Struct({ type: Schema.Literal("user"), userId: Schema.String, name: Schema.String }),
});

export type TeamDetail = typeof TeamDetail.Type;

/** 프로젝트에 함께하는 이. `members` 는 함께하는 팀의 팀원과 초대한 이 모두이고, `candidates` 는 그 가운데 코디네이터로 고를 수 있는 배포다 */
export const Staffing = Schema.Struct({
    teams: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, origin: Schema.Boolean })),
    coordinator: NamedActor,
    invitees: Schema.Array(NamedActor),
    members: Schema.Array(NamedActor),
    candidates: Schema.Array(NamedActor),
});

export type Staffing = typeof Staffing.Type;

const Created = Schema.Struct({ id: Schema.String });

const Ok = Schema.Unknown;

export const listTeams = async (): Promise<ReadonlyArray<TeamRow> | undefined> => read(Schema.Array(TeamRow), paths.teamsApi());

export const createTeam = (name: string, visibility: Visibility = "public", purpose = ""): Promise<Sent<{ readonly id: string }>> =>
    send(Created, paths.teamsApi(), json("POST", { name, visibility, purpose }));

/** 채널의 목적과 부른 사람이 고칠 수 있는지 */
export const ChannelPurpose = Schema.Struct({ purpose: Schema.String, editable: Schema.Boolean });

export type ChannelPurpose = typeof ChannelPurpose.Type;

export const channelPurpose = (kind: "team" | "project", id: string): Promise<Sent<ChannelPurpose>> => send(ChannelPurpose, paths.channelPurposeApi(kind, id));

export const saveChannelPurpose = (kind: "team" | "project", id: string, purpose: string): Promise<Sent<ChannelPurpose>> =>
    send(ChannelPurpose, paths.channelPurposeApi(kind, id), json("PUT", { purpose }));

export const teamDetail = (id: string): Promise<Sent<TeamDetail>> => send(TeamDetail, paths.teamApi(id));

export const addMember = (teamId: string, member: Actor): Promise<Sent<unknown>> => send(Ok, paths.teamMembersApi(teamId), json("POST", { member }));

export const removeMember = (teamId: string, member: Actor): Promise<Sent<unknown>> => send(Ok, paths.teamMembersApi(teamId), json("DELETE", { member }));

export const setLead = (teamId: string, instanceId: string | null): Promise<Sent<unknown>> => send(Ok, paths.teamLeadApi(teamId), json("PUT", { instanceId }));

export interface ProjectDraft
{
    readonly name: string;
    /** 연 팀. 없으면 팀 없이 여는 프로젝트이고 `coordinator` 를 꼭 준다 */
    readonly originTeamId?: string;
    readonly teamIds: ReadonlyArray<string>;
    readonly coordinator?: Actor;
    readonly visibility?: Visibility;
    readonly purpose?: string;
}

/** 팀과 함께 프로젝트를 연다. 연 프로젝트의 번호를 돌려준다 */
export const openProject = (draft: ProjectDraft): Promise<Sent<{ readonly id: string }>> => send(Created, paths.projectsApi(), json("POST", draft));

/** 프로젝트를 고정하거나 고정을 푼다 */
export const pinProject = (id: string, pinned: boolean): Promise<Sent<unknown>> => send(Ok, paths.projectApi(id), json("PATCH", { pinned }));

export const projectStaffing = (id: string): Promise<Sent<Staffing>> => send(Staffing, paths.projectStaffingApi(id));

export const invite = (projectId: string, invitee: Actor): Promise<Sent<unknown>> => send(Ok, paths.projectInviteesApi(projectId), json("POST", { invitee }));

export const setCoordinator = (projectId: string, coordinator: Actor): Promise<Sent<unknown>> =>
    send(Ok, paths.projectCoordinatorApi(projectId), json("PUT", { coordinator }));
