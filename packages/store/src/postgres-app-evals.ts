import type { EvalCase, EvalKind, EvalResult, EvalRun, EvalSource } from "@os-playground/apps";
import type { MarketplaceStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 평가 케이스와 평가 실행(7d-4, `20261106000600`). 전역 표라 tenant_id 로 좁히지 않는다. 누구의 묶음인지는 커널이 판정한다.
 *
 * ⚠ 차례는 메모리 장부와 같다. 같은 때면 번호를 바이트 차례(C)로 세운다.
 */
type Methods = "saveEvalCase" | "listEvalCases" | "deleteEvalCase" | "saveEvalRun" | "getEvalRun" | "listEvalRuns";

interface CaseRow
{
    id: string;
    bundle_id: string;
    kind: EvalKind;
    prompt: string;
    expectation: string;
    expect_tools: Array<string>;
    source: EvalSource;
    created_at: Date;
}

interface RunRow
{
    id: string;
    bundle_id: string;
    version_id: string;
    runner: EvalRun["runner"];
    status: EvalRun["status"];
    started_at: Date;
    finished_at: Date | null;
    results: Array<EvalResult>;
}

const toCase = (row: CaseRow): EvalCase => ({
    id: row.id,
    bundleId: row.bundle_id,
    kind: row.kind,
    prompt: row.prompt,
    expectation: row.expectation,
    expectTools: row.expect_tools,
    source: row.source,
    createdAt: iso(row.created_at),
});

const toRun = (row: RunRow): EvalRun => ({
    id: row.id,
    bundleId: row.bundle_id,
    versionId: row.version_id,
    runner: row.runner,
    status: row.status,
    startedAt: iso(row.started_at),
    ...(row.finished_at === null ? {} : { finishedAt: iso(row.finished_at) }),
    results: row.results,
});

export const postgresAppEvals = ({ rows }: Database): Pick<MarketplaceStore, Methods> => ({
    saveEvalCase: async (evalCase) =>
    {
        const [row] = await rows<CaseRow>(
            `insert into market.app_eval_case (id, bundle_id, kind, prompt, expectation, expect_tools, source, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8)
             on conflict (id) do update set kind = excluded.kind, prompt = excluded.prompt, expectation = excluded.expectation,
                 expect_tools = excluded.expect_tools, source = excluded.source
             returning *`,
            [evalCase.id, evalCase.bundleId, evalCase.kind, evalCase.prompt, evalCase.expectation, JSON.stringify(evalCase.expectTools), evalCase.source, evalCase.now],
        );

        if (row === undefined)
        {
            throw new Error("평가 케이스를 적지 못했어요.");
        }

        return toCase(row);
    },
    listEvalCases: async (bundleId) =>
        (await rows<CaseRow>("select * from market.app_eval_case where bundle_id = $1 order by created_at, id::text collate \"C\"", [bundleId])).map(toCase),
    deleteEvalCase: async (bundleId, id) =>
        (await rows<{ id: string }>("delete from market.app_eval_case where bundle_id = $1 and id = $2 returning id", [bundleId, id])).length > 0,
    saveEvalRun: async (run) =>
    {
        const [row] = await rows<RunRow>(
            `insert into market.app_eval_run (id, bundle_id, version_id, runner, status, started_at, finished_at, results) values ($1, $2, $3, $4, $5, $6, $7, $8)
             on conflict (id) do update set status = excluded.status, finished_at = excluded.finished_at, results = excluded.results
             returning *`,
            [run.id, run.bundleId, run.versionId, run.runner, run.status, run.startedAt, run.finishedAt ?? null, JSON.stringify(run.results)],
        );

        if (row === undefined)
        {
            throw new Error("평가 실행을 적지 못했어요.");
        }

        return toRun(row);
    },
    getEvalRun: async (id) =>
    {
        const [row] = await rows<RunRow>("select * from market.app_eval_run where id = $1", [id]);

        return row === undefined ? undefined : toRun(row);
    },
    listEvalRuns: async (bundleId) =>
        (await rows<RunRow>("select * from market.app_eval_run where bundle_id = $1 order by started_at desc, id::text collate \"C\"", [bundleId])).map(toRun),
});
