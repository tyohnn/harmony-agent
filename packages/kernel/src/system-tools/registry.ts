import type { Widening } from "@os-playground/session";
import { Result, Schema } from "effect";

import type { KernelConfig } from "../config";
import { errorText, loggedAs } from "../failure";

/**
 * 시스템 도구의 DB(10c). 에이전트가 세션 안에서 호출하는 OS 의 도구다. 커널 프로세스 안의 MCP 서버(`os`)로 붙고, 모델에게는
 * `mcp__os__<그룹>_<동작>` 으로 보인다(`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md`).
 *
 * ⚠ **도구 하나는 이름 · 한국어 설명 · Effect Schema 입력 · 누구에게 주는지 · 읽기만 하는지 · 처리기다.** 이 파일은 그 모양과
 *    선택하는 규칙만 들고 SDK 와 zod 를 모른다. SDK 에 넘기는 일은 `sdk.ts` 한 곳이 한다.
 * ⚠ **새 도구 그룹은 이 파일을 고치지 않고 더한다.** 그룹의 파일에서 `defineTool` 로 도구를 만들고 `index.ts` 의 `SYSTEM_TOOLS`
 *    에 한 줄을 더한다. 채널 도구(`channel.read` · `channel.search` · `thread.open` · `summary.update`),
 *    말 전하기 도구(`thread.send` · `coordinator.send`)가 그 경우다.
 * ⚠ **처리기는 세션을 연 배포의 자격으로 호출한다.** 호출한 이(`ToolCaller`)는 세션과 그 세션을 연 배포이고, 판정은 처리기가 호출하는
 *    커널 API(드라이브 · 채널)가 도메인의 판정 하나로 한다. DB 의 `access` 는 도구를 보여 줄지만 정하는 문이다.
 * ⚠ 들어온 값은 SDK 의 zod 검사를 지났어도 `call` 이 Effect Schema 로 다시 확인한다. zod 의 모양은 Effect Schema 에서 옮겨 만들
 *    뿐이고 검증의 정본은 Effect Schema 다.
 * ⚠ **재생은 도구를 실행하지 않는 것이 기본이다.** 녹화의 결과를 그대로 낸다. `replays` 를 켠 도구만 재생에서도 녹화의 입력으로 지금의
 *    세션의 자격으로 처리기를 다시 호출하고(`turn.ts` 의 `replayedTools`), 이벤트는 여전히 녹화의 것을 낸다.
 */
export const OS_SERVER = "os";

/** 시스템 도구를 호출한 이. 배포가 연 세션이다. 배포 없이 연 세션에는 시스템 도구를 주지 않는다 */
export interface ToolCaller
{
    readonly sessionId: string;
    readonly instanceId: string;
    /**
     * DM 을 연 사람이 이 호출 하나를 승인 카드로 허락했다(12b 의 쓰기 쪽, 2026-11-06). 처리기는 이것이 있을 때만 지금 세션보다 넓은 자리에
     * 쓰고, 그때도 그 자리가 여전히 「묻는 자리」(`*WriteVerdict` 의 `ask`)인지 다시 확인한다. `os` 창구가 DB 의 허락(`remote.ts` 의 `takeApproval`)에서
     * 꺼내 담고, 모델이 넘긴 값으로는 서지 않는다.
     */
    readonly approved?: true;
}

/**
 * DM 의 에이전트가 더 넓은 자리에 쓰려 할 때 사람에게 물을 것(2026-11-06). 승인 카드에 담을 자리(`widening`)와, 사람이 거절했을 때 모델에
 * 돌려줄 해요체 문구(`refusal`, 지금의 거절 문구)다.
 */
export interface WideningAsk
{
    readonly widening: Widening;
    readonly refusal: string;
}

/**
 * 도구를 누구에게 주나. `deployment` 는 배포가 연 세션 모두이고, `coordinator` 는 팀장이나 프로젝트의 코디네이터인 배포의 세션뿐이며, `thread` 는 채널
 * 스레드의 세션뿐이다(10c-5). `opener` 는 스레드를 여는 세션으로, DM 세션과 코디네이터의 채널 세션뿐이다(2026-11-11). 스레드 안에서는 스레드를 열지 않는다. 어느 채널의 코디네이터인지 · 어느 스레드인지는 처리기가 호출할 때마다 다시 판정한다.
 */
export type ToolAccess = "deployment" | "coordinator" | "thread" | "opener" | "personal";

/** 도구를 선택할 때 보는 배포와 세션의 처지 */
export interface ToolStanding
{
    readonly coordinator: boolean;
    /** 채널 스레드나 DM 스레드의 세션인가 */
    readonly thread: boolean;
    /** 배포와 사람 사이의 DM 세션인가(2026-11-08) */
    readonly dm?: boolean;
    /** 코디네이터의 채널 세션인가(세션 정보의 `channel`, 2026-11-11) */
    readonly channelSession?: boolean;
    /** 청중이 사람 하나인 세션인가(DM 과 그 DM 의 스레드). 사람의 브라우저 도구(`personal`)를 준다(2026-11-09) */
    readonly personal?: boolean;
}

/** 처리기의 답. 성공이면 모델에 줄 JSON 객체를, 실패면 모델이 읽고 고칠 수 있는 한국어 메시지를 담는다 */
export type ToolOutcome =
    | { readonly ok: true; readonly data: Readonly<Record<string, unknown>> }
    | { readonly ok: false; readonly message: string };

/** 도구의 입력. 칸이 있는 Effect Schema 의 Struct 하나이고, 확인하는 데 바깥 서비스가 필요 없어야 한다 */
export type ToolInput = Schema.Struct<Schema.Struct.Fields> & Schema.ConstraintDecoder<unknown>;

/** 도구 하나를 정할 때 적는 것 */
export interface ToolSpec<Input extends ToolInput>
{
    /** 소문자 `그룹.동작` 꼴(`drive.write`). MCP 에는 점을 밑줄로 바꿔 넘긴다 */
    readonly name: string;
    /** 모델이 읽는 설명. 무엇을 하고, 무엇을 돌려주고, 언제 실패하는지 적는다 */
    readonly description: string;
    readonly input: Input;
    readonly access: ToolAccess;
    /** 읽기만 하는 도구는 묻지 않고 실행된다. 쓰는 도구는 세션의 권한 방식(자동 · 승인 요청)을 따른다 */
    readonly readOnly: boolean;
    /** 되돌릴 수 없는 일을 하는가. 버전을 남기는 쓰기는 되돌릴 수 있으므로 기본은 아니다 */
    readonly destructive?: boolean;
    /**
     * 녹화를 재생할 때도 처리기를 다시 호출하는가. 기본은 아니다. 입력에 녹화를 뜬 날의 DB 번호(공간 · 채널 · 스레드)가 없어
     * 지금의 DB 에서도 뜻이 같은 도구만 켠다. 코디네이터에게 전하기(`coordinator.send`)와 스레드 끝내기(`thread.done`)가 그렇다
     */
    readonly replays?: boolean;
    /**
     * 쓰는 도구가 이 호출에서 DM 을 연 사람에게 물어야 하는가. 에이전트가 쓸 수 있고, 지금 세션보다 넓으며, DM 을 연 사람이 쓸 수 있는 자리일
     * 때만 물을 것을 돌려준다. 실물 턴의 PreToolUse 훅이 호출하고, 돌려주면 권한 방식이 「자동」이어도 사람에게 묻는다
     */
    readonly widens?: (input: Input["Type"], caller: ToolCaller, config: KernelConfig) => Promise<WideningAsk | undefined>;
    readonly run: (input: Input["Type"], caller: ToolCaller, config: KernelConfig) => Promise<ToolOutcome>;
}

/** DB 에 오른 도구. 입력의 타입을 삭제하고, 들어온 값을 다시 확인한 뒤 처리기를 호출하는 `call` 을 든다 */
export interface SystemTool
{
    readonly name: string;
    readonly description: string;
    /** 입력의 모양. SDK 어댑터가 이것으로 JSON Schema 와 zod 를 만든다 */
    readonly input: ToolInput;
    readonly access: ToolAccess;
    readonly readOnly: boolean;
    readonly destructive: boolean;
    readonly replays: boolean;
    readonly call: (raw: unknown, caller: ToolCaller, config: KernelConfig) => Promise<ToolOutcome>;
    /** 물어야 하면 물을 것. 입력이 맞지 않거나 묻지 않는 도구면 `undefined` 다 */
    readonly widens: (raw: unknown, caller: ToolCaller, config: KernelConfig) => Promise<WideningAsk | undefined>;
    /** 같은 호출인지 비교할 키. 입력을 Effect Schema 로 확인한 값을 칸 이름 차례로 적은 문자열이다. 입력이 맞지 않으면 `undefined` 다 */
    readonly keyOf: (raw: unknown) => string | undefined;
}

const messageOf = (error: unknown): string => (errorText(error));

/** 칸 이름 차례로 적은 JSON. SDK 의 zod 를 지난 값과 모델이 넘긴 값이 칸의 차례만 달라도 같은 키가 되게 한다 */
const stableJson = (value: unknown): string =>
{
    if (Array.isArray(value))
    {
        return `[${value.map(stableJson).join(",")}]`;
    }

    if (typeof value === "object" && value !== null)
    {
        return `{${Object.entries(value).filter(([, each]) => each !== undefined).sort(([left], [right]) => left.localeCompare(right)).map(([key, each]) => `${JSON.stringify(key)}:${stableJson(each)}`).join(",")}}`;
    }

    return JSON.stringify(value) ?? "null";
};

export const defineTool = <Input extends ToolInput>(spec: ToolSpec<Input>): SystemTool =>
{
    const decode = Schema.decodeUnknownResult(spec.input);

    return {
        name: spec.name,
        description: spec.description,
        input: spec.input,
        access: spec.access,
        readOnly: spec.readOnly,
        destructive: spec.destructive ?? false,
        replays: spec.replays ?? false,
        widens: async (raw, caller, config) =>
        {
            const decoded = decode(raw);

            return spec.widens === undefined || Result.isFailure(decoded) ? undefined : spec.widens(decoded.success, caller, config).catch(loggedAs("도구가 넓히는 범위를 읽지 못했어요", undefined));
        },
        keyOf: (raw) =>
        {
            const decoded = decode(raw);

            return Result.isFailure(decoded) ? undefined : `${spec.name}:${stableJson(decoded.success)}`;
        },
        call: async (raw, caller, config) =>
        {
            const decoded = decode(raw);

            if (Result.isFailure(decoded))
            {
                return { ok: false, message: `입력이 맞지 않아요. ${decoded.failure.message}` };
            }

            // ⚠ 처리기가 던져도 세션은 멈추지 않는다. 모델이 실패를 읽고 다른 방법을 선택한다
            return spec.run(decoded.success, caller, config).catch((error: unknown): ToolOutcome => ({ ok: false, message: `도구가 실패했어요: ${messageOf(error)}` }));
        },
    };
};

/** MCP 의 도구 이름. 모델 API 의 도구 이름에는 점을 쓰지 못한다 */
export const mcpToolName = (name: string): string => name.replace(/\./g, "_");

/** 모델과 클로드 코드가 보는 이름. 권한 규칙(`allowedTools`)과 훅의 `tool_name` 도 이 이름이다 */
export const sdkToolName = (name: string): string => `mcp__${OS_SERVER}__${mcpToolName(name)}`;

const NAME = /^[a-z]+(\.[a-z]+(_[a-z]+)*)+$/;

/** 모델 API 가 받는 도구 이름의 최대 길이 */
const NAME_LIMIT = 64;

/** DB 가 지킬 것: 이름의 꼴, MCP 이름이 겹치지 않는지, 모델이 보는 이름의 길이. 빈 목록이면 맞는 DB 다 */
export const catalogIssues = (tools: ReadonlyArray<Pick<SystemTool, "name">>): ReadonlyArray<string> =>
    tools.flatMap((tool, index) => [
        ...(NAME.test(tool.name) ? [] : [`이름이 규칙에 맞지 않는다: ${tool.name}`]),
        ...(tools.slice(0, index).some((earlier) => mcpToolName(earlier.name) === mcpToolName(tool.name)) ? [`이름이 겹친다: ${mcpToolName(tool.name)}`] : []),
        ...(sdkToolName(tool.name).length > NAME_LIMIT ? [`이름이 64자를 넘는다: ${sdkToolName(tool.name)}`] : []),
    ]);

/** 그 배포의 세션에 줄 도구 */
export const toolsFor = (tools: ReadonlyArray<SystemTool>, standing: ToolStanding): ReadonlyArray<SystemTool> =>
    tools.filter((tool) => tool.access === "deployment" || (tool.access === "coordinator" && standing.coordinator) || (tool.access === "thread" && standing.thread) || (tool.access === "opener" && (standing.dm === true || (standing.coordinator && standing.channelSession === true))) || (tool.access === "personal" && standing.personal === true));

/** 묻지 않고 실행할 도구의 이름. 읽기만 하는 도구뿐이다 */
export const autoAllowed = (tools: ReadonlyArray<SystemTool>): ReadonlyArray<string> =>
    tools.filter((tool) => tool.readOnly).map((tool) => sdkToolName(tool.name));
