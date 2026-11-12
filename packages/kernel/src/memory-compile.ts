import {
    afterFailure,
    CLAIM_TIMEOUT_MS,
    compileTargets,
    dropDuplicateFacts,
    fileLines,
    finishedContent,
    isMemoryFile,
    MEMORY_INDEX,
    MEMORY_PROFILE,
    memoryLinks,
    namedPlan,
    planFacts,
    toolPathOf,
    type CaptureKind,
    type CompileFile,
    type ExtractedFact,
    type FilePlan,
    type MemoryCapture,
    type MemoryPlace,
    type MemoryType,
    type Rewritten,
} from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { listSpace, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { fullRoster } from "./drive-access";
import { readSpaceFile, textOf } from "./drive-bytes";
import { markContested } from "./memory-contest";
import { errorText } from "./failure";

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

/** 자리 하나를 모델에 보이는 것 */
export interface CompilePlace
{
    readonly root: string;
    readonly kind: MemoryPlace["kind"];
    /** 그 자리의 PROFILE.md. 없으면 비운다 */
    readonly profile?: string;
    /** 그 자리의 MEMORY.md */
    readonly index?: string;
    /** 메모리 파일의 줄(경로 · 이름 · 설명 · type) */
    readonly files: ReadonlyArray<string>;
}

export interface ExtractInput
{
    readonly kind: CaptureKind;
    readonly text: string;
    readonly places: ReadonlyArray<CompilePlace>;
}

export interface RewriteInput
{
    readonly place: CompilePlace;
    /** 메모리 도구의 경로 */
    readonly path: string;
    readonly name: string;
    readonly description: string;
    readonly type: MemoryType;
    /** 지금 파일의 글. 새 파일이면 없다 */
    readonly current?: string;
    readonly claims: ReadonlyArray<string>;
    /** 거짓이면 새 파일의 이름 · 설명이 임시 값이라, 모델이 frontmatter 에 이름과 설명을 지어 적는다(2026-11-12) */
    readonly named: boolean;
}

/** 정리기의 모델. 사실을 뽑고, 파일 하나를 고쳐 쓴다 */
export interface Compiler
{
    extract(input: ExtractInput): Promise<ReadonlyArray<ExtractedFact>>;
    rewrite(input: RewriteInput): Promise<Rewritten>;
}

export interface CompileOutcome
{
    readonly written: ReadonlyArray<string>;
    readonly contested: ReadonlyArray<string>;
}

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

/** 새로 쓴 파일을 MEMORY.md 에 잇는 줄. 이미 가리키는 이름은 빼고, 글 끝에 붙인 글을 돌려준다. 붙일 줄이 없으면 `undefined` 다 */
const withLinks = (text: string, fresh: ReadonlyArray<FilePlan>): string | undefined =>
{
    const linked = memoryLinks(text);
    const lines = fresh.filter((plan) => !linked.includes(plan.name)).map((plan) => `- [[${plan.name}]]: ${plan.description}`);

    return lines.length === 0 ? undefined : `${text.replace(/\s*$/, "")}${text.trim() === "" ? "" : "\n"}${lines.join("\n")}\n`;
};

/**
 * 새 파일을 DM 의 MEMORY.md 에 한 줄로 잇는다. 이미 가리키면 둔다. 이번에 MEMORY.md 를 고쳐 쓴 계획이 있으면 그 판에 함께 실었으므로 따로 쓰지 않는다
 * (2026-11-12, 실물 시험의 ⑤: 한 번에 MEMORY.md 의 판이 둘 오르지 않게)
 */
const linkIndex = async (place: MemoryPlace, fresh: ReadonlyArray<FilePlan>, by: DriveCaller, config: KernelConfig, now: Date): Promise<void> =>
{
    // ⚠ 팀 · 프로젝트의 MEMORY.md 에는 잇지 않는다. 그 채널의 코디네이터가 고치는 자리다. (에이전트 공간은 정리기가 아예 쓰지 않는다)
    if (place.kind !== "dm" || fresh.length === 0)
    {
        return;
    }

    const current = await readDriveFile(place.space, MEMORY_INDEX, by, config);
    const content = withLinks(current?.content ?? "", fresh);

    if (content !== undefined)
    {
        await writeDriveFile(place.space, { path: MEMORY_INDEX, content, baseVersion: current?.version ?? 0 }, by, config, now);
    }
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

type ReadPlace = { readonly place: MemoryPlace; readonly view: CompilePlace; readonly files: ReadonlyArray<CompileFile> };

const readPlaces = async (targets: ReadonlyArray<MemoryPlace>, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<ReadPlace>> =>
    Promise.all(targets.map(async (place) => ({ place, ...(await readPlace(place, by, config)) })));

/** 날것 하나의 사실. 모델이 낸 사실은 보인 자리의 것만 받는다. 모델이 다른 자리(에이전트 공간 포함)를 골라도 버린다 */
const extractFacts = async (prepared: Prepared, read: ReadonlyArray<ReadPlace>, compiler: Compiler): Promise<ReadonlyArray<ExtractedFact>> =>
{
    const roots = new Set(read.map((each) => each.place.root));

    return (await compiler.extract({ kind: prepared.capture.kind, text: prepared.text, places: read.map((each) => each.view) })).filter((fact) => roots.has(fact.place.replace(/\/+$/u, "")));
};

/** 고쳐 쓴 것 하나. 충돌이면 표시만 하고, 아니면 쓸 글과 (이름을 지었으면 바뀐) 계획이다 */
type Drafted =
    | { readonly kind: "write"; readonly plan: FilePlan; readonly content: string; readonly baseVersion: number }
    | { readonly kind: "contested"; readonly path: string }
    | { readonly kind: "skip" };

/**
 * 모은 사실을 파일마다 한 번씩 고쳐 써서 판 하나로 쓴다(2026-11-12, 실물 시험의 ⑤). 시계 한 번에 같은 자리로 간 날것들의 사실을 함께 계획하므로, 한 파일의
 * 판은 사실마다가 아니라 한 번 오른다. DM 의 MEMORY.md 는 새 파일의 줄까지 실어 마지막에 한 번 쓴다.
 */
const writeFacts = async (facts: ReadonlyArray<ExtractedFact>, read: ReadonlyArray<ReadPlace>, targets: ReadonlyArray<MemoryPlace>, compiler: Compiler, by: DriveCaller, captureId: string, config: KernelConfig, now: Date): Promise<CompileOutcome> =>
{
    const plans = planFacts(dropDuplicateFacts(facts, new Map(read.flatMap((each) => (each.view.index === undefined ? [] : [[each.place.root, each.view.index] as const])))), targets, new Map(read.map((each) => [each.place.root, each.files])));
    const taken = new Map(read.map((each) => [each.place.root, new Set([...each.files.map((file) => file.path), ...plans.filter((plan) => plan.place.root === each.place.root).map((plan) => plan.path)])]));
    const written: Array<string> = [];
    const contested: Array<string> = [];
    const fresh: Array<FilePlan> = [];

    const draft = async (plan: FilePlan): Promise<Drafted> =>
    {
        const view = read.find((each) => each.place.root === plan.place.root)?.view;
        const current = await readDriveFile(plan.place.space, plan.path, by, config);

        if (view === undefined || (current !== undefined && current.content === null))
        {
            return { kind: "skip" };
        }

        const rewritten = await compiler.rewrite({ place: view, path: toolPathOf(plan.place, plan.path), name: plan.name, description: plan.description, type: plan.type, ...(current === undefined || current.content === null ? {} : { current: current.content }), claims: plan.claims, named: plan.named });
        const used = taken.get(plan.place.root) ?? new Set<string>();
        const settled = namedPlan(plan, rewritten.content, used);
        const content = finishedContent(settled, rewritten.content);

        used.delete(plan.path);
        used.add(settled.path);

        if (content === undefined)
        {
            return { kind: "skip" };
        }

        const clash = rewritten.contested?.[0];

        if (current !== undefined && clash !== undefined && plan.path !== MEMORY_INDEX)
        {
            const mark = await markContested(plan.place.space, plan.path, { version: current.version, claim: clash.claim, existing: clash.existing, proposal: content, captureId }, by, config, now);

            if (mark.kind === "conflict")
            {
                throw new Error(`정리하는 사이 ${toolPathOf(plan.place, plan.path)} 가 바뀌었어요`);
            }

            return mark.kind === "marked" ? { kind: "contested", path: toolPathOf(plan.place, plan.path) } : { kind: "skip" };
        }

        return { kind: "write", plan: settled, content, baseVersion: current?.version ?? 0 };
    };

    const put = async (plan: FilePlan, content: string, baseVersion: number): Promise<boolean> =>
    {
        const outcome = await writeDriveFile(plan.place.space, { path: plan.path, content, baseVersion }, by, config, now);

        if (outcome?.kind === "conflict")
        {
            throw new Error(`정리하는 사이 ${toolPathOf(plan.place, plan.path)} 가 바뀌었어요`);
        }

        if (outcome?.kind === "written")
        {
            written.push(toolPathOf(plan.place, plan.path));
        }

        return outcome?.kind === "written";
    };

    // ⚠ MEMORY.md 는 맨 뒤다. 새 파일의 이름이 정해진 뒤 그 줄까지 실어 한 번에 쓴다
    for (const plan of [...plans.filter((each) => each.path !== MEMORY_INDEX), ...plans.filter((each) => each.path === MEMORY_INDEX)])
    {
        const drafted = await draft(plan);

        if (drafted.kind === "contested")
        {
            contested.push(drafted.path);
        }

        if (drafted.kind !== "write")
        {
            continue;
        }

        const linked = drafted.plan.path === MEMORY_INDEX && drafted.plan.place.kind === "dm"
            ? withLinks(drafted.content, fresh.filter((each) => each.place.root === drafted.plan.place.root)) ?? drafted.content
            : drafted.content;

        if ((await put(drafted.plan, linked, drafted.baseVersion)) && !drafted.plan.existing && drafted.plan.path !== MEMORY_INDEX)
        {
            fresh.push(drafted.plan);
        }
    }

    for (const place of targets)
    {
        const indexWritten = written.includes(toolPathOf(place, MEMORY_INDEX));

        if (!indexWritten)
        {
            await linkIndex(place, fresh.filter((plan) => plan.place.root === place.root), by, config, now);
        }
    }

    return { written, contested };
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

    return writeFacts(await extractFacts(prepared, read, compiler), read, prepared.targets, compiler, by, capture.id, config, now);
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
            : await writeFacts(extracted.flatMap((each) => each.facts), read, first.targets, compiler, compilerOf(lead, also.map((capture) => capture.id)), lead.id, config, now).then(() => undefined, (error: unknown) => ({ error }));

        for (const each of extracted)
        {
            await settle(each.prepared.capture, failure?.error);
        }
    }

    return compiled;
};
