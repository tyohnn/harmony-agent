import { Schema } from "effect";

/**
 * 세션의 이벤트(`./events`)가 함께 쓰는 칸들: 쓴 토큰 · 승인의 답 · 턴의 선택 · 붙인 파일 · 전한 메시지의 꼬리표 · 말한 사람 · 채널에서 들어온 말.
 * ⚠ 칸을 고치면 녹화를 읽지 못하게 된다. 더할 때는 `optionalKey` 로 더한다(`./events` 의 설명).
 */

export const Usage = Schema.Struct({
    input: Schema.Number,
    output: Schema.Number,
    cacheRead: Schema.Number,
    cacheWrite: Schema.Number,
});

export const ToolInput = Schema.Record(Schema.String, Schema.Unknown);

/** 승인의 답. `always` 는 이 세션에서 같은 일을 다시 묻지 않게 한다(SDK 의 `updatedPermissions`) */
export const Decision = Schema.Literals(["allow", "always", "deny"]);

export type Decision = typeof Decision.Type;

/** 사람이 말을 보낼 때 입력칸에서 선택한 것. 실물 세션은 이 값으로 그 턴의 SDK 를 연다 */
export const TurnOptions = Schema.Struct({
    model: Schema.optionalKey(Schema.String),
    effort: Schema.optionalKey(Schema.String),
    mode: Schema.optionalKey(Schema.String),
    ultracode: Schema.optionalKey(Schema.Boolean),
});

export type TurnOptions = typeof TurnOptions.Type;

/** 말에 붙인 파일. 바이트는 작업 폴더에 두고 이벤트에는 이름과 자리만 적는다 */
export const Attachment = Schema.Struct({
    kind: Schema.Literals(["image", "file"]),
    name: Schema.String,
    mediaType: Schema.String,
    size: Schema.Number,
    path: Schema.String,
});

export type Attachment = typeof Attachment.Type;

/**
 * 말을 보낸 사람(12b). 창의 사람이 보낸 메시지에만 붙는다. 공유 스레드의 승인은 그 턴을 시작한 사람만 하므로, 커널은 턴의 첫 메시지에서 이
 * 사람을 읽어 승인의 답을 판정하고 화면은 남이 시작한 턴의 승인 카드를 기다리는 중으로 그린다.
 *
 * ⚠ 에이전트가 전한 메시지 · 스케줄러 · 웹훅이 연 턴에는 없다. 녹화에도 없어서 재생은 지금 보낸 사람을 싣는다.
 */
export const SpeakerRef = Schema.Struct({ userId: Schema.String, name: Schema.String });

export type SpeakerRef = typeof SpeakerRef.Type;

/**
 * 에이전트가 다른 세션에 전한 메시지의 꼬리표(10c-4). 사람이 아니라 에이전트가 시스템 도구로 보낸 메시지이면 `user.said` 에 붙는다.
 *
 * - `via`: 어느 도구로 왔나. 새 스레드를 열며(`thread.open`, 맡기기와 자기 스레드 모두) · 이미 있는 스레드에(`thread.send`), 스레드의 에이전트가
 *   코디네이터에게(`coordinator.send`) 보냈다. 에이전트가 작업을 담당하면 커널이 하모니의 이름으로 연 작업 스레드의 브리프(`task.claim`, 2026-11-23)다. `dm.thread` 는 2026-11-11 에 `thread.open` 으로 합친 옛 도구라 지난 이벤트를 읽으려고만 남긴다.
 * - `origin` · `hops`: 사슬. 처음 턴의 번호와 그 뒤 에이전트끼리 몇 번째로 전한 메시지인지다. 사람의 메시지 뒤 세 번의 상한(`RELAY_LIMIT`)을
 *   걷으며(2026-11-23) 더 적지 않고, 지난 이벤트와 녹화를 읽으려고만 남긴다.
 * - `onBehalfOf`: 그 일을 코디네이터에게 부탁한 사람(2026-11-19, 사람의 결정). 아래 `speakerOf` 를 본다.
 */
export const Relay = Schema.Struct({
    via: Schema.Literals(["thread.open", "thread.send", "coordinator.send", "dm.thread", "task.claim"]),
    from: Schema.Struct({ instanceId: Schema.String, name: Schema.String }),
    /** 보낸 세션 */
    sessionId: Schema.String,
    /** 스레드에서 보냈으면 그 스레드의 뿌리 메시지 */
    threadId: Schema.optionalKey(Schema.String),
    origin: Schema.optionalKey(Schema.String),
    hops: Schema.optionalKey(Schema.Number),
    /**
     * 코디네이터가 사람이 시작한 턴에서 스레드를 열어(`thread.open`) 맡겼으면 그 사람이다. 사람이 하모니에게 부탁해서 생긴 일이라, 맡은 스레드의
     * 첫 턴은 그 사람이 있는 턴이고 승인도 그 사람이 한다. 보낸 이(`by`)에 싣지 않는 것은 그 말이 사람이 친 말이 아니라 코디네이터가 전한 말이기
     * 때문이다. 대화에는 보낸 이가 코디네이터로 선다. 트리거 · 전한 말 · 스레드 끝 알림 · 재실행으로 시작한 코디네이터의 턴에서 맡기면 없다.
     * 그 전의 이벤트와 녹화에는 없다.
     */
    onBehalfOf: Schema.optionalKey(SpeakerRef),
    /**
     * 커널이 조직의 로그 이벤트 하나에서 보낸 보고의 알림 번호(`tenant-log:<번호>`, 2026-11-23). 빠른 길과 시계가 같은 이벤트를 함께 넘겨도 받는 세션에는 한 번만 선다.
     * 작업 감시자의 끝남 보고와 다른 에이전트의 작업 스레드로 가는 스레드 끝 알림이 싣는다. 그 전의 이벤트와 녹화에는 없다.
     */
    note: Schema.optionalKey(Schema.String),
});

export type Relay = typeof Relay.Type;

/**
 * DM 의 에이전트가 대화를 보는 사람보다 넓은 자리에 쓰려 해서 DM 을 연 사람에게 묻는 자리(12b 의 쓰기 쪽, 사람의 결정 2026-11-06).
 * 승인 질문(`permission.asked`)에 실려 승인 카드가 어디에 무엇을 쓰려는지 보인다.
 *
 * - `place`: 드라이브 공간 · 채널 · 조직 공개 기억 · 비공개 채널의 기억
 * - `name`: 그 자리의 이름. 팀 · 프로젝트 이름이고 공용 공간은 「공용」이다. 조직 공개 기억에는 쓰지 않는다
 * - `file` · `message`: 쓰려는 파일의 경로, 남기려는 말의 앞부분
 */
export const Widening = Schema.Struct({
    place: Schema.Literals(["space", "channel", "org-memory", "channel-memory", "browser-site"]),
    name: Schema.String,
    file: Schema.optionalKey(Schema.String),
    message: Schema.optionalKey(Schema.String),
});

export type Widening = typeof Widening.Type;

/**
 * 「항상 허용」으로 답하면 DB 에 적힐 규칙 하나(2026-11-11). 서버가 물을 때 SDK 의 제안에서 미리 선택해 승인 질문(`permission.asked`)에 싣고,
 * 사람이 「항상 허용」으로 답하면 이 규칙만 적는다. `ruleContent` 가 없으면 그 도구의 호출 모두다.
 */
export const AllowRule = Schema.Struct({ toolName: Schema.String, ruleContent: Schema.optionalKey(Schema.String) });

export type AllowRule = typeof AllowRule.Type;

/**
 * 코디네이터의 채널 세션(10c-5)에 온 말이 어디서 왔는지. 사람이 채널에 남긴 말(멘션 없이 본문에 남긴 말 · 스레드에서 코디네이터를 멘션한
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
 * 코디네이터가 사람이 시작한 턴에서 맡긴 스레드의 첫 말이면 맡긴 사람(`relay.onBehalfOf`, 2026-11-19)이다.
 * 그 말로 시작한 턴의 승인은 이 사람만 한다(12b). 그 밖의 에이전트가 전한 메시지 · 스레드 끝 알림으로 실행한 말에는 없다.
 */
export const speakerOf = (message: { readonly by?: SpeakerRef; readonly inbound?: ChannelInbound; readonly relay?: Relay }): SpeakerRef | undefined =>
    message.by ?? message.inbound?.person ?? message.relay?.onBehalfOf;

/** 프로젝트의 트리거(스케줄러 · 웹훅 · 앱 이벤트)가 실행한 말의 출처(2026-11-18). 그 줄의 번호다 */
export const TriggerOrigin = Schema.Struct({ id: Schema.String });

export type TriggerOrigin = typeof TriggerOrigin.Type;

/** 워크플로의 에이전트 노드(`ctx.agent`)가 맡긴 말의 출처(2026-11-27). 그 실행과 기록의 자리다. 그 말로 시작한 턴이 끝나면 커널이 결과를 그 자리에 넘긴다 */
export const WorkflowOrigin = Schema.Struct({ runId: Schema.String, index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)) });

export type WorkflowOrigin = typeof WorkflowOrigin.Type;

/**
 * 그 말로 시작한 턴이 사람이 없는 턴인가(2026-11-18, 2026-11-19 에 넓혔다, 사람의 결정). 그 말을 한 사람(`speakerOf`)이 없으면 그렇다.
 * 프로젝트의 트리거(스케줄러 · 웹훅 · 앱 이벤트) · 에이전트가 전한 말(`relay`) · 스레드 끝 알림(`wake`) · 앱이 청한 재실행 · 세션의 재실행(`wake.schedule`)이
 * 모두 여기에 든다. 다만 코디네이터가 사람이 시작한 턴에서 맡긴 스레드의 첫 턴은 맡긴 사람(`relay.onBehalfOf`)이 있어 사람이 있는 턴이다(2026-11-19). 그 턴에서는 고용한 에이전트가 「늘 묻기」로 정한 도구를 묻지 않고 허용한다(`@os-playground/agents` 의 `deploymentToolGates`).
 *
 * ⚠ **출처를 늘어놓지 않고 말한 사람이 없는지로 정한다.** 커널은 사람이 보낸 말에만 보낸 이(`by`)를, 사람이 채널에 남긴 말에만 남긴 사람
 *    (`inbound.person`)을 싣는다. 승인을 누가 하는지(`starterOf`)와 「항상 허용」을 누구 것으로 싣는지도 같은 `speakerOf` 로 정해서, 사람이 없는 턴과
 *    시작한 사람이 없는 턴이 늘 같다. 사람 없이 말을 보내는 새 길이 생겨도 따로 적지 않아도 된다.
 * ⚠ 예전에는 모델이 스스로 고를 수 있는 길(전한 말 · 재실행)로 「늘 묻기」를 비켜 갈까 봐 트리거만 넣었다. 지금은 사람이 없는 턴에서 멈추는 것보다 끝까지
 *    도는 것이 낫다고 정했다(2026-11-19). 「끄기」는 그대로 막는다.
 */
export const unattendedTurn = (message: {
    readonly by?: SpeakerRef;
    readonly inbound?: ChannelInbound;
    readonly relay?: Relay;
    readonly wake?: true;
    readonly trigger?: TriggerOrigin;
}): boolean => speakerOf(message) === undefined;

/**
 * 사람이 입력칸에서 `@` 로 선택한 것(2026-11-08). 파일(공간 번호와 경로) · 채널(`project:<번호>`, 지난 녹화는 `team:<번호>` 도) · 앱(앱 번호). `label` 은 칩에 서는 이름이다.
 * 커널은 DM 에서만 그 사람의 범위로 읽어 그 턴의 모델 입력 앞에 붙이고, 앱은 그 턴에 곧바로 싣는다(`mention-context.ts`).
 */
export const Mention = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("file"), space: Schema.String, path: Schema.String, label: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("channel"), channel: Schema.String, label: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("app"), appId: Schema.String, label: Schema.String }),
]);

export type Mention = typeof Mention.Type;

/** 앱 화면의 댓글 스레드에서 온 말의 출처 */
export const CommentOrigin = Schema.Struct({ threadId: Schema.String });

export type CommentOrigin = typeof CommentOrigin.Type;

/** 사용자 메시지에 함께 실리는 것. 보낸 메시지(`user.said`)와 대기열의 말(`user.queued`)이 같은 칸을 갖는다 */
export const MessageParts = {
    options: Schema.optionalKey(TurnOptions),
    attachments: Schema.optionalKey(Schema.Array(Attachment)),
    /** 앞선 답에서 선택해 답글로 단 글(발췌) */
    excerpts: Schema.optionalKey(Schema.Array(Schema.String)),
    /** 사람이 `@` 로 선택한 파일 · 채널 · 앱(2026-11-08) */
    mentions: Schema.optionalKey(Schema.Array(Mention)),
    /** 에이전트가 전한 메시지이면 그 꼬리표. 사용자 메시지에는 없다 */
    relay: Schema.optionalKey(Relay),
    /** 창의 사람이 보낸 메시지이면 그 사람 */
    by: Schema.optionalKey(SpeakerRef),
    /** 코디네이터의 채널 세션에 사람이 채널에서 남긴 말이면 그 스레드와 사람(10c-5) */
    inbound: Schema.optionalKey(ChannelInbound),
    /** 앱 화면의 댓글에서 에이전트를 멘션한 말이면 그 스레드(2026-11-09, 2b). 그 턴이 끝나면 마지막 답이 그 스레드에 선다 */
    comment: Schema.optionalKey(CommentOrigin),
    /** 끝난 스레드의 알림으로 커널이 실행한 말이면 참(2026-11-17). 사람이 한 말이 아니라 창은 말풍선 대신 한 줄로 세운다 */
    wake: Schema.optionalKey(Schema.Literal(true)),
    /** 프로젝트의 트리거가 실행한 말이면 그 줄(2026-11-18). 사람이 한 말이 아니다 */
    trigger: Schema.optionalKey(TriggerOrigin),
    /** 워크플로의 에이전트 노드가 맡긴 말이면 그 실행과 자리(2026-11-27). 사람이 한 말이 아니다 */
    workflow: Schema.optionalKey(WorkflowOrigin),
} as const;

export const ChangedFile = Schema.Struct({
    path: Schema.String,
    added: Schema.Number,
    removed: Schema.Number,
});

export type ChangedFile = typeof ChangedFile.Type;
