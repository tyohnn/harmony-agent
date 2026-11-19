import { Schema } from "effect";

/**
 * 턴 명세(`TurnSpec`). 서버가 조합한 턴 하나를 실행기에 넘기는 값이다(실행 구조 C-1).
 *
 * ⚠ **직렬화할 수 있는 값만 담는다.** 실행기는 따로 뜨는 프로세스(나중에는 샌드박스)라서 함수 · 프로세스 안의 MCP 서버 · DB 를 받지
 *    못한다. 그래서 시스템 도구의 `os` 서버는 이름만 싣고(`linkedMcp`), 실행기가 그 MCP 말을 서버로 가는 연결에 실어 나른다(`link-mcp.ts`).
 * ⚠ **비밀은 담지 않는다**(C-5). 모델의 키 · 앱 API 의 키 · 금고의 OAuth 토큰은 서버의 대리 창구가 붙인다(`turn-proxy.ts`). 앱 서버의 주소는 창구의
 *    주소이고, 머리에는 대리 키를 채울 환경 변수 자리(`${OS_PLAYGROUND_PROXY_TOKEN}`)만 적는다. `os` 서버는 키가 없다(연결이 그 턴이다).
 * ⚠ **판정은 명세에 담지 않는다.** 늘 묻기 · DM 의 더 넓은 쓰기 · 앱의 넣은 값 고치기 · 승인은 서버가 훅과 승인 질문을 받아 정한다
 *    (`wire.ts`). 판정에 DB · 허락의 DB · 사람의 답이 들기 때문이다. 실행기는 받은 답을 SDK 에 그대로 돌려준다.
 */
const Strings = Schema.Array(Schema.String);

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** 모델 입력의 그림 하나. 서버가 작업 폴더의 첨부를 읽어 base64 로 싣는다 */
export const SpecImage = Schema.Struct({
    type: Schema.Literal("image"),
    source: Schema.Struct({ type: Schema.Literal("base64"), media_type: Schema.Literals(IMAGE_TYPES), data: Schema.String }),
});

/** 모델 입력. 글(브리핑 · 앱의 연결 목록 · 사람의 메시지를 합친 것)과 그림이다. 그림이 없으면 SDK 에 글 그대로 넘긴다 */
export const SpecPrompt = Schema.Struct({ text: Schema.String, images: Schema.Array(SpecImage) });

/** MCP 서버 하나. 에이전트 정의의 서버 · 설치한 앱의 서버 · 시스템 도구의 `os` 서버 모두 HTTP 다 */
export const SpecMcpServer = Schema.Struct({
    type: Schema.Literal("http"),
    url: Schema.String,
    headers: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    alwaysLoad: Schema.optionalKey(Schema.Boolean),
});

/** 에이전트 정의의 훅. 명령 훅만 둔다(`instances.ts` 의 `definitionOptions`) */
export const SpecHooks = Schema.Record(Schema.String, Schema.Array(Schema.Struct({ hooks: Schema.Array(Schema.Struct({ type: Schema.Literal("command"), command: Schema.String })) })));

/** SDK 의 세션 설정(`settings`)에 넣을 것 */
export const SpecSettings = Schema.Struct({
    ultracode: Schema.optionalKey(Schema.Boolean),
    hooks: Schema.optionalKey(SpecHooks),
    autoMemoryEnabled: Schema.optionalKey(Schema.Boolean),
    autoDreamEnabled: Schema.optionalKey(Schema.Boolean),
    /**
     * 묻지 않을 규칙 글(`Bash(node src/index.js)` 꼴). 이 턴을 시작한 사람이 이 자리에서 「항상 허용」으로 허락해 DB 에 적어 둔 것이다(`../permission-rules.ts`).
     * 작업 폴더의 설정 파일은 읽지 않으므로 규칙은 이 칸으로만 간다
     */
    permissions: Schema.optionalKey(Schema.Struct({ allow: Strings })),
});

export const SpecPlugin = Schema.Struct({ type: Schema.Literal("local"), path: Schema.String, skipMcpDiscovery: Schema.Literal(true) });

/**
 * 자리의 디스크에 맞춘 드라이브(실행 구조 C-3). 실행기가 턴 앞에 서버에 물어 바뀐 버전을 받고, 턴 끝에 바뀐 파일을 서버에 올린다(`drive.ts`).
 * `root` 는 공간들이 서는 폴더이고 `manifest` 는 어디까지 받았는지를 적는 파일이다(드라이브 밖). `limit` 은 올릴 수 있는 파일 하나의 바이트 수이고,
 * `batch` 는 턴 하나에 올리는 파일 수와 바이트다. 넘는 나머지는 다음 턴에 올린다.
 */
export const SpecDrive = Schema.Struct({ root: Schema.String, manifest: Schema.String, limit: Schema.Number, batch: Schema.Struct({ files: Schema.Number, bytes: Schema.Number }) });

export const TurnSpec = Schema.Struct({
    /** 작업 폴더. 실행기의 디스크 위 자리다 */
    cwd: Schema.String,
    prompt: SpecPrompt,
    model: Schema.String,
    effort: Schema.Literals(["low", "medium", "high", "xhigh", "max"]),
    permissionMode: Schema.Literals(["default", "acceptEdits", "plan", "auto", "bypassPermissions"]),
    settings: SpecSettings,
    /** 클로드 코드 시스템 프롬프트 뒤에 덧붙일 것(에이전트 정의의 지침 · 메모리). 비면 덧붙이지 않는다 */
    appendSystemPrompt: Schema.String,
    allowedTools: Strings,
    disallowedTools: Strings,
    mcpServers: Schema.Record(Schema.String, SpecMcpServer),
    /**
     * 연결로 잇는 MCP 서버의 이름(`link-mcp.ts`). 서버에서 실행되고, 실행기는 클로드 코드의 MCP 말을 연결의 `mcp` 말로 옮기기만 한다. 키가 없어 모델이 셸로
     * 읽을 것도 없다. 지금은 시스템 도구의 `os` 서버 하나다
     */
    linkedMcp: Schema.optionalKey(Strings),
    plugins: Schema.Array(SpecPlugin),
    /** SDK 의 스킬 필터. 없으면 넘기지 않는다(설치한 앱의 스킬이 모두 실린다). 빈 목록도 넘긴다 */
    skills: Schema.optionalKey(Strings),
    maxBudgetUsd: Schema.optionalKey(Schema.Number),
    /** SDK 의 세션 번호. 주면 그 대화를 이어 간다 */
    resume: Schema.optionalKey(Schema.String),
    /** 배포된 에이전트의 세션이면 자리의 디스크에 맞춘 드라이브. 클로드 코드가 작업 폴더 밖인 그 폴더도 읽고 쓰게 한다 */
    drive: Schema.optionalKey(SpecDrive),
    /**
     * 대화 기록을 서버의 DB 에 옮겨 적을지(SDK 의 `sessionStore`, `transcripts.ts`). 켜면 `resume` 도 DB 의 기록에서 이어 간다. 턴이 다른 기계에서 이어져도
     * 같은 대화를 잇기 위해서다(`docs/decisions/2026-11-06-에이전트의-턴은-Workflow-SDK-의-단계로-나눠-실행하고-durable-harness-는-쓰지-않는다.md`)
     */
    transcripts: Schema.optionalKey(Schema.Boolean),
});

export type TurnSpec = typeof TurnSpec.Type;

export type SpecDrive = typeof SpecDrive.Type;
