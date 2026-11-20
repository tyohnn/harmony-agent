import type { AllowRule, Attachment, ChangedFile, Decision, Relay, SessionEvent, SpeakerRef, TurnOptions, Widening } from "./events";
import type { Todo } from "./tasks";
import type { Answers, Question } from "./questions";

/**
 * 세션의 화면 상태의 모양. 이벤트를 접는 함수(`view.ts` 의 `reduce` · `fold`)가 이 모양을 만들고, 창은 이 모양만 그린다.
 *
 * ⚠ 칸을 더하면 `view.ts` 의 접는 규칙과 함께 고친다. 모양과 규칙을 나눈 것은 파일의 길이 때문이다(500줄).
 */

export type CallStatus = "running" | "awaiting_approval" | "succeeded" | "rejected" | "failed";

/** 도구 호출에 붙은 앱의 화면. 이벤트 `app.widget` 의 칸에, 화면이 저장한 상태를 더한 것이다 */
export interface CallWidget
{
    readonly appId: string;
    readonly tool: string;
    readonly resourceUri: string;
    readonly flavor: "mcp-app" | "openai";
    readonly input: Readonly<Record<string, unknown>>;
    readonly result: unknown;
    readonly toolMeta?: unknown;
    readonly state?: unknown;
    /** 답을 기다리는 화면. 도구를 호출하기 시작할 때(`app.call`) 서고, `app.widget` 이 오면 삭제한다 */
    readonly pending?: true;
    /** 기다리던 도구가 끝나지 못한 이유. 화면에 `ui/notifications/tool-cancelled` 로 알린다 */
    readonly cancelled?: string;
}

/** 앱의 도구 호출. 어느 앱의 어느 도구인지와 그 도구 설명의 `_meta` */
export interface CallApp
{
    readonly appId: string;
    readonly tool: string;
    readonly toolMeta?: unknown;
}

export interface Call
{
    readonly id: string;
    readonly name: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly status: CallStatus;
    readonly output?: string;
    readonly widget?: CallWidget;
    readonly app?: CallApp;
    /** 모델이 아직 넣은 값을 쓰는 중이다(`app.input`). `tool.called` 가 오면 삭제한다 */
    readonly inputPartial?: true;
}

/**
 * 화면이 붙인 다음 턴의 문맥. 화면과 출처마다 마지막 것 하나다.
 * `source` 가 없으면 `ui/update-model-context` 의 문맥이고, `state` 면 화면 상태의 `modelContent`(ChatGPT)다.
 */
export interface AppContext
{
    readonly appId: string;
    readonly toolUseId: string;
    readonly text: string;
    readonly source?: "state";
    /** 화면 상태의 `imageIds`. 화면이 올리거나 선택한 파일의 번호이고, 다음 턴에 모델이 그림으로 본다 */
    readonly images?: ReadonlyArray<string>;
}

/** 에이전트가 전한 메시지의 보낸 이. 사용자 메시지에는 없다 */
export interface RelayedBy
{
    readonly name: string;
    readonly via: Relay["via"];
}

export type Turn =
    | {
        readonly kind: "said";
        readonly id: string;
        readonly text: string;
        readonly attachments: ReadonlyArray<Attachment>;
        readonly excerpts: ReadonlyArray<string>;
        readonly relay?: RelayedBy;
        /** 그 말을 한 사람(12b). 창에서 보낸 이이거나, 채널에 남겨 코디네이터의 채널 세션에 온 말이면 남긴 사람, 코디네이터가 사람이 시작한 턴에서 맡긴 스레드의 첫 말이면 맡긴 사람이다(`speakerOf`). 승인 카드가 읽고 말의 주인으로 그리지 않는다 */
        readonly by?: SpeakerRef;
        /** 사람이 채널에서 남겨 코디네이터의 채널 세션에 온 말이면 남긴 사람의 이름(10c-5) */
        readonly person?: string;
    }
    | { readonly kind: "replied"; readonly id: string; readonly text: string; readonly streaming: boolean }
    | { readonly kind: "calls"; readonly id: string; readonly calls: ReadonlyArray<Call> }
    | {
        readonly kind: "approval";
        readonly id: string;
        readonly requestId: string;
        readonly toolUseId: string;
        readonly toolName: string;
        readonly input: Readonly<Record<string, unknown>>;
        readonly canAlwaysAllow: boolean;
        /** 「항상 허용」으로 답하면 DB 에 적힐 규칙(2026-11-11). 그 전의 질문에는 없다 */
        readonly rules?: ReadonlyArray<AllowRule>;
        readonly decision?: Decision;
        /** 그 턴을 시작한 사람(12b). 이 사람만 답한다. 사람 없이 시작한 턴이면 없다 */
        readonly startedBy?: SpeakerRef;
        /** DM 의 에이전트가 더 넓은 자리에 쓰려 해서 묻는 것이면 그 자리(2026-11-06) */
        readonly widening?: Widening;
    }
    | {
        /** 에이전트의 객관식 질문(`AskUserQuestion`). 답하면 `answers` 가 서고, 건너뛰면 `skipped` 다 */
        readonly kind: "question";
        readonly id: string;
        readonly requestId: string;
        readonly toolUseId: string;
        readonly questions: ReadonlyArray<Question>;
        readonly answers?: Answers;
        readonly skipped?: boolean;
        /** 그 턴을 시작한 사람. 이 사람만 답한다. 사람 없이 시작한 턴이면 없다 */
        readonly startedBy?: SpeakerRef;
    }
    | { readonly kind: "changes"; readonly id: string; readonly files: ReadonlyArray<ChangedFile>; readonly patch: string }
    | { readonly kind: "notice"; readonly id: string; readonly text: string };

export type SessionStatus = "starting" | "running" | "waiting" | "finished" | "failed";

export interface SessionResult
{
    readonly isError: boolean;
    readonly costUsd: number;
    readonly durationMs: number;
    readonly turns: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
}

/** 대기열의 말. 실행되는 턴이 끝나면 차례대로 보낸다 */
export interface QueuedMessage
{
    readonly queueId: string;
    readonly text: string;
    readonly excerpts: ReadonlyArray<string>;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly relay?: RelayedBy;
    readonly person?: string;
}


export type BackgroundTask = Extract<SessionEvent, { kind: "tasks.background" }>["tasks"][number];

export type ContextUsage = Omit<Extract<SessionEvent, { kind: "context.usage" }>, "kind">;

export interface SessionView
{
    readonly status: SessionStatus;
    readonly sessionId?: string;
    readonly model?: string;
    readonly turns: ReadonlyArray<Turn>;
    readonly queue: ReadonlyArray<QueuedMessage>;
    readonly hooks: ReadonlyArray<string>;
    readonly todos: ReadonlyArray<Todo>;
    /** 살아 있는 백그라운드 작업. SDK 가 목록 전체를 보내 오면 통째로 바꾼다 */
    readonly background: ReadonlyArray<BackgroundTask>;
    readonly slashCommands: ReadonlyArray<string>;
    readonly mcpServers: ReadonlyArray<{ readonly name: string; readonly status: string }>;
    /** 사람이 마지막으로 보낸 메시지에 선택한 것. 입력칸이 다음 메시지의 기본값으로 쓴다 */
    readonly lastOptions?: TurnOptions;
    /** 마지막 모델 호출이 읽은 문맥의 크기 */
    readonly contextTokens?: number;
    /** 마지막으로 잰 문맥의 항목별 크기. 턴이 끝날 때마다 새로 온다 */
    readonly contextUsage?: ContextUsage;
    /** 앱의 화면이 붙여 두고 아직 보내지 않은 문맥. 사람이 다음 메시지를 보내면 비운다 */
    readonly appContext: ReadonlyArray<AppContext>;
    readonly result?: SessionResult;
    readonly error?: string;
}

export const initialView: SessionView = { status: "starting", turns: [], queue: [], hooks: [], todos: [], background: [], slashCommands: [], mcpServers: [], appContext: [] };
