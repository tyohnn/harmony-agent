import { Schema } from "effect";

import { AllowRule, ChangedFile, Decision, MessageParts, ToolInput, Usage, Widening } from "./events-parts";
import { Answers, Question } from "./questions";

export { AllowRule, Attachment, ChannelInbound, CommentOrigin, Decision, Mention, Relay, speakerOf, SpeakerRef, TriggerOrigin, TurnOptions, unattendedTurn, Widening, WorkflowOrigin } from "./events-parts";
export type { ChangedFile } from "./events-parts";

/**
 * 세션에서 일어난 일 하나. 실물 세션과 녹화 재생이 같은 모양의 이벤트를 내고, 창은 이 이벤트만 보고 화면을 그린다.
 *
 * ⚠ **SDK 의 메시지를 그대로 쓰지 않는다.** SDK 의 메시지는 버전이 오를 때마다 칸이 늘고 이름이 바뀐다. 창과 녹화가
 *    그 모양에 기대면 버전을 올릴 때마다 녹화를 다시 떠야 한다. 커널이 SDK 의 메시지를 이 이벤트로 옮기고, 원래의 메시지는
 *    녹화의 `raw` 칸에 함께 적어 둔다.
 * ⚠ 칸을 고치면 녹화를 읽지 못하게 된다. 칸을 더할 때는 `optionalKey` 로 더해 지난 녹화도 읽히게 한다. 이벤트의 종류를 더하는
 *    것은 괜찮다. 지난 녹화에 그 종류가 없을 뿐이다.
 */
export const SessionEvent = Schema.Union([
    /** SDK 가 세션을 열었다. 모델과 도구 목록은 SDK 가 알려 준 그대로다 */
    Schema.Struct({
        kind: Schema.Literal("session.started"),
        sessionId: Schema.String,
        model: Schema.String,
        cwd: Schema.String,
        tools: Schema.Array(Schema.String),
        permissionMode: Schema.String,
        slashCommands: Schema.optionalKey(Schema.Array(Schema.String)),
        mcpServers: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String, status: Schema.String }))),
    }),
    /** 사람이 말했다. 대기열에서 꺼낸 말이면 `queueId` 가 그 자리를 가리킨다 */
    Schema.Struct({
        kind: Schema.Literal("user.said"),
        text: Schema.String,
        queueId: Schema.optionalKey(Schema.String),
        ...MessageParts,
    }),
    /** 턴이 실행되는 동안 보낸 메시지. 턴이 끝나면 차례대로 `user.said` 가 된다 */
    Schema.Struct({
        kind: Schema.Literal("user.queued"),
        queueId: Schema.String,
        text: Schema.String,
        ...MessageParts,
    }),
    /** 사람이 대기열에서 뺀 말 */
    Schema.Struct({
        kind: Schema.Literal("user.unqueued"),
        queueId: Schema.String,
    }),
    /** 답의 글이 흘러나오는 조각. 같은 `messageId` · `index` 의 `assistant.text` 가 오면 그것이 정본이다 */
    Schema.Struct({
        kind: Schema.Literal("assistant.delta"),
        messageId: Schema.String,
        index: Schema.Number,
        text: Schema.String,
        /** 하위 에이전트의 메시지면 그 에이전트를 호출한 도구 호출(`Task` · `Agent`)의 번호 */
        parentToolUseId: Schema.optionalKey(Schema.String),
    }),
    Schema.Struct({
        kind: Schema.Literal("assistant.text"),
        messageId: Schema.String,
        index: Schema.Number,
        text: Schema.String,
        /** 하위 에이전트의 메시지면 그 에이전트를 호출한 도구 호출(`Task` · `Agent`)의 번호 */
        parentToolUseId: Schema.optionalKey(Schema.String),
    }),
    /** 모델 호출 한 번이 읽은 문맥의 크기(입력 · 캐시에서 읽은 것 · 캐시에 쓴 것의 합) */
    Schema.Struct({
        kind: Schema.Literal("context.measured"),
        tokens: Schema.Number,
    }),
    /**
     * 턴이 끝날 때 SDK 에 물은 문맥의 항목별 크기(`query.getContextUsage()`, 클로드 코드의 `/context`). 세션 레일의 컨텍스트가 그린다.
     * ⚠ 항목은 `kind` 로 가른다(`used` 는 창을 차지하고, `free` 는 남은 자리, `buffer` 는 압축 예비, `deferred` 는 창 밖의 도구 설명).
     */
    Schema.Struct({
        kind: Schema.Literal("context.usage"),
        totalTokens: Schema.Number,
        maxTokens: Schema.Number,
        percentage: Schema.Number,
        categories: Schema.Array(Schema.Struct({
            id: Schema.optionalKey(Schema.String),
            name: Schema.String,
            tokens: Schema.Number,
            color: Schema.String,
            kind: Schema.Literals(["used", "free", "buffer", "deferred"]),
        })),
        mcpTools: Schema.Array(Schema.Struct({ name: Schema.String, serverName: Schema.String, tokens: Schema.Number })),
        memoryFiles: Schema.Array(Schema.Struct({ path: Schema.String, type: Schema.String, tokens: Schema.Number })),
        agents: Schema.Array(Schema.Struct({ agentType: Schema.String, source: Schema.String, tokens: Schema.Number })),
    }),
    /**
     * 살아 있는 백그라운드 작업이 바뀌었다(SDK 의 `background_tasks_changed`). 목록 전체가 오고, 받으면 통째로 바꾼다.
     * 활동이 아닌 작업(`ambient`)은 어댑터가 뺀다.
     */
    /** 인스턴스의 턴이 끝나고 홈에서 바뀐 메모리를 저장소에 적었다. 적은 경로들이다 */
    Schema.Struct({
        kind: Schema.Literal("memory.written"),
        paths: Schema.Array(Schema.String),
    }),
    /**
     * 턴 끝에 자리의 디스크(`/drive/`)에서 바뀐 파일을 드라이브에 올렸다(실행 구조 C-3). 경로는 드라이브 뿌리 아래의 자리다(`project/보고서.md`).
     * 그사이 원본이 바뀐 파일은 사본(`copy`)으로 올렸고, 올리지 않은 파일은 그 이유와 함께 싣는다: 이 세션보다 넓은 공간(`wider`) · 쓸 수 없는 공간
     * (`readonly`) · 드라이브에 둘 수 없는 파일(크기 · 경로 · 형식, `invalid`) · 새 파일을 둘 수 없는 폴더(`outside`)
     */
    Schema.Struct({
        kind: Schema.Literal("drive.synced"),
        uploaded: Schema.Array(Schema.String),
        copied: Schema.Array(Schema.Struct({ file: Schema.String, copy: Schema.String })),
        held: Schema.Array(Schema.Struct({ file: Schema.String, reason: Schema.Literals(["wider", "readonly", "conflict", "invalid", "outside", "unreachable"]) })),
        /** 디스크의 폴더마다 사람에게 보이는 공간의 이름. 알림이 경로의 첫 마디를 이 이름으로 바꾼다 */
        spaces: Schema.optionalKey(Schema.Array(Schema.Struct({ folder: Schema.String, name: Schema.String }))),
    }),
    /**
     * 실행 주체가 추가하지 않아 이 턴에 싣지 않은 앱(2026-11-18). 에이전트 정의가 적은 앱 번호들이다. 턴은 실행 주체가 추가한 앱과 그 사람의 연결로만
     * 실행된다(`@os-playground/agents` 의 `runnerOf`)
     */
    Schema.Struct({
        kind: Schema.Literal("apps.missing"),
        apps: Schema.Array(Schema.String),
    }),
    Schema.Struct({
        kind: Schema.Literal("tasks.background"),
        tasks: Schema.Array(Schema.Struct({
            id: Schema.String,
            type: Schema.String,
            description: Schema.String,
            subagentType: Schema.optionalKey(Schema.String),
            /** 이 작업을 띄운 도구 호출의 번호. SDK 의 `task_started` 가 알려 주므로, 커널이 그것을 이미 받았을 때만 든다 */
            toolUseId: Schema.optionalKey(Schema.String),
            /** 이 작업을 띄운 하위 에이전트(`local_agent`)의 작업 번호(SDK 의 `parent_task_id`). 최상위 대화가 띄웠으면 없다 */
            parentTaskId: Schema.optionalKey(Schema.String),
            /** 이 작업을 띄운 하위 에이전트를 호출한 도구 호출(`Task` · `Agent`)의 번호. 커널이 부모의 `task_started` 에서 찾아 넣는다 */
            parentToolUseId: Schema.optionalKey(Schema.String),
        })),
    }),
    Schema.Struct({
        kind: Schema.Literal("tool.called"),
        toolUseId: Schema.String,
        name: Schema.String,
        input: ToolInput,
        /** 하위 에이전트가 호출한 도구면 그 에이전트를 호출한 도구 호출의 번호 */
        parentToolUseId: Schema.optionalKey(Schema.String),
    }),
    Schema.Struct({
        kind: Schema.Literal("tool.returned"),
        toolUseId: Schema.String,
        output: Schema.String,
        isError: Schema.Boolean,
        parentToolUseId: Schema.optionalKey(Schema.String),
    }),
    /** 도구를 쓰기 전에 사람에게 묻는다. 답(`permission.answered`)이 올 때까지 세션이 멈춘다 */
    Schema.Struct({
        kind: Schema.Literal("permission.asked"),
        requestId: Schema.String,
        toolUseId: Schema.String,
        toolName: Schema.String,
        input: ToolInput,
        /** 「항상 허용」으로 답할 수 있다. 받을 규칙(`rules`)이 있고 DB 에 적을 사람(턴을 시작한 사람)이 있을 때만이다 */
        canAlwaysAllow: Schema.optionalKey(Schema.Boolean),
        /** 「항상 허용」으로 답하면 DB 에 적힐 규칙(2026-11-11). 그 전의 이벤트와 녹화에는 없다 */
        rules: Schema.optionalKey(Schema.Array(AllowRule)),
        /** DM 의 에이전트가 더 넓은 자리에 쓰려 해서 묻는 것이면 그 자리. 이 질문은 DM 을 연 사람만 답한다 */
        widening: Schema.optionalKey(Widening),
    }),
    Schema.Struct({
        kind: Schema.Literal("permission.answered"),
        requestId: Schema.String,
        decision: Decision,
    }),
    /** 에이전트가 사람에게 객관식으로 묻는다(`AskUserQuestion`). 답(`question.answered`)이 올 때까지 세션이 멈춘다 */
    Schema.Struct({
        kind: Schema.Literal("question.asked"),
        requestId: Schema.String,
        toolUseId: Schema.String,
        questions: Schema.Array(Question),
    }),
    /** 사람의 답. 답하지 않은 질문은 빠진다. 모두 건너뛰었으면 `skipped` 다 */
    Schema.Struct({
        kind: Schema.Literal("question.answered"),
        requestId: Schema.String,
        answers: Answers,
        skipped: Schema.optionalKey(Schema.Boolean),
    }),
    /** 훅 하나가 호출됐다. 입력은 SDK 가 넘긴 그대로다 */
    Schema.Struct({
        kind: Schema.Literal("hook"),
        name: Schema.String,
        input: Schema.Unknown,
    }),
    /**
     * 화면이 쓰지 않는 SDK 메시지(상태 · 재시도 · 작업의 시작과 끝 등). 녹화의 `raw` 에 원래 메시지가 남는다.
     * 흘러나오는 조각 중 글이 아닌 것은 너무 많아 이것으로도 적지 않는다.
     */
    Schema.Struct({
        kind: Schema.Literal("sdk.other"),
        type: Schema.String,
        subtype: Schema.optionalKey(Schema.String),
    }),
    /**
     * 턴 끝에 드라이브에 새 버전으로 업로드한 파일. 기준 버전과 견주고 경로는 공간 이름으로 시작한다(2026-11-08). `patch` 는 `git diff` 꼴이고 길면 잘린다.
     * 그 전의 녹화는 작업 폴더를 처음 복사한 본보기와 견준 것이다.
     */
    Schema.Struct({
        kind: Schema.Literal("files.changed"),
        files: Schema.Array(ChangedFile),
        patch: Schema.String,
    }),
    /**
     * 앱의 도구가 화면 프레임을 가진 채 답했다(7단계). 커널이 실물 턴에서 내고 녹화에 남으므로 재생도 같은 화면을 세운다.
     * `result` 는 MCP 의 CallToolResult 모양(`content` · `structuredContent` · `_meta`)이고, 클로드 코드가 넘기지 않은 칸은 비어 있다.
     * `toolMeta` 는 도구 설명의 `_meta`(`ui.resourceUri` · `openai/outputTemplate` 등)이고, `flavor` 는 프레임을 어느 키에서 찾았는지다.
     */
    Schema.Struct({
        kind: Schema.Literal("app.widget"),
        appId: Schema.String,
        toolUseId: Schema.String,
        tool: Schema.String,
        resourceUri: Schema.String,
        flavor: Schema.Literals(["mcp-app", "openai"]),
        input: ToolInput,
        result: Schema.Unknown,
        toolMeta: Schema.optionalKey(Schema.Unknown),
    }),
    /** 화면이 제 상태를 저장했다(`window.openai.setWidgetState`). 화면을 다시 띄우면 이 값으로 연다 */
    Schema.Struct({
        kind: Schema.Literal("app.state"),
        toolUseId: Schema.String,
        state: Schema.Unknown,
    }),
    /** 화면이 다음 턴의 문맥을 붙였다(`ui/update-model-context`). 사람이 다음 메시지를 보내면 실물 턴이 그 앞에 붙여 모델에 넘긴다 */
    Schema.Struct({
        kind: Schema.Literal("app.context"),
        appId: Schema.String,
        toolUseId: Schema.String,
        text: Schema.String,
    }),
    /**
     * 채널 스레드의 세션이면 커널이 그 턴의 모델 입력 앞에 브리핑을 붙였다(10c). 첫 턴(`first`)은 채널(목적 포함) · 요약 · 스레드의
     * 지금까지이고, 다음 턴(`delta`)은 지난 턴 뒤 그 스레드의 다른 세션에 새로 온 말이다. 코디네이터의 채널 세션(10c-4)은 턴마다
     * `day` 였고(지난 녹화), 채널마다 하나가 된 뒤(10c-5)는 `channel` 이며 받은 말 · 끝난 스레드를 싣는다. DM 세션은 끝난 DM 스레드를 `dm` 으로 싣는다(2026-11-08). `tokens` 는 어림이고 `cut` 은 상한
     * 때문에 뺀 것이다. 사용자 메시지(`user.said`)는 그대로라 재생도 같은 말로 차례를 맞춘다.
     */
    Schema.Struct({
        kind: Schema.Literal("channel.briefed"),
        mode: Schema.Literals(["first", "delta", "day", "channel", "dm"]),
        text: Schema.String,
        tokens: Schema.Number,
        cut: Schema.Array(Schema.String),
    }),
    /**
     * 커널이 그 턴의 메모리를 실었다(2026-11-17, `docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md`).
     *
     * - `fixed`: 세션의 첫 턴(압축 뒤 첫 턴도)에 메모리를 읽어 고정했다. `text` 는 시스템 프롬프트에 붙인 메모리의 글이고, 다음 턴들은 이 글을
     *   그대로 다시 쓴다(시스템 프롬프트가 바뀌면 프롬프트 캐시를 처음부터 놓친다). `files` 는 그때 읽은 메모리 파일의 버전이다.
     * - `changed`: 그 뒤 바뀐 메모리 파일을 그 턴 입력 앞의 「바뀐 메모리」로 실었다. `text` 는 실은 글이고 `files` 는 실은 파일의 새 버전이다
     *   (삭제한 파일은 버전 0). 한 번 실은 바뀜은 다시 싣지 않는다.
     *
     * ⚠ 이미 있는 이벤트에 칸을 더하지 않고 종류를 더했다. 브리핑(`channel.briefed`)은 채널의 세션에만 서고, 세션 머리는 세션을 만들 때 한 번 적어
     *    턴마다 바뀌는 것을 담지 못한다. 고정과 바뀜이 모든 세션에 같은 길로 서야 다음 턴이 이벤트만 접어 고정한 글과 실은 버전을 되찾는다.
     *    지난 녹화에는 이 종류가 없을 뿐이라 그대로 읽힌다. 사용자 메시지(`user.said`)는 그대로라 재생도 같은 말로 차례를 맞춘다.
     */
    Schema.Struct({
        kind: Schema.Literal("memory.loaded"),
        mode: Schema.Literals(["fixed", "changed"]),
        text: Schema.String,
        files: Schema.Array(Schema.Struct({ path: Schema.String, version: Schema.Number })),
    }),
    /**
     * 채널 스레드가 끝났다는 알림이 코디네이터의 채널 세션에 닿았다(10c-5). 스레드의 에이전트가 `thread.done` 을 호출하거나 사람이 「완료」를 누르면
     * 선다. 이 이벤트는 턴을 실행하지 않는다. 채널 세션이 쉬고 있으면 커널이 곧바로 실행하는 턴을 열고, 실행되고 있으면 그 턴이 끝난 뒤 쌓인 알림을
     * 한 차례로 넘긴다. 알림은 그 턴의 브리핑에 실린다.
     *
     * - `at`: 스레드가 끝난 때(ISO). `line`: 그 스레드로 가는 링크를 단 한 줄(일지의 줄과 같은 모양). `agent`: 그 스레드에서 답한 에이전트.
     * - `result`: 끝내며 남긴 결과 한두 줄. `by`: 사람이 「완료」를 눌러 끝냈으면 그 사람의 이름.
     * - `reply`: 그 스레드의 마지막 답(길면 자른 것). `error`: 끝낸 턴이 실패로 끝났으면 그 이유.
     *
     * ⚠ 녹화 파일에는 적지 않는다. 재생하는 커널이 지금의 DB 로 다시 낸다.
     */
    Schema.Struct({
        kind: Schema.Literal("channel.noted"),
        id: Schema.String,
        at: Schema.String,
        /** 옛 뿌리 메시지. 2026-12-09 부터는 끝난 세션(`sessionId`)을 싣는다 */
        threadId: Schema.optionalKey(Schema.String),
        sessionId: Schema.optionalKey(Schema.String),
        title: Schema.String,
        agent: Schema.String,
        line: Schema.String,
        result: Schema.optionalKey(Schema.String),
        by: Schema.optionalKey(Schema.String),
        reply: Schema.optionalKey(Schema.String),
        error: Schema.optionalKey(Schema.String),
    }),
    /**
     * 담당한 세션의 턴이 멈춰 커널(작업 감시자)이 그 작업을 바꿨다(2026-11-23, 프로젝트 보드 3단계). 오류로 실패했으면 할 일로 돌렸고(`released`),
     * 사람이 멈췄으면 담당자를 둔 채 사람의 확인을 기다리는 막힘으로 두었다(`blocked`). `reason` 은 커널이 정한 문장이다(날것의 오류를 싣지 않는다).
     * 그 작업 스레드의 담당자 세션에 서서 스레드에 그 이유가 남는다. 턴을 실행하지 않고 녹화 파일에는 적지 않는다.
     */
    Schema.Struct({
        kind: Schema.Literal("task.stopped"),
        taskId: Schema.String,
        title: Schema.String,
        outcome: Schema.Literals(["released", "blocked"]),
        reason: Schema.String,
    }),
    /**
     * 사람이 DM 스레드의 「완료하기」를 눌렀다(2026-11-08). `by` 는 누른 사람의 이름이다. 턴을 실행하지 않는다.
     * DM 은 걷었고(2026-11-17) 새로 내지 않지만, 지난 녹화를 읽으려고 모양을 남긴다
     */
    Schema.Struct({
        kind: Schema.Literal("thread.completed"),
        at: Schema.String,
        by: Schema.String,
    }),
    /**
     * 앱의 도구를 호출하기 시작했다(7b). 실물 턴이 모델이 그 도구 호출을 쓰기 시작할 때(흐르는 블록의 시작) 내고, 흐름이 없으면
     * `tool.called` 뒤에 낸다. 도구에 화면 프레임이 있으면 `resourceUri` · `flavor` 가 들어 창이 답을 기다리지 않고 화면을 띄운다.
     * `toolMeta` 는 도구 설명의 `_meta` 다(`openai/toolInvocation/invoking` · `invoked` 등).
     */
    Schema.Struct({
        kind: Schema.Literal("app.call"),
        appId: Schema.String,
        toolUseId: Schema.String,
        tool: Schema.String,
        toolMeta: Schema.optionalKey(Schema.Unknown),
        resourceUri: Schema.optionalKey(Schema.String),
        flavor: Schema.optionalKey(Schema.Literals(["mcp-app", "openai"])),
    }),
    /** 모델이 아직 쓰는 중인 앱 도구의 넣은 값. 닫히지 않은 JSON 을 닫아 읽은 것이라 칸이 빠지거나 바뀔 수 있다 */
    Schema.Struct({
        kind: Schema.Literal("app.input"),
        toolUseId: Schema.String,
        arguments: ToolInput,
    }),
    /** 화면이 파일을 업로드했다(`window.openai.uploadFile`). 바이트는 작업 폴더의 `.attachments/` 에 있고 번호는 서버가 지었다 */
    Schema.Struct({
        kind: Schema.Literal("app.file"),
        appId: Schema.String,
        toolUseId: Schema.String,
        fileId: Schema.String,
        name: Schema.String,
        mediaType: Schema.String,
        size: Schema.Number,
        path: Schema.String,
    }),
    /** 사람이 턴을 멈췄다 */
    Schema.Struct({
        kind: Schema.Literal("turn.interrupted"),
    }),
    /**
     * 턴이 함수 한도 안쪽에서 끊겼다(2026-11-07). 다음 조각이 같은 대화를 이어 간다. `deadline` 은 마감에 닿아 도구의 경계에서 멈췄고, `approval` 은
     * 사람의 답을 기다리느라 멈췄다. 비용은 이 조각의 SDK 결과에서 옮긴다
     */
    Schema.Struct({
        kind: Schema.Literal("turn.sliced"),
        reason: Schema.Literals(["deadline", "approval"]),
        /** 마감 뒤에 열려다 거절해 다음 조각에서 다시 보낼 호출 */
        retry: Schema.Array(Schema.String),
        /** 실행되던 중에 끊겨 끝났는지 모르는 호출 */
        cut: Schema.Array(Schema.String),
        costUsd: Schema.Number,
    }),
    Schema.Struct({
        kind: Schema.Literal("session.finished"),
        subtype: Schema.String,
        isError: Schema.Boolean,
        costUsd: Schema.Number,
        durationMs: Schema.Number,
        turns: Schema.Number,
        usage: Usage,
        result: Schema.optionalKey(Schema.String),
    }),
    /** 턴이 결과 없이 끝났다. SDK 를 띄우지 못했거나 녹화가 없을 때 온다 */
    Schema.Struct({
        kind: Schema.Literal("session.failed"),
        message: Schema.String,
    }),
]);

export type SessionEvent = typeof SessionEvent.Type;

/** 세션이 시작된 뒤 몇 ms 에 일어났는지를 붙인 이벤트. 창으로 가는 흐름과 녹화가 이 모양이다 */
export const TimedEvent = Schema.Struct({
    at: Schema.Number,
    event: SessionEvent,
});

export type TimedEvent = typeof TimedEvent.Type;
