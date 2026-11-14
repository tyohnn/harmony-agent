import { compareRuns, gradeCase, readEvalCase, reviewCases, runSummary, type CaseChange, type EvalCase, type EvalResult, type EvalRun, type EvalSource } from "@os-playground/apps";

import type { KernelConfig } from "./config";
import type { CaseRunner } from "./eval-runners";
import { ownBundle } from "./own-bundle";

/**
 * 콘솔의 평가(7d-4). 앱마다 평가 세트(케이스)를 두고, 버전 하나에 돌려 지난 실행과 견준다.
 *
 * ⚠ 모두 제 묶음에서만 한다(`ownBundle`). 남의 앱 번호는 없는 것이다.
 * ⚠ 실행은 요청 하나 안에서 케이스를 차례로 실행한다. 실행되는 중으로 먼저 적고 끝나면 결과와 함께 다시 적는다. 실물 실행기는 케이스마다 모델을
 *    호출하므로 v0 은 케이스를 `RUN_LIMIT` 개까지만 받는다.
 * ⚠ 같은 말의 케이스는 두 번 담지 않는다(제출에서 가져오기 · 대화에서 담기).
 */
export const RUN_LIMIT = 30;

export interface EvalRunView extends EvalRun
{
    readonly summary: ReturnType<typeof runSummary>;
    /** 같은 묶음의 바로 앞 실행과 견준 케이스마다의 바뀜 */
    readonly changes: Readonly<Record<string, CaseChange>>;
    readonly versionLabel: string;
}

export interface EvalSet
{
    readonly appId: string;
    readonly cases: ReadonlyArray<EvalCase>;
    readonly runs: ReadonlyArray<EvalRunView>;
    readonly versions: ReadonlyArray<{ readonly id: string; readonly version: string }>;
}

export const evalSet = async (appId: string, config: KernelConfig): Promise<EvalSet | undefined> =>
{
    const bundle = await ownBundle(appId, config);

    if (bundle === undefined)
    {
        return undefined;
    }

    const [cases, runs, versions] = await Promise.all([config.store.listEvalCases(bundle.id), config.store.listEvalRuns(bundle.id), config.store.listVersions(bundle.id)]);
    const labelOf = (versionId: string): string => versions.find((version) => version.id === versionId)?.read.version ?? versionId.slice(0, 8);

    return {
        appId,
        cases,
        runs: runs.slice(0, 10).map((run, index) => ({ ...run, summary: runSummary(run), changes: compareRuns(run, runs[index + 1]), versionLabel: labelOf(run.versionId) })),
        versions: versions.map((version) => ({ id: version.id, version: version.read.version })),
    };
};

export type CaseAdd = { readonly ok: true; readonly evalCase: EvalCase } | { readonly ok: false; readonly status: 400 | 404 | 409; readonly reason: string };

/** 손으로 적거나 공유된 대화에서 선택한 케이스를 담는다 */
export const addEvalCase = async (appId: string, input: unknown, source: Exclude<EvalSource, "review">, config: KernelConfig, now: Date = new Date()): Promise<CaseAdd> =>
{
    const bundle = await ownBundle(appId, config);

    if (bundle === undefined)
    {
        return { ok: false, status: 404, reason: "내 앱에서 찾지 못했어요." };
    }

    const read = readEvalCase(input);

    if (!read.ok)
    {
        return { ok: false, status: 400, reason: read.reason };
    }

    const existing = await config.store.listEvalCases(bundle.id);

    if (existing.some((row) => row.prompt === read.value.prompt && row.kind === read.value.kind))
    {
        return { ok: false, status: 409, reason: "같은 말의 케이스가 이미 있어요." };
    }

    return { ok: true, evalCase: await config.store.saveEvalCase({ id: crypto.randomUUID(), bundleId: bundle.id, ...read.value, source, now: now.toISOString() }) };
};

/** 가장 최근 제출의 테스트 케이스(성공 5 · 실패 3)를 담는다. 이미 있는 말은 건너뛰고, 담은 수를 돌려준다 */
export const importReviewCases = async (appId: string, config: KernelConfig, now: Date = new Date()): Promise<number | undefined> =>
{
    const bundle = await ownBundle(appId, config);

    if (bundle === undefined)
    {
        return undefined;
    }

    const [submissions, existing] = await Promise.all([config.store.listSubmissions({ bundleId: bundle.id }), config.store.listEvalCases(bundle.id)]);
    const latest = submissions[0];

    if (latest === undefined)
    {
        return 0;
    }

    const seen = new Set(existing.map((row) => `${row.kind}\u0000${row.prompt}`));
    const fresh = reviewCases(latest.review).filter((row) => row.prompt !== "" && !seen.has(`${row.kind}\u0000${row.prompt}`));

    for (const [index, row] of fresh.entries())
    {
        await config.store.saveEvalCase({ id: crypto.randomUUID(), bundleId: bundle.id, ...row, source: "review", now: new Date(now.getTime() + index).toISOString() });
    }

    return fresh.length;
};

export const removeEvalCase = async (appId: string, caseId: string, config: KernelConfig): Promise<boolean> =>
{
    const bundle = await ownBundle(appId, config);

    return bundle === undefined ? false : config.store.deleteEvalCase(bundle.id, caseId);
};

export type RunStart = { readonly ok: true; readonly run: EvalRun } | { readonly ok: false; readonly status: 400 | 404 | 409; readonly reason: string };

/** 평가 세트를 버전 하나에 실행한다. 실행기가 없으면(재생 모드) 409 다 */
export const runEval = async (appId: string, versionId: string, runner: CaseRunner | undefined, config: KernelConfig, now: () => Date = () => new Date()): Promise<RunStart> =>
{
    const bundle = await ownBundle(appId, config);
    const version = bundle === undefined ? undefined : await config.store.getVersion(versionId);

    if (bundle === undefined || version === undefined || version.bundleId !== bundle.id)
    {
        return { ok: false, status: 404, reason: "내 앱의 버전에서 찾지 못했어요." };
    }

    if (runner === undefined)
    {
        return { ok: false, status: 409, reason: "평가는 실물 모드(KERNEL_MODE=real)에서 돌려요. 지금은 녹화를 재생하는 중이에요." };
    }

    const cases = await config.store.listEvalCases(bundle.id);

    if (cases.length === 0)
    {
        return { ok: false, status: 400, reason: "평가 케이스를 먼저 담아 주세요." };
    }

    if (cases.length > RUN_LIMIT)
    {
        return { ok: false, status: 400, reason: `평가 케이스는 한 번에 ${RUN_LIMIT}개까지 돌려요.` };
    }

    const started: EvalRun = { id: crypto.randomUUID(), bundleId: bundle.id, versionId, runner: runner.kind, status: "running", startedAt: now().toISOString(), results: [] };

    await config.store.saveEvalRun(started);

    const results: Array<EvalResult> = [];

    for (const evalCase of cases)
    {
        const outcome = await runner.run(evalCase, version);

        results.push({ caseId: evalCase.id, ...gradeCase(evalCase, outcome), outcome });
    }

    return { ok: true, run: await config.store.saveEvalRun({ ...started, status: "done", finishedAt: now().toISOString(), results }) };
};
