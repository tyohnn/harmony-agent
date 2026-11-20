import { Schema } from "effect";

import type { Actor } from "@os-playground/agents";

import { paths } from "./paths";
import { read, send, type Sent } from "./request";

/**
 * 팀 · 프로젝트의 함께하는 이 창구를 호출하는 함수들. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 사람과 고용한 에이전트는 이름을 붙여 온다(`NamedActor`). 판정받는 쪽의 모양(`Actor`)으로 돌려보낼 때는 `actorOf` 로 이름을 뗀다.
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

/** 프로젝트에 함께하는 이. `members` 는 함께하는 팀의 팀원과 초대한 이 모두이고, `candidates` 는 그 가운데 코디네이터로 선택할 수 있는 고용한 에이전트다 */
export const Staffing = Schema.Struct({
    teams: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, origin: Schema.Boolean })),
    coordinator: NamedActor,
    invitees: Schema.Array(NamedActor),
    members: Schema.Array(NamedActor),
    candidates: Schema.Array(NamedActor),
    /** 코디네이터를 바꿀 수 있는가. 프로젝트를 만든 사람만 바꾼다(2026-11-18) */
    editable: Schema.Boolean,
});

export type Staffing = typeof Staffing.Type;

export const listTeams = async (): Promise<ReadonlyArray<TeamRow> | undefined> => read(Schema.Array(TeamRow), paths.teamsApi());

/** 채널의 목적과 호출한 사람이 고칠 수 있는지 */
export const ChannelPurpose = Schema.Struct({ purpose: Schema.String, editable: Schema.Boolean });

export type ChannelPurpose = typeof ChannelPurpose.Type;

/** 프로젝트의 규칙(2026-11-18)과 호출한 사람이 고칠 수 있는지. 프로젝트 설정이 서버에서 읽어 받는다 */
export const ProjectRules = Schema.Struct({ rules: Schema.Array(Schema.String), editable: Schema.Boolean });

export type ProjectRules = typeof ProjectRules.Type;

export const channelPurpose = (kind: "team" | "project", id: string): Promise<Sent<ChannelPurpose>> => send(ChannelPurpose, paths.channelPurposeApi(kind, id));

export const teamDetail = (id: string): Promise<Sent<TeamDetail>> => send(TeamDetail, paths.teamApi(id));

/* 팀 만들기 · 팀원 · 팀 코디네이터 · 프로젝트 만들기 · 코디네이터 · 초대 · 목적 저장은 Server Action 이다(`(app)/_lib/teamActions.ts` · `projectActions.ts` · `channelActions.ts`, 2026-11-12) */

/** 프로젝트를 여는 몸. 연 프로젝트의 번호가 돌아온다 */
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

