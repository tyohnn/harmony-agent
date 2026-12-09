import { Schema } from "effect";

import type { Actor } from "@os-playground/agents";

import { paths } from "./paths";
import { send, type Sent } from "./request";

/**
 * 프로젝트의 함께하는 이 · 목적 · 규칙 창구의 모양. 받은 JSON 은 Schema 로 읽는다. 팀은 2026-11-20 에 걷었다.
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

/** 프로젝트에 함께하는 이. 코디네이터(늘 하모니) · 따로 더한 이(`invitees`) · 함께하는 이 모두(`members`)다 */
export const Staffing = Schema.Struct({
    coordinator: NamedActor,
    invitees: Schema.Array(NamedActor),
    members: Schema.Array(NamedActor),
    /** 에이전트를 더하고 뺄 수 있는가. 프로젝트를 만든 사람만이다(2026-11-18) */
    editable: Schema.Boolean,
});

export type Staffing = typeof Staffing.Type;

/** 채널의 목적과 호출한 사람이 고칠 수 있는지 */
export const ChannelPurpose = Schema.Struct({ purpose: Schema.String, editable: Schema.Boolean });

export type ChannelPurpose = typeof ChannelPurpose.Type;

/** 프로젝트의 규칙(2026-11-18)과 호출한 사람이 고칠 수 있는지. 프로젝트 설정이 서버에서 읽어 받는다 */
export const ProjectRules = Schema.Struct({ rules: Schema.Array(Schema.String), editable: Schema.Boolean });

export type ProjectRules = typeof ProjectRules.Type;

export const channelPurpose = (id: string): Promise<Sent<ChannelPurpose>> => send(ChannelPurpose, paths.channelPurposeApi("project", id));

/* 프로젝트 만들기 · 에이전트 더하기와 빼기 · 목적 저장은 Server Action 이다(`(app)/_lib/projectActions.ts` · `channelActions.ts`, 2026-11-12) */

/** 프로젝트를 여는 몸. 연 프로젝트의 번호가 돌아온다. 프로젝트는 팀 없이만 열리고 코디네이터는 늘 하모니다(2026-11-20) */
export interface ProjectDraft
{
    readonly name: string;
    readonly visibility?: Visibility;
    readonly purpose?: string;
}
