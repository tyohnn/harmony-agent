import {
    afterFailure,
    CLAIM_TIMEOUT_MS,
    compileTargets,
    fileLines,
    isMemoryFile,
    MEMORY_INDEX,
    MEMORY_PROFILE,
    type CompileFile,
    type ExtractedFact,
    type MemoryCapture,
    type MemoryPlace,
} from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { listSpace, readDriveFile, type DriveCaller } from "./drive";
import { fullRoster } from "./drive-access";
import { readSpaceFile, textOf } from "./drive-bytes";
import { errorText } from "./failure";
import { writeFacts } from "./memory-compile-write";
import type { CompileOutcome, CompilePlace, Compiler, ReadPlace } from "./memory-compiler";

export type { CompileOutcome, CompilePlace, Compiler, ExtractInput, RewriteInput } from "./memory-compiler";

/**
 * 백그라운드 정리기(compile, 2026-11-06, Living Brain 의 compile, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`).
 * 시계(`scheduler.ts`)가 조직마다 부르고, 기다리는 날것을 몇 개씩 잡아 정리한다.
 *
 * 1. 날것의 청중이 덮는 자리를 고른다(도메인의 `compileTargets`). 쓸 자리가 없으면 정리할 것이 없다.
 * 2. 자리마다 PROFILE.md(늘 지킬 지시) · MEMORY.md · 메모리 파일의 목록을 읽어 모델에 사실을 뽑게 한다(`Compiler.extract`).
 * 3. 사실을 파일마다 모으고(`planFacts`: 쓸 수 없는 자리는 버리고, 가장 가까운 파일을 고르거나 새 파일을 만든다), 파일마다 모델이 기존 내용을 지키며
 *    고쳐 쓴다(`Compiler.rewrite`). 맞지 않는 주장이 있으면 고치지 않고 충돌로 남긴다(`memory-contest.ts`).
 * 4. 쓰기는 드라이브 API 를 지난다. 쓴 이는 정리기(`compiler_actor`)이고 그 날것의 번호를 적어 판마다 출처를 따라간다.
 *
 * ⚠ **모델은 포트(`Compiler`) 뒤에 있다.** 실물은 Haiku 5.5(`compiler-anthropic.ts`)이고 테스트는 가짜를 넣는다. 실물 모드가 아니면 시계가 부르지 않는다.
 * ⚠ **한 날것은 한 번만 잡힌다**(장부의 `claimCaptures`). 실패하면 세 번까지 다시 기다리고 그다음은 실패로 둔다(`afterFailure`).
 * ⚠ 새 파일을 만들면 DM 의 MEMORY.md 에 `[[이름]]` 한 줄을 더한다. 팀 · 프로젝트의 MEMORY.md 는 코디네이터의 자리라 손대지 않는다.
 * ⚠ **에이전트 공간은 정리기가 읽지도 쓰지도 않는다**(2026-11-08). 모델에 보이는 자리는 팀 · 프로젝트 · DM 뿐이다.
 */

/** 자리 하나의 재료. 정리기의 자격으로 드라이브 API 를 부른다 */
const readPlace = async (place: MemoryPlace, by: DriveCaller, config: KernelConfig): Promise<{ readonly view: CompilePlace; readonly files: ReadonlyArray<CompileFile> }> =>
{
    const entries = ((await listSpace(place.space, by, config)) ?? []).filter((entry) => entry.shared === undefined);
    const files = entries.filter((entry) => isMemoryFile(entry.path) && entry.meta?.status !== "deprecated" && entry.meta?.status !== "archived").map((entry): CompileFile => ({ path: entry.path, ...(entry.meta === undefined ? {} : { meta: entry.meta }) }));
    const read = async (path: string): Promise<string | undefined> => (entries.some((entry) => entry.path === path) ? (await readDriveFile(place.space, path, by, config))?.content ?? undefined : undefined);
    const [profile, index] = await Promise.all([read(MEMORY_PROFILE), read(MEMORY_INDEX)]);

    return {
        view: { root: place.root, kind: place.kind, ...(profile === undefined ? {} : { profile }), ...(index === undefined ? {} : { index }), files: fileLines(place, files) },
        files: [...files, ...(index === undefined ? [] : [{ path: MEMORY_INDEX }])],
    };
};

/** 파일의 날것이면 그 판의 글. 글이 아니거나 없으면 `undefined` 다 */
const uploadText = async (capture: MemoryCapture, config: KernelConfig): Promise<string | undefined> =>
{
    if (capture.source.type !== "file")
    {
        return capture.text;
    }

    const space = await config.store.getSpace(config.tenantId, capture.source.space);
    const read = space === undefined ? undefined : await readSpaceFile(space.id, capture.source.path, config, capture.source.version);
    const text = read === undefined ? null : textOf(read);

    return text === null ? undefined : `파일 ${capture.source.path}(판 ${capture.source.version}):\n\n${text.slice(0, 12_000)}`;
};

/** 정리할 날것 하나: 쓸 자리와 정리할 글. 쓸 자리나 글이 없으면 `undefined` 다 */
interface Prepared
{
    readonly capture: MemoryCapture;
    readonly targets: ReadonlyArray<MemoryPlace>;
    readonly text: string;
}

const prepare = async (capture: MemoryCapture, config: KernelConfig): Promise<Prepared | undefined> =>
{
    const roster = await fullRoster(config);
    const targets = compileTargets(capture, roster);
    const text = targets.length === 0 ? undefined : await uploadText(capture, config);

    return targets.length === 0 || text === undefined || text.trim() === "" ? undefined : { capture, targets, text };
};

/** 정리기의 자격. 첫 날것의 배포와 청중으로 부르고, 함께 모은 날것은 판의 출처로 덧붙인다 */
const compilerOf = (first: MemoryCapture, also: ReadonlyArray<string> = []): DriveCaller =>
    ({ type: "compiler_actor", captureId: first.id, ...(also.length === 0 ? {} : { alsoCaptureIds: also }), compiler: { audience: first.audience, ...(first.instanceId === undefined ? {} : { instanceId: first.instanceId }) } });


const readPlaces = async (targets: ReadonlyArray<MemoryPlace>, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<ReadPlace>> =>
    Promise.all(targets.map(async (place) => ({ place, ...(await readPlace(place, by, config)) })));

/** 날것 하나의 사실. 모델이 낸 사실은 보인 자리의 것만 받는다. 모델이 다른 자리(에이전트 공간 포함)를 골라도 버린다 */
const extractFacts = async (prepared: Prepared, read: ReadonlyArray<ReadPlace>, compiler: Compiler): Promise<ReadonlyArray<ExtractedFact>> =>
{
    const roots = new Set(read.map((each) => each.place.root));

    return (await compiler.extract({ kind: prepared.capture.kind, text: prepared.text, places: read.map((each) => each.view) })).filter((fact) => roots.has(fact.place.replace(/\/+$/u, "")));
};

/** 날것 하나를 정리한다. 쓴 파일과 충돌로 남긴 파일의 메모리 경로를 돌려준다. 다시 해 볼 일이면 던진다 */
export const compileCapture = async (capture: MemoryCapture, compiler: Compiler, config: KernelConfig, now: Date = new Date()): Promise<CompileOutcome> =>
{
    const prepared = await prepare(capture, config);

    if (prepared === undefined)
    {
        return { written: [], contested: [] };
    }

    const by = compilerOf(capture);
    const read = await readPlaces(prepared.targets, by, config);

    return writeFacts((await extractFacts(prepared, read, compiler)).map((fact) => ({ fact, captureId: capture.id })), read, prepared.targets, compiler, by, config, now);
};

/**
 * 함께 정리할 묶음의 열쇠. 같은 배포 · 같은 청중이고 쓸 공간이 같은 날것은 한 묶음이다.
 * ⚠ 뿌리(`root`)만으로 묶지 않는다. DM 의 뿌리는 사람과 상관없이 `/memories/dm` 이라 두 사람의 날것이 한 묶음이 되면 남의 DM 메모리에 쓴다(12b)
 */
const groupKey = (prepared: Prepared): string =>
    JSON.stringify([prepared.capture.instanceId ?? "", prepared.capture.audience, prepared.targets.map((place) => JSON.stringify([place.root, place.space])).sort()]);

/** 시계 한 번에 한 조직에서 잡는 날것의 수 */
export const COMPILE_BATCH = 4;

/**
 * 기다리는 날것을 잡아 정리한다. 정리한 수를 돌려준다. 실패한 날것은 다시 기다리게 하거나 실패로 둔다.
 *
 * ⚠ 같은 묶음(`groupKey`)의 날것은 사실을 날것마다 뽑되 파일마다 한 번에 쓴다(2026-11-12). 뽑기가 실패한 날것만 실패로 두고, 쓰기가 실패하면 그 묶음에서
 *    사실을 낸 날것이 모두 실패로 간다(다시 잡히면 함께 다시 쓴다).
 */
export const compileMemories = async (config: KernelConfig, compiler: Compiler, now: Date = new Date(), limit: number = COMPILE_BATCH): Promise<number> =>
{
    const claimed = await config.store.claimCaptures(config.tenantId, { limit, now: now.toISOString(), staleBefore: new Date(now.getTime() - CLAIM_TIMEOUT_MS).toISOString() });
    const groups = new Map<string, Array<Prepared>>();
    let compiled = 0;

    const settle = async (capture: MemoryCapture, error?: unknown): Promise<void> =>
    {
        const claimedAt = capture.claimedAt ?? now.toISOString();

        if (error === undefined)
        {
            await config.store.settleCapture(config.tenantId, capture.id, { claimedAt, status: "completed", now: new Date().toISOString() });
            compiled += 1;

            return;
        }

        const message = errorText(error);

        console.warn(`[kernel] 메모리의 날것을 정리하지 못했어요(${capture.id}, ${capture.attempts}번째): ${message}`);
        await config.store.settleCapture(config.tenantId, capture.id, { claimedAt, status: afterFailure(capture.attempts), now: new Date().toISOString(), error: message.slice(0, 500) });
    };

    // ⚠ `settle` 는 `try` 밖에서 부른다. 장부에 적다가 던져도 이미 끝냄으로 적은 날것을 실패로 다시 적지 않게
    for (const capture of claimed)
    {
        const prepared = await prepare(capture, config).then((value) => ({ value }), (error: unknown) => ({ error }));

        if ("error" in prepared || prepared.value === undefined)
        {
            await settle(capture, "error" in prepared ? prepared.error : undefined);

            continue;
        }

        groups.set(groupKey(prepared.value), [...(groups.get(groupKey(prepared.value)) ?? []), prepared.value]);
    }

    for (const group of groups.values())
    {
        const [first] = group;

        if (first === undefined)
        {
            continue;
        }

        let read: ReadonlyArray<ReadPlace>;

        try
        {
            read = await readPlaces(first.targets, compilerOf(first.capture), config);
        }
        catch (error)
        {
            for (const each of group)
            {
                await settle(each.capture, error);
            }

            continue;
        }

        const extracted: Array<{ readonly prepared: Prepared; readonly facts: ReadonlyArray<ExtractedFact> }> = [];

        for (const prepared of group)
        {
            try
            {
                extracted.push({ prepared, facts: await extractFacts(prepared, read, compiler) });
            }
            catch (error)
            {
                await settle(prepared.capture, error);
            }
        }

        const sources = extracted.filter((each) => each.facts.length > 0).map((each) => each.prepared.capture);
        const [lead, ...also] = sources;

        const failure = lead === undefined
            ? undefined
            : await writeFacts(extracted.flatMap((each) => each.facts.map((fact) => ({ fact, captureId: each.prepared.capture.id }))), read, first.targets, compiler, compilerOf(lead, also.map((capture) => capture.id)), config, now).then(() => undefined, (error: unknown) => ({ error }));

        for (const each of extracted)
        {
            await settle(each.prepared.capture, failure?.error);
        }
    }

    return compiled;
};
