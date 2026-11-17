#!/usr/bin/env node

/**
 * 데이터가 든 DB 에 이번 PR 의 마이그레이션을 미리 부어 보는 리허설이다. `pr:check` 의 「리허설」 칸이 이것을 호출하고,
 * 혼자 호출할 수도 있다.
 *
 *   node scripts/migration-rehearsal.mjs                 # 스냅샷이 낡았으면 새로 받고 리허설을 실행한다
 *   node scripts/migration-rehearsal.mjs --refresh       # 스냅샷을 새로 받는다
 *   node scripts/migration-rehearsal.mjs --keep          # 끝난 뒤 리허설 DB 를 삭제하지 않는다(손으로 들여다볼 때)
 *
 * 왜 있나. 마이그레이션을 `supabase start` 의 빈 DB 에서만 테스트하면, 마이그레이션 밖에서 생긴 뷰 · 행이 칸 삭제나 제약을 막는 일을
 * 반영 날에야 만난다. Supabase 브랜치는 데이터를 복사하지 않으므로 그 방법으로도 잡히지 않는다.
 *
 * 쓰려면 `pr-check.config.mjs` 의 `rehearsal` 에 원격 ref 를 적는다. 비어 있으면 pr:check 의 칸은 「이 저장소는 쓰지 않음」이다.
 *
 * 하는 일은 넷이다.
 *
 *   1. 스냅샷   원격 DB(`rehearsal.projectRef`)의 행을 표마다 받아 개인정보를 가린 뒤 저장소 밖(`~/.cache/os-playground-rehearsal`)에
 *              둔다. 클라우드 컨테이너는 5432 로 나가지 못하므로 pg_dump 대신 Management API 의 읽기 전용 SQL 창구로 받는다.
 *              받은 지 24시간이 지났거나 원격의 마이그레이션 DB 가 바뀌었으면 다시 받는다
 *   2. 바탕     로컬 스택의 Postgres 안에 시드 DB(`postgres`)와 다른 데이터베이스 `rehearsal` 을 세운다. Supabase 가 깔아 두는
 *              auth · storage 는 시드 DB 에서 모양만 가져오고, 원격의 DB 에 있는 마이그레이션을 차례로 붓고, 마이그레이션
 *              밖에서 원격에 생긴 표 · 뷰 · 함수(drift)를 모양만 세운 다음 가린 행을 붓는다
 *   3. 리허설   원격의 DB 에 없는 마이그레이션만 파일마다 한 트랜잭션으로 붓는다. 막히면 파일 · 줄 · 그 SQL 문 · 원인을 적는다
 *   4. 두 단계 삭제 규칙  이번 PR 의 마이그레이션이 칸을 삭제하거나 이름을 바꾸는데 직전 코드(base 브랜치)가 그 칸을 읽고
 *              있었으면 경고한다. 칸을 빨갛게 만들지 않는다
 *
 * ⚠ **마스킹한 값이라도 스냅샷을 저장소 · PR · 아티팩트에 올리지 않는다.** 마스킹은 받아 오는 프로세스 안에서 디스크에 쓰기 전에
 *    하고, 마스킹한 값을 만드는 키(salt)는 스냅샷마다 새로 뽑아 어디에도 남기지 않는다. 원래 값은 디스크에 닿지 않는다.
 * ⚠ **`rehearsal.structureOnlySchemas` 의 스키마는 행을 받지 않고 모양만 세운다.** 너무 크거나 가리지 않은 원본을 담은
 *    스키마를 적는다. 뷰가 칸 삭제를 막는 데는 모양만 있으면 된다.
 * ⚠ **역할(role)은 클러스터에 하나다.** 시드 DB 가 이미 만든 역할을 마이그레이션이 가드 없이 `create role` 하면 둘째 DB 에서
 *    실패하므로, 줄 첫머리의 `create role` 만 「없으면 만든다」로 감싼다. 줄 수를 바꾸지 않아 오류의 줄 번호가 원본과 같다.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import config from "./pr-check.config.mjs";
import { driftObjects, ledgerHash, REHEARSAL_DB, REMOTE_REF, snapshotFresh, STRUCTURE_ONLY_SCHEMAS } from "./migration-rehearsal/plan.mjs";
import { cacheDir, repoRoot, sh } from "./migration-rehearsal/shell.mjs";
import { readMeta, remoteLedger, takeSnapshot } from "./migration-rehearsal/snapshot.mjs";
import { ALWAYS_NOTE, destructiveChanges, pendingMigrations, readersOf } from "./migration-rehearsal/sql.mjs";
import {
    adminArgs,
    applyOne,
    buildDrift,
    createBase,
    dbContainer,
    gitSearch,
    loadData,
    localObjects,
    ownerArgs,
    psql,
    replayLedger,
    stageMigrations,
} from "./migration-rehearsal/stack.mjs";

export * from "./migration-rehearsal/mask.mjs";
export * from "./migration-rehearsal/plan.mjs";
export * from "./migration-rehearsal/sql.mjs";

/**
 * 리허설 전체. `ownFiles` 는 이번 PR 이 더하거나 고친 마이그레이션 파일 이름이다. 두 단계 삭제 경고는 그 파일만 본다.
 * 돌려주는 것은 `{ state, detail, report }` 이고 `report` 는 표 아래에 붙일 마크다운이다.
 *
 * 지난 일을 다시 확인해 볼 때 쓰는 핸들이 셋 있다. pr:check 는 쓰지 않는다.
 *
 *   until        이 버전부터는 원격이 아직 붓지 않은 것으로 본다
 *   skip         붓지 않고 건너뛸 파일
 *   beforeApply  행을 부은 뒤, 붓지 않은 마이그레이션을 붓기 전에 실행할 SQL. 그날의 drift 를 되살릴 때 쓴다
 */
export const rehearse = async ({ base = (config.baseBranch ?? "origin/main"), ownFiles = [], refresh = false, keep = false, log = console.log,
    until = null, skip = [], beforeApply = null } = {}) =>
{
    const container = dbContainer();
    const files = readdirSync(join(repoRoot, "supabase/migrations")).filter((file) => file.endsWith(".sql"));
    const ledger = remoteLedger();
    const cut = pendingMigrations(files, until === null ? ledger : ledger.filter((version) => version < until));
    const plan = { ...cut, pending: cut.pending.filter((file) => !skip.includes(file)) };
    const lines = [];
    const warnings = [];

    let meta = readMeta();

    if (refresh || !snapshotFresh(meta, Date.now(), ledgerHash(ledger)))
    {
        log("리허설: 원격의 스냅샷을 새로 받습니다");
        meta = takeSnapshot(ledger, log);
    }

    // 두 단계 삭제 규칙은 DB 없이 확인할 수 있어 먼저 본다
    const search = gitSearch(base);

    for (const file of ownFiles.filter((name) => plan.pending.includes(name)))
    {
        for (const change of destructiveChanges(readFileSync(join(repoRoot, "supabase/migrations", file), "utf8")))
        {
            const target = `${change.table}${change.column ? `.${change.column}` : ""}`;

            if (ALWAYS_NOTE.has(change.kind))
            {
                warnings.push(`${file}:${change.line} \`${change.kind}\` ${target}. 직전 코드가 그 칸에 빈 값이나 옛 타입을 쓰지 않는지 확인`);
                continue;
            }

            const readers = readersOf(change, search);

            if (readers.length > 0)
            {
                const shown = readers.slice(0, 5).map((reader) => `\`${reader}\``).join(", ");
                warnings.push(`${file}:${change.line} \`${change.kind}\` ${target}. 직전 코드(${base})가 읽는 곳 ${readers.length}곳: ${shown}${readers.length > 5 ? " 외" : ""}. 두 단계 삭제 규칙(코드가 안 읽게 바꿔 배포 → 다음 반영에서 지움)`);
            }
        }
    }

    if (plan.pending.length === 0)
    {
        return { state: "pass", detail: "원격에 없는 마이그레이션이 없음", report: warningReport(warnings) };
    }

    const started = Date.now();

    // 도중에 무엇이 던져도 가린 행이 든 리허설 DB 를 도커 볼륨에 남기지 않는다
    try
    {
        return await rehearseOnBase({ container, files, ledger, plan, meta, until, beforeApply, ownFiles, lines, warnings, started });
    }
    finally
    {
        if (!keep)
        {
            psql(container, [...adminArgs("postgres"), "-c", `drop database if exists ${REHEARSAL_DB} with (force)`]);
        }
    }
};

const failureLines = (failure, label) =>
{
    const lines = [`- \`${failure.file}\`${label} 에서 막힘${failure.line ? ` (${failure.line}줄)` : ""}`, `- 원인: ${failure.message}`];

    if (failure.detail)
    {
        lines.push(`- DETAIL: ${failure.detail}`);
    }

    if (failure.hint)
    {
        lines.push(`- HINT: ${failure.hint}`);
    }

    if (failure.statement)
    {
        lines.push("", "```sql", failure.statement.length > 1500 ? `${failure.statement.slice(0, 1500)}\n…` : failure.statement, "```", "");
    }

    return lines;
};

const rehearseOnBase = async ({ container, files, ledger, plan, meta, until, beforeApply, ownFiles, lines, warnings, started }) =>
{
    createBase(container);
    stageMigrations(container, files);
    replayLedger(container, plan.replay);

    const objects = JSON.parse(readFileSync(join(cacheDir(), "objects.json"), "utf8"));
    // 지난 일을 다시 확인할 때는 그 뒤의 마이그레이션이 만든 것까지 원격에 이미 있으므로, 마이그레이션이 손대지 않는 스키마의 것만 세운다
    const drift = driftObjects(until === null ? objects : objects.filter((object) => STRUCTURE_ONLY_SCHEMAS.has(object.schema)),
        localObjects(container));
    const driftFailed = buildDrift(container, drift.missing);
    const data = await loadData();

    lines.push(`- 스냅샷 ${meta.takenAt.slice(0, 16).replace("T", " ")} UTC · DB ${ledger.length}개 · 가린 행 ${data.loaded}개를 부음`);
    lines.push(`- 마이그레이션 밖에서 생긴 것 ${drift.missing.length}개를 모양만 세움${driftFailed.length > 0 ? ` (못 세운 것 ${driftFailed.length}개)` : ""}`);

    if (plan.missingInRepo.length > 0)
    {
        warnings.push(`원격의 DB 에만 있고 저장소에 없는 버전 ${plan.missingInRepo.length}개: ${plan.missingInRepo.slice(0, 5).join(", ")}`);
    }

    if (until === null && drift.extra.length > 0)
    {
        warnings.push(`마이그레이션에는 있는데 원격에는 없는 것 ${drift.extra.length}개(손으로 삭제한 것으로 보임): ${drift.extra.slice(0, 5).map((object) => `${object.schema}.${object.name}`).join(", ")}`);
    }

    for (const problem of [...driftFailed, ...data.rejected].slice(0, 10))
    {
        warnings.push(problem);
    }

    if (beforeApply !== null)
    {
        const prepared = psql(container, ownerArgs(REHEARSAL_DB), { input: beforeApply });

        if (!prepared.ok)
        {
            throw new Error(`beforeApply 를 실행하지 못함: ${prepared.output.slice(0, 500)}`);
        }
    }

    // 이미 머지된 남의 파일이 막히면 그 파일을 건너뛰고 이번 PR 의 파일까지 마저 확인한다. 거기서 멈추면 이 PR 의 마이그레이션을
    // 하나도 확인하지 않은 채 칸이 「남의 빨강」으로 끝나 초록과 다르지 않게 읽힌다
    const foreign = [];
    const applied = [];
    let own = null;

    for (const file of plan.pending)
    {
        const failure = applyOne(container, file);

        if (failure === null)
        {
            applied.push(file);
            continue;
        }

        if (ownFiles.includes(file))
        {
            own = failure;
            break;
        }

        foreign.push(failure);
    }

    const seconds = Math.round((Date.now() - started) / 1000);
    const report = () => [...lines, warningReport(warnings)].join("\n");

    lines.push(`- 붓지 않았던 마이그레이션 ${plan.pending.length}개 가운데 ${applied.length}개를 부음 · ${seconds}초`);

    for (const failure of foreign)
    {
        lines.push(...failureLines(failure, " (이번 PR 의 것이 아님. 이미 머지됐고 원격에 아직 붓지 못한 것이라 건너뛰고 이어 잼)"));
    }

    if (own !== null)
    {
        lines.push(...failureLines(own, ""));

        return { state: "fail", detail: `\`${own.file}\` ${own.line ?? "?"}줄에서 막힘: ${own.message}`, report: report() };
    }

    // 뷰를 못 세웠으면 그 뷰가 막았을 칸 삭제가 통과해 버린다. 반영을 멈추는 것이 바로 그런 뷰다
    const viewsMissing = driftFailed.filter((problem) => problem.startsWith("view "));

    if (viewsMissing.length > 0)
    {
        return { state: "fail", detail: `원격의 뷰 ${viewsMissing.length}개를 리허설 바탕에 세우지 못해 통과를 믿을 수 없음`, report: report() };
    }

    if (foreign.length > 0)
    {
        return { state: "fail", foreignFailure: true, detail: `이번 PR 의 마이그레이션은 통과. 이미 머지된 \`${foreign[0].file}\` 가 막힘: ${foreign[0].message}`, report: report() };
    }

    return { state: "pass", detail: `원격의 가린 데이터에 마이그레이션 ${applied.length}개를 부어 통과`, report: report() };
};

const warningReport = (warnings) =>
    (warnings.length === 0 ? "" : `\n경고 ${warnings.length}개(칸을 빨갛게 만들지 않음)\n${warnings.map((warning) => `- ${warning}`).join("\n")}`);

/**
 * pr:check 의 「리허설」 칸. 마이그레이션을 고치지 않은 PR 은 원격에 붓는 것이 없어 확인할 것이 없다. 이미 머지된 남의
 * 마이그레이션만 막혔으면 이 PR 의 빨강이 아니므로 「남의 빨강」으로 적는다. 리허설은 그 파일을 건너뛰고 이 PR 의 파일까지 확인한다
 */
export const rehearsalCheck = async (base, changed) =>
{
    const ownFiles = changed.filter((file) => file.startsWith("supabase/migrations/") && file.endsWith(".sql")
        && existsSync(join(repoRoot, file))).map((file) => file.split("/").pop());

    if (REMOTE_REF === null)
    {
        return { state: "pass", detail: "이 저장소는 리허설을 쓰지 않음(config.rehearsal 이 없음)" };
    }

    if (ownFiles.length === 0)
    {
        return { state: "pass", detail: "바뀐 마이그레이션이 없음" };
    }

    try
    {
        const result = await rehearse({ base, ownFiles });

        return { state: result.foreignFailure ? "foreign" : result.state, detail: result.detail, report: result.report.trim() };
    }
    catch (error)
    {
        return { state: "fail", detail: `리허설을 세우지 못함: ${error.message.split("\n")[0].slice(0, 300)}` };
    }
};

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain)
{
    const args = process.argv.slice(2);
    const baseAt = args.indexOf("--base");
    const base = baseAt === -1 ? (config.baseBranch ?? "origin/main") : args[baseAt + 1];
    const own = sh("git", ["diff", "--name-only", "--diff-filter=AM", `${base}...HEAD`, "--", "supabase/migrations"]).stdout
        .split("\n").filter(Boolean).map((path) => path.split("/").pop());

    if (REMOTE_REF === null)
    {
        console.log("pr-check.config.mjs 에 rehearsal.projectRef 가 없어 리허설을 쓰지 않습니다.");
        process.exit(0);
    }

    rehearse({ base, ownFiles: own, refresh: args.includes("--refresh"), keep: args.includes("--keep") })
        .then((result) =>
        {
            console.log(`\n리허설: ${result.state === "pass" ? "✓ 통과" : "✗ 실패"} · ${result.detail}\n${result.report}`);
            process.exit(result.state === "pass" ? 0 : 1);
        })
        .catch((error) =>
        {
            console.error(error.message);
            process.exit(2);
        });
}
