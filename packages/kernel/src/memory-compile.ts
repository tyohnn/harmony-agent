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
    needsApproval,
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
import { proposeWrite } from "./memory-approval";
import { markContested } from "./memory-contest";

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
 * ⚠ 새 파일을 만들면 DM 의 MEMORY.md 에 `[[이름]]` 한 줄을 더한다. 팀 · 프로젝트의 MEMORY.md 는 코디네이터의 자리이고, 에이전트의 MEMORY.md 는 모든 대화에 실리므로 손대지 않는다.
 * ⚠ 에이전트 자리의 사실은 따로 뽑는다. 다른 자리의 PROFILE.md 가 에이전트 자리에 쓸 것을 이끌지 못하게 한다.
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
    /** 에이전트 공간에 쓸 글을 제안으로 두고 소유자의 승인을 기다리는 파일의 메모리 경로 */
    readonly proposed: ReadonlyArray<string>;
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

/** 새 파일을 DM 의 MEMORY.md 에 한 줄로 잇는다. 이미 가리키면 두고, MEMORY.md 를 고친 계획이 있으면 그 판에 잇는다 */
const linkIndex = async (place: MemoryPlace, plans: ReadonlyArray<FilePlan>, by: DriveCaller, config: KernelConfig, now: Date): Promise<void> =>
{
    // ⚠ 에이전트의 MEMORY.md 에는 잇지 않는다(Vercel 보안 리뷰). 모델이 지은 이름 · 설명이 그 배포의 모든 대화에 실리기 때문이다. 에이전트 공간의 새 파일은 프롬프트 인덱스가 싣는다
    if (place.kind !== "dm")
    {
        return;
    }

    const fresh = plans.filter((plan) => plan.place.root === place.root && !plan.existing && plan.path !== MEMORY_INDEX);
    const current = await readDriveFile(place.space, MEMORY_INDEX, by, config);
    const text = current?.content ?? "";
    const linked = memoryLinks(text);
    const lines = fresh.filter((plan) => !linked.includes(plan.name)).map((plan) => `- [[${plan.name}]]: ${plan.description}`);

    if (lines.length === 0)
    {
        return;
    }

    await writeDriveFile(place.space, { path: MEMORY_INDEX, content: `${text.replace(/\s*$/, "")}${text.trim() === "" ? "" : "\n"}${lines.join("\n")}\n`, baseVersion: current?.version ?? 0 }, by, config, now);
};

/** 날것 하나를 정리한다. 쓴 파일과 충돌로 남긴 파일의 메모리 경로를 돌려준다. 다시 해 볼 일이면 던진다 */
export const compileCapture = async (capture: MemoryCapture, compiler: Compiler, config: KernelConfig, now: Date = new Date()): Promise<CompileOutcome> =>
{
    const roster = await fullRoster(config);
    const targets = compileTargets(capture, roster);
    const text = targets.length === 0 ? undefined : await uploadText(capture, config);

    if (targets.length === 0 || text === undefined || text.trim() === "")
    {
        return { written: [], contested: [], proposed: [] };
    }

    const by: DriveCaller = { type: "compiler_actor", captureId: capture.id, compiler: { audience: capture.audience, ...(capture.instanceId === undefined ? {} : { instanceId: capture.instanceId }) } };
    const read = await Promise.all(targets.map(async (place) => ({ place, ...(await readPlace(place, by, config)) })));
    // ⚠ 에이전트 자리는 따로 뽑는다(Vercel 보안 리뷰). 그 배포의 모든 대화에 실리는 자리라, 팀 · 프로젝트의 PROFILE.md(그 공간에 쓸 수 있는 사람이면 누구나 고친다)가
    //    같은 프롬프트에서 에이전트 자리에 쓸 것을 이끌지 못하게 한다. 묶음마다 그 묶음의 자리에 쓰는 사실만 받는다
    const groups = [read.filter((each) => each.place.kind !== "agent"), read.filter((each) => each.place.kind === "agent")].filter((group) => group.length > 0);
    const facts = (await Promise.all(groups.map(async (group) =>
    {
        const roots = new Set(group.map((each) => each.place.root));
        const found = await compiler.extract({ kind: capture.kind, text, places: group.map((each) => each.view) });

        return found.filter((fact) => roots.has(fact.place.replace(/\/+$/u, "")));
    }))).flat();
    const plans = planFacts(dropDuplicateFacts(facts, new Map(read.flatMap((each) => (each.view.index === undefined ? [] : [[each.place.root, each.view.index] as const])))), targets, new Map(read.map((each) => [each.place.root, each.files])));
    const written: Array<string> = [];
    const contested: Array<string> = [];
    const proposed: Array<string> = [];

    for (const plan of plans)
    {
        const view = read.find((each) => each.place.root === plan.place.root)?.view;
        const current = await readDriveFile(plan.place.space, plan.path, by, config);
        const path = toolPathOf(plan.place, plan.path);

        if (view === undefined || (current !== undefined && current.content === null))
        {
            continue;
        }

        const rewritten = await compiler.rewrite({ place: view, path, name: plan.name, description: plan.description, type: plan.type, ...(current === undefined || current.content === null ? {} : { current: current.content }), claims: plan.claims });
        const content = finishedContent(plan, rewritten.content);

        if (content === undefined)
        {
            continue;
        }

        // ⚠ 에이전트 공간에는 바로 쓰지 않는다. 쓸 글을 제안으로 두고 조직 소유자가 받아들이면 쓴다(충돌도 같은 길이다. 소유자가 제안과 지금 글을 견준다)
        if (needsApproval(plan.place))
        {
            const mark = await proposeWrite(plan.place.space, plan.path, { content, baseVersion: current?.version ?? 0, captureId: capture.id, name: plan.name }, by, config, now);

            if (mark.kind === "conflict")
            {
                throw new Error(`제안을 두는 사이 ${path} 가 바뀌었어요`);
            }

            if (mark.kind === "proposed")
            {
                proposed.push(path);
            }

            continue;
        }

        const clash = rewritten.contested?.[0];

        if (current !== undefined && clash !== undefined && plan.path !== MEMORY_INDEX)
        {
            const mark = await markContested(plan.place.space, plan.path, { version: current.version, claim: clash.claim, existing: clash.existing, proposal: content, captureId: capture.id }, by, config, now);

            if (mark.kind === "conflict")
            {
                throw new Error(`정리하는 사이 ${path} 가 바뀌었어요`);
            }

            if (mark.kind === "marked")
            {
                contested.push(path);
            }

            continue;
        }

        const outcome = await writeDriveFile(plan.place.space, { path: plan.path, content, baseVersion: current?.version ?? 0 }, by, config, now);

        if (outcome?.kind === "conflict")
        {
            throw new Error(`정리하는 사이 ${path} 가 바뀌었어요`);
        }

        if (outcome?.kind === "written")
        {
            written.push(path);
        }
    }

    for (const place of targets)
    {
        await linkIndex(place, plans.filter((plan) => written.includes(toolPathOf(plan.place, plan.path))), by, config, now);
    }

    return { written, contested, proposed };
};

/** 시계 한 번에 한 조직에서 잡는 날것의 수 */
export const COMPILE_BATCH = 4;

/** 기다리는 날것을 잡아 정리한다. 정리한 수를 돌려준다. 실패한 날것은 다시 기다리게 하거나 실패로 둔다 */
export const compileMemories = async (config: KernelConfig, compiler: Compiler, now: Date = new Date(), limit: number = COMPILE_BATCH): Promise<number> =>
{
    const claimed = await config.store.claimCaptures(config.tenantId, { limit, now: now.toISOString(), staleBefore: new Date(now.getTime() - CLAIM_TIMEOUT_MS).toISOString() });
    let compiled = 0;

    for (const capture of claimed)
    {
        const claimedAt = capture.claimedAt ?? now.toISOString();

        try
        {
            await compileCapture(capture, compiler, config, now);
            await config.store.settleCapture(config.tenantId, capture.id, { claimedAt, status: "completed", now: new Date().toISOString() });
            compiled += 1;
        }
        catch (error)
        {
            const message = error instanceof Error ? error.message : String(error);

            console.warn(`[kernel] 메모리의 날것을 정리하지 못했어요(${capture.id}, ${capture.attempts}번째): ${message}`);
            await config.store.settleCapture(config.tenantId, capture.id, { claimedAt, status: afterFailure(capture.attempts), now: new Date().toISOString(), error: message.slice(0, 500) });
        }
    }

    return compiled;
};
