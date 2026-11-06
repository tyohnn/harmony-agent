import { chmodSync, existsSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { validMemoryPath } from "@os-playground/agents";
import { memoryScopeOfKey, memoryWriteVerdict, type Audience, type ChannelScope } from "@os-playground/collab";
import type { Widening } from "@os-playground/session";

import { rosterOf, type FullRoster } from "./access";
import type { KernelConfig } from "./config";
import type { ApprovedFile, MemoryLayout } from "./memory-sync";
import { SYSTEM_TOOLS } from "./system-tools/index";
import { sdkToolName, type ApprovedCalls, type SystemTool, type ToolCaller, type WideningAsk } from "./system-tools/registry";

/**
 * DM 에서 더 넓은 자리에 쓰기는 사람에게 묻는다(12b 의 쓰기 쪽, 사람의 결정 2026-11-06). 실물 차례 하나에 서는 허락의 장부다.
 *
 * 1. PreToolUse 훅(`real.ts`)이 `check` 로 그 호출이 DM 을 연 사람에게 물을 쓰기인지 잰다. 물을 쓰기면 훅이 「묻기」로 돌려보내 권한 방식이
 *    「자동」이어도 `canUseTool` 이 불린다. 정의의 「늘 묻기」와 같은 길이다.
 * 2. `canUseTool` 이 `asked` 로 그 물음을 꺼내 승인 카드에 자리(`widening`)를 싣는다. 사람이 허락하면 `allow` 로 적고, 거절하면 지금의 해요체
 *    거절 글(`refusal`)로 답한다.
 * 3. 시스템 도구의 처리기는 SDK 어댑터가 `take` 로 꺼낸 허락(`ToolCaller.approved`)이 있을 때만 그 자리에 쓴다. 기억은 차례 뒤에 허락받은
 *    파일만 그 범위에 적는다(`memoryApproved`, `memory-sync.ts` 의 `pushMemory`).
 *
 * ⚠ **허락이 없으면 쓰지 않는 쪽으로 닫힌다.** 훅의 「묻기」가 SDK 의 다른 규칙에 밀려 `canUseTool` 이 불리지 않아도 처리기는 허락을 찾지
 *    못해 지금처럼 거절한다. 그래서 「항상 허용」의 규칙을 적지 않고(`canAlwaysAllow` 없음) 허락 하나는 호출 하나에만 쓰인다.
 * ⚠ **허락은 도구 이름과 확인한 입력으로 맞춘다.** 처리기는 도구 호출의 번호를 받지 못하므로, 모델이 넘긴 입력과 SDK 의 zod 를 지난 입력을
 *    같은 Effect Schema 로 확인해 칸 이름 차례로 적은 열쇠(`keyOf`)로 견준다. 같은 입력이면 사람이 허락한 그 쓰기와 같다.
 * ⚠ **처리기는 허락이 있어도 다시 잰다.** 허락한 뒤 채널에서 빠졌으면 그 자리는 더 이상 묻는 자리가 아니라서 쓰지 않는다.
 * ⚠ 기억의 문은 클로드 코드의 파일 도구(`Write` · `Edit` · `MultiEdit` · `NotebookEdit`)가 읽기 전용으로 펼친 범위의 폴더에 쓰는 호출이다.
 *    셸로 쓴 것은 지금처럼 다음 차례에 저장소의 것으로 덮인다.
 */
export interface WideningGate extends ApprovedCalls
{
    readonly check: (toolUseId: string, toolName: string, input: unknown) => Promise<WideningAsk | undefined>;
    readonly asked: (toolUseId: string) => WideningAsk | undefined;
    readonly allow: (toolUseId: string) => void;
    readonly memoryApproved: () => ReadonlyArray<ApprovedMemory>;
}

type ApprovedMemory = ApprovedFile;

/** 기억의 문을 열 때 필요한 것. 펼친 범위의 폴더와 파일 도구의 상대 경로를 풀 작업 폴더다 */
export interface MemoryPlaces
{
    readonly layout: MemoryLayout;
    readonly cwd: string;
}

const FILE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const channelName = (roster: FullRoster, channel: ChannelScope): string =>
    channel.kind === "team"
        ? roster.teams.find((team) => team.id === channel.teamId)?.name ?? channel.teamId
        : roster.projects.find((project) => project.id === channel.projectId)?.name ?? channel.projectId;

/** 파일 도구가 쓰려는 경로가 읽기 전용으로 펼친 범위의 폴더 안이면 그 범위와 범위 안의 경로 */
const memoryTarget = (places: MemoryPlaces, input: unknown): ApprovedMemory | undefined =>
{
    const raw = isRecord(input) ? input.file_path ?? input.notebook_path : undefined;

    if (typeof raw !== "string" || raw === "")
    {
        return undefined;
    }

    const file = isAbsolute(raw) ? resolve(raw) : resolve(places.cwd, raw);
    const folder = places.layout.readOnly.find((each) => file.startsWith(`${each.dir}${sep}`));
    const path = folder === undefined ? undefined : relative(folder.dir, file).split(sep).join("/");

    return folder === undefined || path === undefined || !validMemoryPath(path) ? undefined : { scope: folder.scope, path };
};

const memoryAsk = async (target: ApprovedMemory, audience: Audience, config: KernelConfig): Promise<WideningAsk | undefined> =>
{
    const scope = memoryScopeOfKey(target.scope);
    const roster = await rosterOf(config);

    if (scope === undefined || memoryWriteVerdict(audience, scope, roster) !== "ask")
    {
        return undefined;
    }

    const widening: Widening = scope.kind === "channel"
        ? { place: "channel-memory", name: channelName(roster, scope.channel), file: target.path }
        : { place: "org-memory", name: "", file: target.path };

    return { widening, refusal: WIDER_MEMORY };
};

export const WIDER_MEMORY = "이 기억은 지금 대화보다 보는 사람이 많아서 여기서는 쓸 수 없어요. 이 대화의 기억 폴더에 써 주세요.";

/**
 * 차례 하나의 허락 장부. `caller` 는 그 세션과 배포, `audience` 는 그 세션의 청중이다. 기억의 문은 `memory` 를 줄 때만 연다.
 */
export const wideningGate = (caller: ToolCaller, audience: Audience, config: KernelConfig, memory?: MemoryPlaces, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS): WideningGate =>
{
    const asks = new Map<string, WideningAsk & { readonly key?: string; readonly memory?: ApprovedMemory }>();
    const approved: Array<string> = [];
    const files: Array<ApprovedMemory> = [];
    const toolOf = (name: string): SystemTool | undefined => tools.find((each) => sdkToolName(each.name) === name);

    return {
        check: async (toolUseId, toolName, input) =>
        {
            // ⚠ 청중이 DM 이 아니면 물을 일이 없다. 비공개 채널의 차례는 지금처럼 처리기가 거절한다
            if (audience.kind !== "person")
            {
                return undefined;
            }

            const tool = toolOf(toolName);

            if (tool !== undefined)
            {
                const ask = await tool.widens(input, caller, config);
                const key = tool.keyOf(input);

                if (ask === undefined || key === undefined)
                {
                    return undefined;
                }

                asks.set(toolUseId, { ...ask, key });

                return ask;
            }

            const target = memory === undefined || !FILE_TOOLS.has(toolName) ? undefined : memoryTarget(memory, input);
            const ask = target === undefined ? undefined : await memoryAsk(target, audience, config);

            if (ask !== undefined && target !== undefined)
            {
                asks.set(toolUseId, { ...ask, memory: target });
            }

            return ask;
        },
        asked: (toolUseId) => asks.get(toolUseId),
        allow: (toolUseId) =>
        {
            const ask = asks.get(toolUseId);

            asks.delete(toolUseId);

            if (ask?.key !== undefined)
            {
                approved.push(ask.key);
            }

            if (ask?.memory !== undefined && memory !== undefined)
            {
                const folder = memory.layout.readOnly.find((each) => each.scope === ask.memory?.scope);
                const file = folder === undefined ? undefined : join(folder.dir, ask.memory.path);

                // ⚠ 읽기 전용으로 펼친 파일이라 파일 도구가 고칠 수 있게 먼저 쓸 수 있게 돌린다
                if (file !== undefined && existsSync(file))
                {
                    chmodSync(file, 0o644);
                }

                files.push(ask.memory);
            }
        },
        take: (toolName, input) =>
        {
            const key = toolOf(toolName)?.keyOf(input);
            const index = key === undefined ? -1 : approved.indexOf(key);

            if (index < 0)
            {
                return false;
            }

            approved.splice(index, 1);

            return true;
        },
        memoryApproved: () => [...files],
    };
};
