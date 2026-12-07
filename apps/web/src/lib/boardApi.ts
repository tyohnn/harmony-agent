import { Schema } from "effect";

import { Actor, Task, TaskStatus } from "@os-playground/agents";

/**
 * 보드 창구(`GET` · `POST` · `PATCH /api/projects/[id]/tasks`)의 답을 읽는 모양(2026-11-23, 보드 4단계). 서버 컴포넌트의 첫 읽기(`loadChannel`)와
 * Server Action(`boardActions.ts`)이 함께 쓴다.
 *
 * ⚠ 작업 한 줄의 모양은 도메인의 `Task` 그대로이고, 보드가 붙이는 앞선 작업의 기다림(`waitingOn`)만 더한다.
 */
export const BoardTask = Schema.Struct({ ...Task.fields, waitingOn: Schema.optionalKey(Schema.Array(Schema.String)) });

export const RootTaskCard = Schema.Struct({
    taskId: Schema.String,
    title: Schema.String,
    status: TaskStatus,
    at: Schema.String,
    assignee: Schema.optionalKey(Actor),
    threadId: Schema.optionalKey(Schema.String),
});

export const ProjectBoard = Schema.Struct({
    tasks: Schema.Array(BoardTask),
    cards: Schema.Array(RootTaskCard),
    editable: Schema.Boolean,
    /** 작업에 선 쪽(담당자 · 담당 후보 · 만든 이)의 이름. 번호가 키다 */
    names: Schema.Record(Schema.String, Schema.String),
});

export type ProjectBoard = typeof ProjectBoard.Type;

/** 만들기 · 동작의 답. 바뀐 작업과, 작업 스레드가 섰으면 그 뿌리 메시지 */
export const TaskChanged = Schema.Struct({ task: Task, thread: Schema.optionalKey(Schema.Struct({ messageId: Schema.String })) });

/** 보드가 비었을 때(읽지 못했을 때도) 화면이 그리는 값 */
export const EMPTY_BOARD: ProjectBoard = { tasks: [], cards: [], editable: false, names: {} };
