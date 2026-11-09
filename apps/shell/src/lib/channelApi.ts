import { Schema } from "effect";

import { TurnOptions } from "@os-playground/session";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 채널 창구를 부르는 함수들. 본문과 스레드를 읽고, 본문에 말을 남기고, 스레드에 답한다. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 받는 이(부른 에이전트 · 코디네이터)는 서버가 고른다. 화면은 받은 스레드를 그리기만 한다.
 */
export type ChannelKind = "team" | "project";

const Status = Schema.Literals(["starting", "running", "waiting", "finished", "failed"]);

export type ThreadStatus = typeof Status.Type;

const Callable = Schema.Struct({ instanceId: Schema.String, name: Schema.String });

/** 입력칸의 `@` 후보. 구성원 에이전트 · 구성원 사람 · 채널에 없는 에이전트(`inChannel: false`, 고르면 더할지 묻는다) 차례다 */
export const ChannelCandidate = Schema.Struct({ kind: Schema.Literals(["agent", "person"]), id: Schema.String, name: Schema.String, inChannel: Schema.Boolean });

export type ChannelCandidate = typeof ChannelCandidate.Type;

/** 코디네이터의 줄(10c-5)이 스레드에 세우는 말: 사람이 남긴 말 · 에이전트가 전한 말 · 코디네이터의 답 */
const CoordinatorLine = Schema.Struct({ at: Schema.String, role: Schema.Literals(["human", "relay", "coordinator"]), who: Schema.String, text: Schema.String });

export type CoordinatorLine = typeof CoordinatorLine.Type;

const Thread = Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.optionalKey(Schema.String),
    name: Schema.String,
    status: Status,
    summary: Schema.String,
    said: Schema.Number,
    startedAt: Schema.String,
    updatedAt: Schema.String,
    /** 코디네이터의 줄이면 그 스레드에서 채널 세션이 받은 말과 답. 세션 번호는 채널 세션이다 */
    lines: Schema.optionalKey(Schema.Array(CoordinatorLine)),
});

export type Thread = typeof Thread.Type;

const Post = Schema.Struct({
    id: Schema.String,
    at: Schema.String,
    text: Schema.String,
    author: Schema.Struct({ type: Schema.Literals(["user", "instance"]), name: Schema.String }),
    threads: Schema.Array(Thread),
    legacy: Schema.Boolean,
    /** 끝난 스레드면(10c-5) 끝낸 때 · 끝낸 이의 종류와 이름 · 결과 */
    done: Schema.optionalKey(Schema.Struct({ at: Schema.String, type: Schema.Literals(["user", "instance"]), by: Schema.String, result: Schema.String })),
});

export type Post = typeof Post.Type;

/** 코디네이터의 채널 세션(10c-5). 채널마다 하나다 */
const ChannelSession = Schema.Struct({ sessionId: Schema.String, status: Status });

export const ChannelFeed = Schema.Struct({
    name: Schema.String,
    /** 채널의 공개 여부(12b) */
    visibility: Schema.Literals(["public", "private"]),
    /** 들어온 사람이 이 채널의 구성원이다. 구성원만 에이전트를 부른다 */
    member: Schema.Boolean,
    /** 공개 채널이고 아직 구성원이 아니라 한 번에 들어올 수 있다 */
    canJoin: Schema.Boolean,
    /** 아직 서지 않았거나 코디네이터가 없으면 없다 */
    channelSession: Schema.optionalKey(ChannelSession),
    coordinator: Schema.optionalKey(Callable),
    roster: Schema.Array(Callable),
    mentionable: Schema.Array(ChannelCandidate),
    posts: Schema.Array(Post),
});

export type ChannelFeed = typeof ChannelFeed.Type;

const Posted = Schema.Struct({ id: Schema.String, sessionId: Schema.optionalKey(Schema.String) });

const Replied = Schema.Struct({ sessionId: Schema.String });

export const channelFeed = (kind: ChannelKind, id: string): Promise<Sent<ChannelFeed>> => send(ChannelFeed, paths.channelApi(kind, id));

export const postToChannel = (kind: ChannelKind, id: string, text: string, options?: TurnOptions): Promise<Sent<typeof Posted.Type>> =>
    send(Posted, paths.channelApi(kind, id), json("POST", { text, ...(options === undefined ? {} : { options }) }));

const Standing = Schema.Struct({ visibility: Schema.Literals(["public", "private"]), member: Schema.Boolean, canJoin: Schema.Boolean });

/** 공개 채널에 들어온다. 들어온 뒤의 처지를 돌려준다 */
export const joinChannel = (kind: ChannelKind, id: string): Promise<Sent<typeof Standing.Type>> => send(Standing, paths.channelJoinApi(kind, id), json("POST", {}));

export const replyInThread = (messageId: string, text: string, options?: TurnOptions): Promise<Sent<typeof Replied.Type>> =>
    send(Replied, paths.threadMessagesApi(messageId), json("POST", { text, ...(options === undefined ? {} : { options }) }));

const Completed = Schema.Struct({ at: Schema.String, result: Schema.String });

/** 스레드를 끝낸다(사람의 「완료」). 팀 코디네이터 · 코디네이터에게 알림이 간다 */
export const completeThread = (messageId: string): Promise<Sent<typeof Completed.Type>> => send(Completed, paths.threadDoneApi(messageId), json("POST", {}));

/** 채널의 계획(2026-11-06). 작업마다 한 줄이고 목록의 차례다 */
export const PlanItem = Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    status: Schema.Literals(["pending", "in_progress", "completed"]),
    activeForm: Schema.optionalKey(Schema.String),
    ownerId: Schema.optionalKey(Schema.String),
    threadId: Schema.optionalKey(Schema.String),
});

export type PlanItem = typeof PlanItem.Type;

export const ChannelPlan = Schema.Struct({ items: Schema.Array(PlanItem), editable: Schema.Boolean });

export type ChannelPlan = typeof ChannelPlan.Type;

export const channelPlan = (kind: ChannelKind, id: string): Promise<Sent<ChannelPlan>> => send(ChannelPlan, paths.channelPlanApi(kind, id));

export const addPlanItem = (kind: ChannelKind, id: string, title: string): Promise<Sent<ChannelPlan>> => send(ChannelPlan, paths.channelPlanApi(kind, id), json("POST", { title }));

export const updatePlanItem = (kind: ChannelKind, id: string, change: { readonly id: string; readonly title?: string; readonly status?: PlanItem["status"] }): Promise<Sent<ChannelPlan>> =>
    send(ChannelPlan, paths.channelPlanApi(kind, id), json("PATCH", change));

export const removePlanItem = (kind: ChannelKind, id: string, itemId: string): Promise<Sent<ChannelPlan>> => send(ChannelPlan, paths.channelPlanApi(kind, id), json("DELETE", { id: itemId }));
