import { Schema } from "effect";

import { Answers, Question } from "./questions";

/**
 * 세션에서 일어난 일 하나. 실물 세션과 녹취 재생이 같은 모양의 사건을 내고, 창은 이 사건만 보고 화면을 그린다.
 *
 * ⚠ **SDK 의 메시지를 그대로 쓰지 않는다.** SDK 의 메시지는 판이 오를 때마다 칸이 늘고 이름이 바뀐다. 창과 녹취가
 *    그 모양에 기대면 판을 올릴 때마다 녹취를 다시 떠야 한다. 커널이 SDK 의 메시지를 이 사건으로 옮기고, 원래의 메시지는
 *    녹취의 `raw` 칸에 함께 적어 둔다.
 * ⚠ 칸을 고치면 녹취를 읽지 못하게 된다. 칸을 더할 때는 `optionalKey` 로 더해 지난 녹취도 읽히게 한다. 사건의 종류를 더하는
 *    것은 괜찮다. 지난 녹취에 그 종류가 없을 뿐이다.
 */
const Usage = Schema.Struct({
    input: Schema.Number,
    output: Schema.Number,
    cacheRead: Schema.Number,
    cacheWrite: Schema.Number,
});

const ToolInput = Schema.Record(Schema.String, Schema.Unknown);

/** 승인의 답. `always` 는 이 세션에서 같은 일을 다시 묻지 않게 한다(SDK 의 `updatedPermissions`) */
export const Decision = Schema.Literals(["allow", "always", "deny"]);

export type Decision = typeof Decision.Type;

/** 사람이 말을 보낼 때 입력칸에서 고른 것. 실물 세션은 이 값으로 그 차례의 SDK 를 연다 */
export const TurnOptions = Schema.Struct({
    model: Schema.optionalKey(Schema.String),
    effort: Schema.optionalKey(Schema.String),
    mode: Schema.optionalKey(Schema.String),
    ultracode: Schema.optionalKey(Schema.Boolean),
});

export type TurnOptions = typeof TurnOptions.Type;

/** 말에 붙인 파일. 바이트는 작업 폴더에 두고 사건에는 이름과 자리만 적는다 */
export const Attachment = Schema.Struct({
    kind: Schema.Literals(["image", "file"]),
    name: Schema.String,
    mediaType: Schema.String,
    size: Schema.Number,
    path: Schema.String,
});

export type Attachment = typeof Attachment.Type;

/**
 * 에이전트가 다른 세션에 전한 말의 꼬리표(10c-4). 사람이 아니라 에이전트가 시스템 도구로 보낸 말이면 `user.said` 에 붙는다.
 *
 * - `via`: 어느 도구로 왔나. 코디네이터가 새 스레드를 열며(`thread.open`) · 이미 있는 스레드에(`thread.send`), 스레드의 에이전트가
 *   코디네이터에게(`coordinator.send`) 보냈다.
 * - `origin` · `hops`: 사슬. 처음 차례(사람의 말 · 시계 · 웹훅이 연 차례)의 번호와, 그 뒤 에이전트끼리 몇 번째로 전한 말인지다.
 *   커널이 이 둘로 사람이 끼지 않은 전하기를 센다.
 */
export const Relay = Schema.Struct({
    via: Schema.Literals(["thread.open", "thread.send", "coordinator.send"]),
    from: Schema.Struct({ instanceId: Schema.String, name: Schema.String }),
    /** 보낸 세션 */
    sessionId: Schema.String,
    /** 스레드에서 보냈으면 그 스레드의 뿌리 메시지 */
    threadId: Schema.optionalKey(Schema.String),
    origin: Schema.String,
    hops: Schema.Number,
});

export type Relay = typeof Relay.Type;

/**
 * 말을 보낸 사람(12b). 창의 사람이 보낸 말에만 붙는다. 공유 스레드의 승인은 그 차례를 시작한 사람만 하므로, 커널은 차례의 첫 말에서 이
 * 사람을 읽어 승인의 답을 판정하고 화면은 남이 시작한 차례의 승인 카드를 기다리는 중으로 그린다.
 *
 * ⚠ 에이전트가 전한 말 · 일정 · 웹훅이 연 차례에는 없다. 녹취에도 없어서 재생은 지금 보낸 사람을 싣는다.
 */
export const SpeakerRef = Schema.Struct({ userId: Schema.String, name: Schema.String });

export type SpeakerRef = typeof SpeakerRef.Type;

/**
 * DM 의 에이전트가 대화를 보는 사람보다 넓은 자리에 쓰려 해서 DM 을 연 사람에게 묻는 자리(12b 의 쓰기 쪽, 사람의 결정 2026-11-06).
 * 승인 물음(`permission.asked`)에 실려 승인 카드가 어디에 무엇을 쓰려는지 보인다.
 *
 * - `place`: 드라이브 공간 · 채널 · 조직 공개 기억 · 비공개 채널의 기억
 * - `name`: 그 자리의 이름. 팀 · 프로젝트 이름이고 공용 공간은 「공용」이다. 조직 공개 기억에는 쓰지 않는다
 * - `file` · `message`: 쓰려는 파일의 경로, 남기려는 말의 앞부분
 */
export const Widening = Schema.Struct({
    place: Schema.Literals(["space", "channel", "org-memory", "channel-memory"]),
    name: Schema.String,
    file: Schema.optionalKey(Schema.String),
    message: Schema.optionalKey(Schema.String),
});

export type Widening = typeof Widening.Type;

/**
 * 코디네이터의 채널 세션(10c-5)에 온 말이 어디서 왔는지. 사람이 채널에 남긴 말(멘션 없이 본문에 남긴 말 · 스레드에서 코디네이터를 부른
 * 말)이면 그 스레드와 남긴 사람을 싣는다. 코디네이터의 답은 이 스레드에 코디네이터의 메시지로 선다.
 *
 * - `threadId`: 그 말이 선 스레드의 뿌리 메시지. 본문에 남긴 말이면 그 메시지가 뿌리다.
 * - `person`: 남긴 사람. 채널 세션은 시스템이 연 세션이라 연 사람이 없어서 말마다 적는다.
 */
export const ChannelInbound = Schema.Struct({
    threadId: Schema.optionalKey(Schema.String),
    person: Schema.optionalKey(SpeakerRef),
});

export type ChannelInbound = typeof ChannelInbound.Type;

/**
 * 그 말을 한 사람. 창에서 보낸 이(`by`)가 먼저이고, 사람이 채널에 남겨 코디네이터의 채널 세션에 온 말이면 남긴 사람(`inbound.person`)이다.
 * 그 말로 시작한 차례의 승인은 이 사람만 한다(12b). 에이전트가 전한 말 · 스레드 끝 알림으로 깨운 말에는 없다.
 */
export const speakerOf = (message: { readonly by?: SpeakerRef; readonly inbound?: ChannelInbound }): SpeakerRef | undefined => message.by ?? message.inbound?.person;

/** 사람의 말에 함께 실리는 것. 보낸 말(`user.said`)과 대기열의 말(`user.queued`)이 같은 칸을 갖는다 */
const MessageParts = {
    options: Schema.optionalKey(TurnOptions),
    attachments: Schema.optionalKey(Schema.Array(Attachment)),
    /** 앞선 답에서 골라 답글로 단 글(발췌) */
    excerpts: Schema.optionalKey(Schema.Array(Schema.String)),
    /** 에이전트가 전한 말이면 그 꼬리표. 사람의 말에는 없다 */
    relay: Schema.optionalKey(Relay),
    /** 창의 사람이 보낸 말이면 그 사람 */
    by: Schema.optionalKey(SpeakerRef),
    /** 코디네이터의 채널 세션에 사람이 채널에서 남긴 말이면 그 스레드와 사람(10c-5) */
    inbound: Schema.optionalKey(ChannelInbound),
} as const;

const ChangedFile = Schema.Struct({
    path: Schema.String,
    added: Schema.Number,
    removed: Schema.Number,
});

export type ChangedFile = typeof ChangedFile.Type;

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
    /** 차례가 도는 동안 보낸 말. 차례가 끝나면 차례대로 `user.said` 가 된다 */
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
        /** 하위 에이전트의 메시지면 그 에이전트를 부른 도구 호출(`Task` · `Agent`)의 번호 */
        parentToolUseId: Schema.optionalKey(Schema.String),
    }),
    Schema.Struct({
        kind: Schema.Literal("assistant.text"),
        messageId: Schema.String,
        index: Schema.Number,
        text: Schema.String,
        /** 하위 에이전트의 메시지면 그 에이전트를 부른 도구 호출(`Task` · `Agent`)의 번호 */
        parentToolUseId: Schema.optionalKey(Schema.String),
    }),
    /** 모델 호출 한 번이 읽은 문맥의 크기(입력 · 캐시에서 읽은 것 · 캐시에 쓴 것의 합) */
    Schema.Struct({
        kind: Schema.Literal("context.measured"),
        tokens: Schema.Number,
    }),
    /**
     * 차례가 끝날 때 SDK 에 물은 문맥의 항목별 크기(`query.getContextUsage()`, 클로드 코드의 `/context`). 세션 레일의 컨텍스트가 그린다.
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
    /** 인스턴스의 차례가 끝나고 홈에서 바뀐 메모리를 저장소에 적었다. 적은 경로들이다 */
    Schema.Struct({
        kind: Schema.Literal("memory.written"),
        paths: Schema.Array(Schema.String),
    }),
    /**
     * 차례 끝에 자리의 디스크(`/drive/`)에서 바뀐 파일을 드라이브에 올렸다(실행 구조 C-3). 경로는 드라이브 뿌리 아래의 자리다(`project/보고서.md`).
     * 그사이 원본이 바뀐 파일은 사본(`copy`)으로 올렸고, 올리지 않은 파일은 그 까닭과 함께 싣는다: 이 대화보다 넓은 공간(`wider`) · 쓸 수 없는 공간
     * (`readonly`) · 드라이브에 둘 수 없는 파일(크기 · 경로 · 형식, `invalid`) · 새 파일을 둘 수 없는 폴더(`outside`)
     */
    Schema.Struct({
        kind: Schema.Literal("drive.synced"),
        uploaded: Schema.Array(Schema.String),
        copied: Schema.Array(Schema.Struct({ file: Schema.String, copy: Schema.String })),
        held: Schema.Array(Schema.Struct({ file: Schema.String, reason: Schema.Literals(["wider", "readonly", "conflict", "invalid", "outside"]) })),
        /** 디스크의 폴더마다 사람에게 보이는 공간의 이름. 알림이 경로의 첫 마디를 이 이름으로 바꾼다 */
        spaces: Schema.optionalKey(Schema.Array(Schema.Struct({ folder: Schema.String, name: Schema.String }))),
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
            /** 이 작업을 띄운 하위 에이전트를 부른 도구 호출(`Task` · `Agent`)의 번호. 커널이 부모의 `task_started` 에서 찾아 넣는다 */
            parentToolUseId: Schema.optionalKey(Schema.String),
        })),
    }),
    Schema.Struct({
        kind: Schema.Literal("tool.called"),
        toolUseId: Schema.String,
        name: Schema.String,
        input: ToolInput,
        /** 하위 에이전트가 부른 도구면 그 에이전트를 부른 도구 호출의 번호 */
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
        /** SDK 가 「다시 묻지 않기」에 쓸 규칙(`suggestions`)을 함께 주었다 */
        canAlwaysAllow: Schema.optionalKey(Schema.Boolean),
        /** DM 의 에이전트가 더 넓은 자리에 쓰려 해서 묻는 것이면 그 자리. 이 물음은 DM 을 연 사람만 답한다 */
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
    /** 사람의 답. 답하지 않은 물음은 빠진다. 모두 건너뛰었으면 `skipped` 다 */
    Schema.Struct({
        kind: Schema.Literal("question.answered"),
        requestId: Schema.String,
        answers: Answers,
        skipped: Schema.optionalKey(Schema.Boolean),
    }),
    /** 훅 하나가 불렸다. 입력은 SDK 가 넘긴 그대로다 */
    Schema.Struct({
        kind: Schema.Literal("hook"),
        name: Schema.String,
        input: Schema.Unknown,
    }),
    /**
     * 화면이 쓰지 않는 SDK 메시지(상태 · 재시도 · 작업의 시작과 끝 등). 녹취의 `raw` 에 원래 메시지가 남는다.
     * 흘러나오는 조각 중 글이 아닌 것은 너무 많아 이것으로도 적지 않는다.
     */
    Schema.Struct({
        kind: Schema.Literal("sdk.other"),
        type: Schema.String,
        subtype: Schema.optionalKey(Schema.String),
    }),
    /** 차례가 끝난 뒤 작업 폴더에서 바뀐 파일. 처음 복사한 본보기와 견준다. `patch` 는 길면 잘린다 */
    Schema.Struct({
        kind: Schema.Literal("files.changed"),
        files: Schema.Array(ChangedFile),
        patch: Schema.String,
    }),
    /**
     * 앱의 도구가 화면 틀을 가진 채 답했다(7단계). 커널이 실물 차례에서 내고 녹취에 남으므로 재생도 같은 화면을 세운다.
     * `result` 는 MCP 의 CallToolResult 모양(`content` · `structuredContent` · `_meta`)이고, 클로드 코드가 넘기지 않은 칸은 비어 있다.
     * `toolMeta` 는 도구 설명의 `_meta`(`ui.resourceUri` · `openai/outputTemplate` 등)이고, `flavor` 는 틀을 어느 열쇠에서 찾았는지다.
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
    /** 화면이 다음 차례의 문맥을 붙였다(`ui/update-model-context`). 사람이 다음 말을 보내면 실물 차례가 그 앞에 붙여 모델에 넘긴다 */
    Schema.Struct({
        kind: Schema.Literal("app.context"),
        appId: Schema.String,
        toolUseId: Schema.String,
        text: Schema.String,
    }),
    /**
     * 채널 스레드의 세션이면 커널이 그 차례의 모델 입력 앞에 브리핑을 붙였다(10c). 첫 차례(`first`)는 채널(목적 포함) · 요약 · 스레드의
     * 지금까지이고, 다음 차례(`delta`)는 지난 차례 뒤 그 스레드의 다른 세션에 새로 온 말이다. 코디네이터의 채널 세션(10c-4)은 차례마다
     * `day` 였고(지난 녹취), 채널마다 하나가 된 뒤(10c-5)는 `channel` 이며 받은 말 · 끝난 스레드를 싣는다. `tokens` 는 어림이고 `cut` 은 상한
     * 때문에 뺀 것이다. 사람의 말(`user.said`)은 그대로라 재생도 같은 말로 차례를 맞춘다.
     */
    Schema.Struct({
        kind: Schema.Literal("channel.briefed"),
        mode: Schema.Literals(["first", "delta", "day", "channel"]),
        text: Schema.String,
        tokens: Schema.Number,
        cut: Schema.Array(Schema.String),
    }),
    /**
     * 채널 스레드가 끝났다는 알림이 코디네이터의 채널 세션에 닿았다(10c-5). 스레드의 에이전트가 `thread.done` 을 부르거나 사람이 「완료」를 누르면
     * 선다. 이 사건은 차례를 돌리지 않는다. 채널 세션이 쉬고 있으면 커널이 곧바로 깨우는 차례를 열고, 돌고 있으면 그 차례가 끝난 뒤 쌓인 알림을
     * 한 차례로 넘긴다. 알림은 그 차례의 브리핑에 실린다.
     *
     * - `at`: 스레드가 끝난 때(ISO). `line`: 그 스레드로 가는 링크를 단 한 줄(일지의 줄과 같은 모양). `agent`: 그 스레드에서 답한 에이전트.
     * - `result`: 끝내며 남긴 결과 한두 줄. `by`: 사람이 「완료」를 눌러 끝냈으면 그 사람의 이름.
     * - `reply`: 그 스레드의 마지막 답(길면 자른 것). `error`: 끝낸 차례가 실패로 끝났으면 그 까닭.
     *
     * ⚠ 녹취 파일에는 적지 않는다. 재생하는 커널이 지금의 장부로 다시 낸다.
     */
    Schema.Struct({
        kind: Schema.Literal("channel.noted"),
        id: Schema.String,
        at: Schema.String,
        threadId: Schema.String,
        title: Schema.String,
        agent: Schema.String,
        line: Schema.String,
        result: Schema.optionalKey(Schema.String),
        by: Schema.optionalKey(Schema.String),
        reply: Schema.optionalKey(Schema.String),
        error: Schema.optionalKey(Schema.String),
    }),
    /**
     * 앱의 도구를 부르기 시작했다(7b). 실물 차례가 모델이 그 도구 호출을 쓰기 시작할 때(흐르는 블록의 시작) 내고, 흐름이 없으면
     * `tool.called` 뒤에 낸다. 도구에 화면 틀이 있으면 `resourceUri` · `flavor` 가 들어 창이 답을 기다리지 않고 화면을 띄운다.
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
    /** 화면이 파일을 올렸다(`window.openai.uploadFile`). 바이트는 작업 폴더의 `.attachments/` 에 있고 번호는 서버가 지었다 */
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
    /** 사람이 차례를 멈췄다 */
    Schema.Struct({
        kind: Schema.Literal("turn.interrupted"),
    }),
    /**
     * 차례가 함수 한도 안쪽에서 끊겼다(2026-11-07). 다음 조각이 같은 대화를 이어 간다. `deadline` 은 마감에 닿아 도구의 경계에서 멈췄고, `approval` 은
     * 사람의 답을 기다리느라 멈췄다. 비용은 이 조각의 SDK 결과에서 옮긴다
     */
    Schema.Struct({
        kind: Schema.Literal("turn.sliced"),
        reason: Schema.Literals(["deadline", "approval"]),
        /** 마감 뒤에 열려다 거절해 다음 조각에서 다시 부를 호출 */
        retry: Schema.Array(Schema.String),
        /** 돌던 중에 끊겨 끝났는지 모르는 호출 */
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
    /** 차례가 결과 없이 끝났다. SDK 를 띄우지 못했거나 녹취가 없을 때 온다 */
    Schema.Struct({
        kind: Schema.Literal("session.failed"),
        message: Schema.String,
    }),
]);

export type SessionEvent = typeof SessionEvent.Type;

/** 세션이 시작된 뒤 몇 ms 에 일어났는지를 붙인 사건. 창으로 가는 흐름과 녹취가 이 모양이다 */
export const TimedEvent = Schema.Struct({
    at: Schema.Number,
    event: SessionEvent,
});

export type TimedEvent = typeof TimedEvent.Type;
