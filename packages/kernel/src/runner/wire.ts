import { Result, Schema } from "effect";

import { TurnSpec } from "./spec";

/**
 * 실행기와 서버 사이의 연결 하나에 오가는 말(실행 구조 C-1). 줄마다 JSON 하나다.
 *
 * ⚠ **연결은 하나이고 차례가 지켜진다.** SDK 메시지 · 훅 · 승인 물음 · 문맥 · 끝을 실행기가 낸 차례대로 보내고, 서버는 받은 차례대로
 *    사건을 낸다. 그래서 실행기를 나눠도 사건의 차례가 나누기 전과 같다(`real-order.test.ts`).
 * ⚠ **실행기는 판정하지 않고 묻는다.** 훅(`hook`)과 승인(`permission`)은 번호를 달아 묻고, 서버의 답(`hook.answer` · `permission.answer`)을
 *    기다려 SDK 에 돌려준다. 무엇을 누가 정하는지는 `docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-돌고-서버가-조합하고-지킨다.md`
 *    의 「만들며 더 정한 것」 표에 있다.
 * ⚠ SDK 메시지 · 훅의 입력은 SDK 의 모양 그대로 싣는다(`Unknown`). 서버의 정규화(`normalize.ts`)가 읽고, 녹취에도 그대로 남는다.
 */
export const PreToolUseOutput = Schema.Struct({
    hookEventName: Schema.Literal("PreToolUse"),
    permissionDecision: Schema.optionalKey(Schema.Literals(["allow", "deny", "ask"])),
    permissionDecisionReason: Schema.optionalKey(Schema.String),
    updatedInput: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

export const PostToolUseOutput = Schema.Struct({ hookEventName: Schema.Literal("PostToolUse"), additionalContext: Schema.String });

/** 훅의 답. 서버가 돌려줄 수 있는 것만 적는다. 비면 SDK 의 기본 동작을 그대로 둔다 */
export const HookOutput = Schema.Struct({ hookSpecificOutput: Schema.optionalKey(Schema.Union([PreToolUseOutput, PostToolUseOutput])) });

export type HookOutput = typeof HookOutput.Type;

/**
 * 승인의 답. 넣은 값은 실행기가 물은 그대로 돌려주고, 「항상 허용」의 규칙(SDK 의 제안)도 실행기가 들고 있다가 `keepRules` 면 싣는다.
 * 그래서 SDK 의 규칙 모양이 연결에 오가지 않는다.
 * ⚠ 에이전트의 객관식 물음(`AskUserQuestion`)을 허락할 때만 사람의 답(`answers`, 물음 → 답)을 싣는다. 실행기가 넣은 값에 붙인다.
 */
export const PermissionAnswer = Schema.Union([
    Schema.Struct({ behavior: Schema.Literal("allow"), keepRules: Schema.Boolean, answers: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)) }),
    Schema.Struct({ behavior: Schema.Literal("deny"), message: Schema.String, interrupt: Schema.optionalKey(Schema.Boolean) }),
]);

export type PermissionAnswer = typeof PermissionAnswer.Type;

const DriveSource = Schema.Union([Schema.Struct({ url: Schema.String }), Schema.Struct({ data: Schema.String })]);

/**
 * 드라이브 맞추기의 말(실행 구조 C-3). 실행기는 차례 앞에 디스크에 있는 판(`drive.have`)을 알리고 서버가 받을 것(`drive.pull`)을 답한다. 바이트는
 * 서명한 주소(`url`, 실행기가 Storage 에서 바로 받는다)로 오고, 서명한 주소를 주지 않는 바이트 저장소(로컬)면 base64(`data`)로 실려 온다.
 * 차례 끝에는 바뀐 파일(`drive.changed`)을 올리고 서버가 파일마다의 결과(`drive.saved`)를 답한다.
 */
export const DrivePull = Schema.Struct({
    type: Schema.Literal("drive.pull"),
    put: Schema.Array(Schema.Struct({ file: Schema.String, version: Schema.Number, source: DriveSource })),
    remove: Schema.Array(Schema.String),
});

export type DrivePull = typeof DrivePull.Type;

/** 올린 결과. `written` 은 새 판, `copied` 는 그사이 원본이 바뀌어 사본으로 올렸다, `held` 는 올리지 않았다 */
export const DriveSaved = Schema.Struct({
    type: Schema.Literal("drive.saved"),
    results: Schema.Array(Schema.Union([
        Schema.Struct({ file: Schema.String, outcome: Schema.Literal("written"), version: Schema.Number }),
        Schema.Struct({ file: Schema.String, outcome: Schema.Literals(["copied", "held"]) }),
    ])),
});

export type DriveSaved = typeof DriveSaved.Type;

/** 바뀐 파일 하나. 상한(`SpecDrive.limit`)을 넘으면 바이트(`data`) 없이 크기만 싣는다 */
export const DriveChange = Schema.Struct({ file: Schema.String, baseVersion: Schema.Number, size: Schema.Number, data: Schema.optionalKey(Schema.String) });

export type DriveChange = typeof DriveChange.Type;

/** 서버가 실행기에 보내는 말 */
export const ToRunner = Schema.Union([
    Schema.Struct({ type: Schema.Literal("start"), spec: TurnSpec }),
    /** `measure` 면 실행기가 SDK 에 답하기 전에 문맥을 잰다(Stop 훅, `context-usage.ts`) */
    Schema.Struct({ type: Schema.Literal("hook.answer"), id: Schema.String, output: HookOutput, measure: Schema.Boolean }),
    Schema.Struct({ type: Schema.Literal("permission.answer"), id: Schema.String, answer: PermissionAnswer }),
    Schema.Struct({ type: Schema.Literal("interrupt") }),
    Schema.Struct({ type: Schema.Literal("stop-task"), id: Schema.String, taskId: Schema.String }),
    DrivePull,
    DriveSaved,
]);

export type ToRunner = typeof ToRunner.Type;

/** 실행기가 서버에 보내는 말 */
export const FromRunner = Schema.Union([
    Schema.Struct({ type: Schema.Literal("message"), message: Schema.Unknown }),
    Schema.Struct({ type: Schema.Literal("hook"), id: Schema.String, name: Schema.String, input: Schema.Unknown }),
    Schema.Struct({ type: Schema.Literal("permission"), id: Schema.String, toolName: Schema.String, toolUseId: Schema.String, input: Schema.Record(Schema.String, Schema.Unknown), canAlwaysAllow: Schema.Boolean }),
    /**
     * 차례 끝에 잰 문맥. 결과 메시지 바로 뒤에 온다. 재지 못했으면 오지 않는다. `event` 는 실행기가 옮긴 `context.usage` 사건이고(서버가
     * `SessionEvent` 로 다시 확인한다), `usage` 는 SDK 의 `getContextUsage()` 답 그대로다(녹취의 날것)
     */
    Schema.Struct({ type: Schema.Literal("context"), event: Schema.Unknown, usage: Schema.Unknown }),
    Schema.Struct({ type: Schema.Literal("task.stopped"), id: Schema.String }),
    Schema.Struct({ type: Schema.Literal("drive.have"), files: Schema.Array(Schema.Struct({ file: Schema.String, version: Schema.Number })) }),
    Schema.Struct({ type: Schema.Literal("drive.changed"), files: Schema.Array(DriveChange) }),
    /** 차례가 끝났다. SDK 가 던졌으면 그 글이 실린다 */
    Schema.Struct({ type: Schema.Literal("end"), error: Schema.optionalKey(Schema.String) }),
]);

export type FromRunner = typeof FromRunner.Type;

export const encodeLine = (message: ToRunner | FromRunner): string => `${JSON.stringify(message)}\n`;

const decodeWith = <A>(schema: Schema.Codec<A, unknown>) => (line: string): A | undefined =>
{
    try
    {
        const decoded = Schema.decodeUnknownResult(schema)(JSON.parse(line));

        return Result.isSuccess(decoded) ? decoded.success : undefined;
    }
    catch
    {
        return undefined;
    }
};

/** 줄 하나를 읽는다. JSON 이 아니거나 모양이 틀리면 `undefined` 다 */
export const decodeToRunner = decodeWith(ToRunner);

export const decodeFromRunner = decodeWith(FromRunner);
