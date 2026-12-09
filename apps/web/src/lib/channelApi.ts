import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 채널 창구를 호출하는 함수들. 본문과 스레드를 읽고, 본문에 말을 남기고, 스레드에 답한다. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 받는 이(호출한 에이전트 · 코디네이터)는 서버가 선택한다. 화면은 받은 스레드를 그리기만 한다.
 */
export type ChannelKind = "project";

const Status = Schema.Literals(["starting", "running", "waiting", "finished", "failed"]);

export type ThreadStatus = typeof Status.Type;

const Callable = Schema.Struct({ instanceId: Schema.String, name: Schema.String });

/** 입력칸의 `@` 후보. 구성원 에이전트 · 구성원 사람 · 채널에 없는 에이전트(`inChannel: false`, 선택하면 더할지 묻는다) 턴이다 */
export const ChannelCandidate = Schema.Struct({ kind: Schema.Literals(["agent", "person"]), id: Schema.String, name: Schema.String, inChannel: Schema.Boolean });

export type ChannelCandidate = typeof ChannelCandidate.Type;

/** 코디네이터의 줄(10c-5)이 스레드에 세우는 말: 사람이 남긴 말 · 에이전트가 전한 메시지 · 코디네이터의 답 */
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

/** 프로젝트의 일하는 세션 한 줄(2026-12-09, 커널의 `ProjectSessionLine`). 「세션」 탭과 작업의 패널이 읽는다 */
const SessionLine = Schema.Struct({
    sessionId: Schema.String,
    instanceId: Schema.optionalKey(Schema.String),
    agent: Schema.String,
    title: Schema.String,
    status: Status,
    summary: Schema.String,
    said: Schema.Number,
    startedAt: Schema.String,
    updatedAt: Schema.String,
    /** 뿌리 메시지 아래 선 세션이면 그 뿌리. 답하기가 아직 이 번호로 간다 */
    threadId: Schema.optionalKey(Schema.String),
    /** 끝난 세션이면 끝낸 때 · 결과와, 끝낸 이가 조직에 있으면 그 종류와 이름 */
    closed: Schema.optionalKey(Schema.Struct({ at: Schema.String, type: Schema.optionalKey(Schema.Literals(["user", "instance"])), by: Schema.optionalKey(Schema.String), result: Schema.String })),
    task: Schema.optionalKey(Schema.Struct({ id: Schema.String, status: Schema.String, root: Schema.Boolean })),
});

export type SessionLine = typeof SessionLine.Type;

/** 코디네이터의 채널 세션(10c-5). 채널마다 하나다 */
const ChannelSession = Schema.Struct({
    sessionId: Schema.String,
    status: Status,
    /** 그 세션이 열린 때(2026-11-23). 뿌리 작업의 카드를 대화의 그 때에 끼울 때 이벤트 시각에 더한다 */
    startedAt: Schema.optionalKey(Schema.String),
});

export const ChannelFeed = Schema.Struct({
    name: Schema.String,
    /** 채널의 공개 여부(12b) */
    visibility: Schema.Literals(["public", "private"]),
    /** 들어온 사람이 이 채널의 구성원이다. 구성원만 에이전트를 멘션한다 */
    member: Schema.Boolean,
    /** 아직 서지 않았거나 코디네이터가 없으면 없다 */
    channelSession: Schema.optionalKey(ChannelSession),
    coordinator: Schema.optionalKey(Callable),
    roster: Schema.Array(Callable),
    mentionable: Schema.Array(ChannelCandidate),
    posts: Schema.Array(Post),
    sessions: Schema.Array(SessionLine),
});

export type ChannelFeed = typeof ChannelFeed.Type;

export const Posted = Schema.Struct({ id: Schema.String, sessionId: Schema.optionalKey(Schema.String) });

export const Replied = Schema.Struct({ sessionId: Schema.String });

export const Completed = Schema.Struct({ at: Schema.String, result: Schema.String });

