import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 채널 창구를 호출하는 함수들. 프로젝트의 머리와 세션 줄을 읽고, 본문에 말을 남긴다. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 받는 이(호출한 에이전트 · 코디네이터)는 서버가 선택한다. 화면은 받은 세션 줄을 그리기만 한다.
 */
export type ChannelKind = "project";

const Status = Schema.Literals(["starting", "running", "waiting", "finished", "failed"]);

export type ThreadStatus = typeof Status.Type;

const Callable = Schema.Struct({ instanceId: Schema.String, name: Schema.String });

/** 입력칸의 `@` 후보. 구성원 에이전트 · 구성원 사람 · 채널에 없는 에이전트(`inChannel: false`, 선택하면 더할지 묻는다) 턴이다 */
export const ChannelCandidate = Schema.Struct({ kind: Schema.Literals(["agent", "person"]), id: Schema.String, name: Schema.String, inChannel: Schema.Boolean });

export type ChannelCandidate = typeof ChannelCandidate.Type;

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
    sessions: Schema.Array(SessionLine),
});

export type ChannelFeed = typeof ChannelFeed.Type;

export const Posted = Schema.Struct({ id: Schema.String, sessionId: Schema.optionalKey(Schema.String) });

