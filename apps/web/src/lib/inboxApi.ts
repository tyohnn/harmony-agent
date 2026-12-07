import { Schema } from "effect";

import { ChannelScope, SpaceScope } from "@os-playground/agents";

/**
 * 받은편지함의 줄과 그 줄이 말하는 고용한 에이전트 이름의 모양. 서버가 창구(`GET /api/inbox` · `GET /api/instances`)의 답을 이 모양으로 읽어 화면에 값으로 넘긴다(`loadInbox`).
 */
const Source = Schema.Union([
    Schema.Struct({ type: Schema.Literal("app_actor"), appId: Schema.String, appName: Schema.String, sessionId: Schema.optionalKey(Schema.String), deploymentId: Schema.optionalKey(Schema.String) }),
    Schema.Struct({ type: Schema.Literal("session_actor"), sessionId: Schema.String, instanceId: Schema.String, channel: Schema.optionalKey(ChannelScope), threadId: Schema.optionalKey(Schema.String) }),
    Schema.Struct({ type: Schema.Literal("memory_compiler"), space: SpaceScope, path: Schema.String }),
    Schema.Struct({ type: Schema.Literal("channel_mention"), channel: ChannelScope, messageId: Schema.String, by: Schema.Struct({ userId: Schema.String, name: Schema.String }) }),
    Schema.Struct({ type: Schema.Literal("workflow_approval"), channel: ChannelScope, runId: Schema.String, index: Schema.Number, workflowName: Schema.String }),
]);

export const Notice = Schema.Struct({ id: Schema.String, title: Schema.String, body: Schema.optionalKey(Schema.String), source: Source, createdAt: Schema.String, readAt: Schema.optionalKey(Schema.String) });

export type Notice = typeof Notice.Type;

export const InboxDeployment = Schema.Struct({ id: Schema.String, name: Schema.String });

/** 고용한 에이전트 번호에서 이름으로 가는 표 */
export const deploymentNames = (rows: ReadonlyArray<typeof InboxDeployment.Type>): Readonly<Record<string, string>> => Object.fromEntries(rows.map((row) => [row.id, row.name]));

/** 이 알림을 읽음으로 적은 모양으로 그린다(`useOptimistic`). 이미 읽은 알림은 처음 읽은 때를 둔다 */
export const markedRead = (notices: ReadonlyArray<Notice>, id: string, at: string): ReadonlyArray<Notice> =>
    notices.map((notice) => (notice.id === id && notice.readAt === undefined ? { ...notice, readAt: at } : notice));
