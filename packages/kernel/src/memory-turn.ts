import { composeMemoryChanges, isMemoryFile, MEMORY_INDEX, memoryChanges, memorySnapshotOf, toolPathOf, type CurrentMemoryFile, type SessionPlace } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import type { KernelConfig } from "./config";
import { listSpace, readDriveFile, type DriveCaller } from "./drive";
import { memoryPrompt, sessionPlaces } from "./memory-context";

/**
 * 턴의 메모리(2026-11-17, `docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md` 의 「브리핑과 프롬프트 캐시」).
 * 규칙은 도메인의 `memory-snapshot.ts` 가 갖고, 여기서는 그 세션의 자격으로 메모리를 읽어 넘기고 이벤트를 낸다.
 *
 * - **고정**: 세션의 첫 턴(그리고 압축 뒤 첫 턴)에 시스템 프롬프트의 메모리(`memoryPrompt`: 안내, 채널에 서지 않은 대화는 자리마다의 메모리까지)를
 *   짓고, 그때 읽은 파일의 버전과 함께 `memory.loaded`(`fixed`)로 남긴다. 다음 턴은 이 글을 그대로 시스템 프롬프트에 붙인다.
 * - **바뀐 메모리**: 다음 턴마다 지금의 버전을 아는 버전(고정 + 실은 바뀜)과 견주어, 바뀐 파일을 그 턴 입력 앞에 붙일 글로 짓고
 *   `memory.loaded`(`changed`)로 남긴다. 브리핑처럼 모델 입력 앞에 붙고 사람의 메시지(`user.said`)는 그대로라 재생도 같은 말로 차례를 맞춘다.
 *
 * ⚠ **고정한 것은 세션의 이벤트에 둔다.** 서버가 여럿이거나 다시 떠도 다음 턴이 이벤트만 접어 같은 글을 되찾는다. 이벤트를 고른 까닭은
 *    `memory.loaded` 의 설명(`@os-playground/session` 의 `events.ts`)에 있다.
 * ⚠ 버전은 글을 짓기 전에 읽는다. 그 사이에 바뀐 파일은 다음 턴에 한 번 더 실릴 뿐 빠지지 않는다.
 * ⚠ 채널의 대화는 메모리 본문을 브리핑에 싣는다(`channel-briefing.ts`). 그래도 아는 버전은 여기서 고정해 그 뒤 바뀐 것을 같은 길로 싣는다.
 */
export interface TurnMemoryInput
{
    readonly sessionId: string;
    readonly instanceId: string;
    /** 그 턴의 사람의 메시지까지 쌓인 세션의 이벤트 */
    readonly events: ReadonlyArray<SessionEvent>;
    /** 바뀐 메모리를 실을 턴인가. 이어 가는 조각(`carry`)은 거짓이다 */
    readonly announce: boolean;
}

export interface TurnMemory
{
    /** 시스템 프롬프트에 붙일 메모리의 글. 세션이 없으면 없다 */
    readonly system?: string;
    /** 그 턴 입력 앞에 붙일 「바뀐 메모리」. 바뀐 것이 없으면 없다 */
    readonly changes?: string;
}

/** 자리마다 지금의 MEMORY.md 와 메모리 파일의 버전. 경로는 메모리 도구의 경로다 */
const currentMemory = async (places: ReadonlyArray<SessionPlace>, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<CurrentMemoryFile>> =>
    (await Promise.all(places.map(async (place) =>
        ((await listSpace(place.space, by, config)) ?? [])
            .filter((entry) => entry.shared === undefined && (entry.path === MEMORY_INDEX || isMemoryFile(entry.path)))
            .map((entry): CurrentMemoryFile => ({
                path: toolPathOf(place, entry.path),
                version: entry.version,
                ...(entry.meta?.name === undefined ? {} : { name: entry.meta.name }),
                ...(entry.meta?.description === undefined ? {} : { description: entry.meta.description }),
            }))))).flat();

/** 그 턴의 메모리. 고정할 차례면 고정하고, 아니면 고정한 글과 그 뒤 바뀐 메모리를 돌려준다. 낸 이벤트는 `emit` 으로 넘긴다 */
export const turnMemory = async (input: TurnMemoryInput, config: KernelConfig, emit: (event: SessionEvent) => void): Promise<TurnMemory> =>
{
    const found = await sessionPlaces(input.sessionId, input.instanceId, config);

    if (found === undefined)
    {
        return {};
    }

    const by: DriveCaller = { type: "session_actor", sessionId: input.sessionId };
    const snapshot = memorySnapshotOf(input.events);

    if (snapshot === undefined)
    {
        const files = await currentMemory(found.places, by, config);
        const system = (await memoryPrompt(input.sessionId, input.instanceId, config)) ?? "";

        emit({ kind: "memory.loaded", mode: "fixed", text: system, files: files.map((file) => ({ path: file.path, version: file.version })) });

        return { system };
    }

    const changes = input.announce ? memoryChanges(snapshot.files, await currentMemory(found.places, by, config)) : [];

    if (changes.length === 0)
    {
        return { system: snapshot.text };
    }

    // ⚠ MEMORY.md 는 늘 대화에 실리는 핵심이라 새 글을 함께 싣는다. 다른 파일은 경로 · 이름 · 설명만 싣는다
    const indexes = new Map(await Promise.all(changes.filter((change) => change.kind !== "removed" && change.path.endsWith("/MEMORY.md")).map(async (change): Promise<[string, string]> =>
    {
        const place = found.places.find((each) => change.path.startsWith(`${each.root}/`));
        const read = place === undefined ? undefined : await readDriveFile(place.space, MEMORY_INDEX, by, config);

        return [change.path, read?.content ?? ""];
    })));
    const text = composeMemoryChanges(changes, indexes);

    emit({ kind: "memory.loaded", mode: "changed", text, files: changes.map((change) => ({ path: change.path, version: change.kind === "removed" ? 0 : change.version })) });

    return { system: snapshot.text, changes: text };
};
