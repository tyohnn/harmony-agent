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

const Thread = Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.optionalKey(Schema.String),
    name: Schema.String,
    status: Status,
    summary: Schema.String,
    said: Schema.Number,
    startedAt: Schema.String,
    updatedAt: Schema.String,
});

export type Thread = typeof Thread.Type;

const Post = Schema.Struct({
    id: Schema.String,
    at: Schema.String,
    text: Schema.String,
    author: Schema.Struct({ type: Schema.Literals(["user", "instance"]), name: Schema.String }),
    threads: Schema.Array(Thread),
    legacy: Schema.Boolean,
});

export type Post = typeof Post.Type;

/** 코디네이터의 채널 세션 하나(10c-4). 채널마다 하루에 하나이고 날짜는 그 채널의 시간대로 센다 */
const DaySession = Schema.Struct({ sessionId: Schema.String, day: Schema.String, status: Status });

export type DaySession = typeof DaySession.Type;

export const ChannelFeed = Schema.Struct({
    name: Schema.String,
    /** 채널의 공개 여부(12b) */
    visibility: Schema.Literals(["public", "private"]),
    /** 들어온 사람이 이 채널의 구성원이다. 구성원만 에이전트를 부른다 */
    member: Schema.Boolean,
    /** 공개 채널이고 아직 구성원이 아니라 한 번에 들어올 수 있다 */
    canJoin: Schema.Boolean,
    /** 날짜가 늦은 것이 먼저다 */
    days: Schema.Array(DaySession),
    coordinator: Schema.optionalKey(Callable),
    roster: Schema.Array(Callable),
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
