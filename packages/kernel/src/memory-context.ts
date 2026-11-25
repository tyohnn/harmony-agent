import { channelOfSpace, composeMemory, frontmatterOf, indexWriter, isMemoryFile, MEMORY_INDEX, MEMORY_SHARE, memoryGuide, memoryPlaces, promptIndex, type Audience, type PlacedMemory, type MemoryPlace, type SpaceScope } from "@os-playground/agents";

import { rangeOfSession } from "./access";
import { readChannelFile, writeChannelFile } from "./channel-context";
import type { KernelConfig } from "./config";
import { driveFileHistory, listSpace, readDriveFile, type DriveCaller } from "./drive";
import { moveOldMemory } from "./memory-move";
import { errorText } from "./failure";

/**
 * 세션에 넣는 메모리(2026-11-06, 사람의 결정). 메모리는 드라이브 공간의 `memory/` 폴더이고, 커널이 턴 앞에 자리마다 `memory/MEMORY.md` 의 본문과
 * 다른 메모리 파일의 목록(경로 · name · description, 파일 줄의 meta)을 DB 에서 읽어 브리핑이나 시스템 프롬프트에 넣는다. 홈에 펼치지 않고
 * 클로드 코드의 자동 메모리도 쓰지 않는다(`docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md`).
 *
 * ⚠ **읽기는 그 세션의 자격으로 드라이브 API 를 호출한다.** 그 대화의 청중이 볼 수 없는 자리는 읽히지 않고 빠진다. 자리를 선택하는 것은 도메인의
 *    `memoryPlaces` 이고, 쓰기는 메모리 도구(`system-tools/memory.ts`)가 한다.
 * ⚠ **meta 칸이 빈 메모리 파일은 읽는 김에 채운다.** 드라이브 쓰기가 meta 를 적기 전에 있던 파일이다. 그 버전이 지금 버전일 때만 적는다.
 * ⚠ **지난 것은 처음 읽을 때 옮긴다.** 팀 · 프로젝트의 `MEMORY.md` 가 한 번도 없었으면 걷은 채널 요약(`.channel/요약.md`)을 옮기고, 에이전트 자리를 읽을 때
 *    옛 기억의 표(`os.memory`)를 그 고용한 에이전트의 공간들로 옮긴다(`memory-move.ts`). 옮긴 원본은 삭제하지 않는다.
 */
const LEGACY_SUMMARY = ".channel/요약.md";

/** 그 세션의 메모리 자리(프로젝트 · 에이전트)와 청중. `keepsIndex` 는 이 고용한 에이전트가 프로젝트의 MEMORY.md 를 고치는 코디네이터인지다. 세션이 없으면 `undefined` 다 */
export const sessionPlaces = async (sessionId: string, instanceId: string, config: KernelConfig): Promise<{ readonly audience: Audience; readonly places: ReadonlyArray<MemoryPlace>; readonly keepsIndex: boolean } | undefined> =>
{
    const range = await rangeOfSession(sessionId, config);

    if (range === undefined)
    {
        return undefined;
    }

    const places = memoryPlaces(range.audience, instanceId, range.roster);

    return { audience: range.audience, places, keepsIndex: places.some((place) => place.kind === "project" && indexWriter(place, range.roster, instanceId)) };
};

/** 프로젝트의 MEMORY.md 가 한 번도 없었으면 걷은 채널 요약을 옮긴다. 요약을 쓴 이를 그대로 적고 요약 파일은 둔다 */
const moveChannelSummary = async (place: MemoryPlace, config: KernelConfig): Promise<void> =>
{
    const channel = channelOfSpace(place.space);
    const space = channel === undefined ? undefined : await config.store.getSpace(config.tenantId, place.space);

    if (channel === undefined || space === undefined || (await config.store.driveFileVersions(config.tenantId, space.id, MEMORY_INDEX)).length > 0)
    {
        return;
    }

    const summary = await readChannelFile(channel, LEGACY_SUMMARY, config);

    if (summary !== undefined && summary.content.trim() !== "")
    {
        await writeChannelFile(channel, { path: MEMORY_INDEX, content: summary.content, baseVersion: 0 }, summary.author, config, new Date());
    }
};

/**
 * 자리 하나의 `memory/MEMORY.md` 가운데 세션에 실을 글. 없으면 `undefined` 다.
 *
 * ⚠ 지금 버전을 시스템(`system_actor`)이 적었으면 바깥에서 Higgs 에 쓴 것이라 싣지 않고, 이 서버로 쓴 마지막 버전을 싣는다. MEMORY.md 는 시스템 프롬프트에
 *    들어가므로 드라이브의 판정을 지나지 않은 글이 지시가 되지 않게 한다. 이 서버로 쓴 버전이 없거나 그 버전이 삭제면 싣지 않는다.
 */
export const memoryIndex = async (space: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<string | undefined> =>
{
    const current = await readDriveFile(space, MEMORY_INDEX, by, config);

    if (current === undefined || current.author.type !== "system_actor")
    {
        return current?.content ?? undefined;
    }

    const trusted = ((await driveFileHistory(space, MEMORY_INDEX, by, config)) ?? []).filter((version) => version.author.type !== "system_actor").at(-1);

    return trusted === undefined || trusted.operation === "deleted" ? undefined : (await readDriveFile(space, MEMORY_INDEX, by, config, trusted.version))?.content ?? undefined;
};

/** 자리 하나의 재료. 읽을 수 없는 자리는 빈 자리로 싣는다(쓰기 전의 자리와 같다) */
const placed = async (place: MemoryPlace, by: DriveCaller, config: KernelConfig, now: Date): Promise<PlacedMemory> =>
{
    if (place.kind === "project")
    {
        await moveChannelSummary(place, config).catch((error: unknown) => console.warn(`[kernel] 채널 요약을 메모리로 옮기지 못했어요: ${errorText(error)}`));
    }

    const entries = (await listSpace(place.space, by, config)) ?? [];
    const own = entries.filter((entry) => entry.shared === undefined);
    const index = own.some((entry) => entry.path === MEMORY_INDEX) ? await memoryIndex(place.space, by, config) : undefined;
    const files = await Promise.all(own.filter((entry) => isMemoryFile(entry.path)).map(async (entry) =>
    {
        if (entry.meta !== undefined)
        {
            return { path: entry.path, meta: entry.meta, updatedAt: entry.updatedAt };
        }

        const read = await readDriveFile(place.space, entry.path, by, config);
        const meta = read?.content === null || read === undefined ? {} : (frontmatterOf(read.content) ?? {});

        await config.store.setDriveFileMeta(config.tenantId, entry.spaceId, entry.path, entry.version, meta);

        return { path: entry.path, meta, updatedAt: entry.updatedAt };
    }));
    // ⚠ 프롬프트 인덱스의 차례로 싣는다(2026-11-06): 고정한 것이 먼저이고, 폐기 · 보관한 것은 빼며, 40개까지다
    const shown = promptIndex(files, now).shown.map((entry) => ({
        path: entry.path,
        ...(entry.meta?.name === undefined ? {} : { name: entry.meta.name }),
        ...(entry.meta?.description === undefined ? {} : { description: entry.meta.description }),
        ...(entry.status === "active" ? {} : { status: entry.status }),
    }));

    return { place, ...(index === undefined || index === null ? {} : { index }), files: shown };
};

/** 그 세션이 자리마다 읽은 메모리. 자리의 턴 그대로다 */
export const placedMemory = async (places: ReadonlyArray<MemoryPlace>, sessionId: string, instanceId: string, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<PlacedMemory>> =>
{
    await moveOldMemory(instanceId, config).catch((error: unknown) => console.warn(`[kernel] 옛 기억을 옮기지 못했어요(${instanceId}): ${errorText(error)}`));

    const by: DriveCaller = { type: "session_actor", sessionId };

    return Promise.all(places.map((place) => placed(place, by, config, now)));
};

/**
 * 시스템 프롬프트에 붙이는 메모리. 늘 안내(`memoryGuide`, 자동 메모리 안내를 대신한다)를 붙이고, 채널에 서지 않은 대화(DM · 고용한 에이전트의 실행)는 브리핑이
 * 없으므로 자리마다의 메모리도 여기에 싣는다. 채널의 대화는 메모리를 브리핑에 싣는다(`channel-briefing.ts`).
 */
export const memoryPrompt = async (sessionId: string, instanceId: string, config: KernelConfig): Promise<string | undefined> =>
{
    const found = await sessionPlaces(sessionId, instanceId, config);

    if (found === undefined)
    {
        return undefined;
    }

    const guide = memoryGuide(found.places, { keepsIndex: found.keepsIndex });

    if (found.audience.kind === "channel")
    {
        return guide;
    }

    const composed = composeMemory(await placedMemory(found.places, sessionId, instanceId, config), MEMORY_SHARE);

    return [guide, composed.text].filter((part) => part !== "").join("\n\n");
};
