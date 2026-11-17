/**
 * `pr-check.mjs` 가 시작하기 전에 로컬 스택과 DB 를 선택하는 모듈이다. 설정은 `scripts/pr-check.config.mjs` 의 `stack` 이다.
 *
 *   ensureStack       도커 데몬과 로컬 스택이 꺼져 있으면 실행한다
 *   syncMigrations    로컬 DB 에 아직 붓지 않은 마이그레이션을 붓는다
 *   prepareDb         시드가 바뀌었거나 앞선 e2e 가 행을 남겼거나 기록이 없으면 DB 를 새로 올린다
 *   markDbDirty       e2e 를 실행하기 전에 「e2e 가 돎」을 DB 에 적는다. 다음 실행이 이것을 보고 DB 를 새로 올린다
 *   changedSeedReaders 바뀐 시드 파일마다 그 변경을 읽는 앱이다(`seed-reach.mjs`)
 *   changedMigrationReaders 바뀐 마이그레이션 파일마다 그 변경을 읽는 앱이다(`migration-reach.mjs`)
 *
 * ⚠ **스택을 실행하는 것은 시간을 줄이는 장치이지 검사를 덜 실행하는 장치가 아니다.** 실행하지 못하면 `pr-check.mjs` 가 그대로 멈춘다.
 * ⚠ **행이 든 DB 는 삭제하지 않는다.** 마이그레이션 기록도 우리 표도 없는 빈 DB 만 `db reset` 으로 올리고, 나머지는
 *    `migration up --include-all` 로 빠진 파일만 더한다.
 * ⚠ **`stack.kind: "postgres"` 는 이 저장소의 방식이다.** Supabase 스택 대신 `stack.start`(`scripts/db-local.sh`)가 도커 없이 Postgres 를
 *    실행하고 빈 DB 에 마이그레이션을 모두 붓는다. 그 DB 는 검사만 쓰는 것이라 시작할 때마다 새로 세우고, `stack.env`(`DATABASE_URL`)를
 *    이 프로세스의 env 에 넣어 계약 테스트와 e2e 가 그 DB 에 붙게 한다. 마이그레이션이 닿는 앱은 묻지 않고 모든 앱으로 둔다.
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createConnection } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { migrationReaders } from "./migration-reach.mjs";
import { seedReaders } from "./seed-reach.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const DEFAULT_SERVICES_OFF = "realtime,imgproxy,mailpit,studio,edge-runtime,logflare,vector,supavisor,postgres-meta";

const pause = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));

const run = (command, args, { timeout } = {}) =>
{
    const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024 });

    return {
        ok: result.status === 0,
        spawnFailed: result.error?.code === "ENOENT",
        stdout: result.stdout ?? "",
        output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
    };
};

const portOpen = (port) =>
    new Promise((done) =>
    {
        const socket = createConnection({ port, host: "127.0.0.1" });
        socket.setTimeout(1_000);
        const finish = (open) =>
        {
            socket.destroy();
            done(open);
        };

        socket.once("connect", () => finish(true));
        socket.once("timeout", () => finish(false));
        socket.once("error", () => finish(false));
    });

/** 설정에서 이 모듈이 쓰는 값만 꺼낸다 */
export const stackSettings = (stack) => ({
    ports: stack?.ports ?? [],
    ownerUrl: stack?.ownerUrl ?? null,
    pgFrom: stack?.pgFrom ?? null,
    servicesOff: stack?.servicesOff ?? DEFAULT_SERVICES_OFF,
    roles: stack?.roles ?? {},
    kind: stack?.kind ?? "supabase",
    start: stack?.start ?? null,
    env: stack?.env ?? {},
});

const isPostgres = (settings) => settings.kind === "postgres";

/** `stack.start` 로 빈 DB 를 새로 세운다. 세우지 못하면 이유를 돌려준다 */
const startPostgres = (settings) =>
{
    console.log(`로컬 DB 를 새로 세움 · ${settings.start.join(" ")}`);
    const started = run(settings.start[0], settings.start.slice(1), { timeout: 600_000 });

    return started.ok ? null : `로컬 DB 를 세우지 못했습니다\n${started.output.slice(-2000)}`;
};

export const stackAlive = async (settings) =>
{
    for (const port of settings.ports)
    {
        if (!(await portOpen(port)))
        {
            return false;
        }
    }

    return true;
};

/**
 * 도커 데몬과 로컬 스택이 없으면 실행한다. 클라우드 세션은 쉬었다 깨어날 때 새 샌드박스를 받아 dockerd 와 컨테이너가 사라지고
 * 디스크만 이어진다. 같은 명령을 다시 호출하면 되게 하려는 것이다.
 *
 * 데몬을 실행하는 것은 리눅스에 `dockerd` 가 있고 데몬이 죽어 있을 때뿐이다. 도커 데스크톱을 쓰는 로컬은 건드리지 않는다.
 */
export const ensureStack = async (settings) =>
{
    Object.assign(process.env, settings.env);

    if (settings.ports.length === 0 || (await stackAlive(settings)))
    {
        return;
    }

    if (isPostgres(settings))
    {
        const problem = startPostgres(settings);

        if (problem !== null)
        {
            console.error(problem);
        }

        return;
    }

    const daemonUp = () => run("docker", ["info"], { timeout: 20_000 }).ok;
    const canStartDaemon = process.platform === "linux" && run("which", ["dockerd"]).ok && !run("pgrep", ["-x", "dockerd"]).ok;

    if (!daemonUp() && canStartDaemon)
    {
        // 로그는 저장소 안에 둔다. 깨어난 뒤에도 디스크에 남아 데몬이 왜 못 떴는지 볼 수 있다
        const logPath = join(repoRoot, ".pr-check", "dockerd.log");
        mkdirSync(dirname(logPath), { recursive: true });
        console.log(`도커 데몬이 꺼져 있어 실행함 · dockerd (로그 ${logPath})`);
        const log = openSync(logPath, "a", 0o600);
        // 이 명령이 끝나도 데몬이 남도록 떼어 낸다
        const daemon = spawn("dockerd", [], { detached: true, stdio: ["ignore", log, log] });
        daemon.on("error", (error) => console.error(`dockerd 를 실행하지 못했습니다: ${error.message}`));
        daemon.unref();
        closeSync(log);

        for (let waited = 0; waited < 60_000 && !daemonUp(); waited += 2_000)
        {
            await pause(2_000);
        }
    }

    console.log("로컬 스택이 꺼져 있어 실행함 · supabase start");

    // 데몬이 막 시작됐으면 첫 `start` 가 DB 가 준비되기 전에 오류로 돌아온다. 이미 실행 중인 컨테이너는 그대로 두므로 두 번 더 호출한다
    let started;
    let attempt = 0;

    do
    {
        started = run("npx", ["supabase", "start", "-x", settings.servicesOff], { timeout: 600_000 });
        attempt += 1;
    }
    while (!started.ok && !started.spawnFailed && attempt < 3);

    if (!started.ok)
    {
        console.error(`로컬 스택을 실행하지 못했습니다\n${started.output.slice(-2000)}`);
    }
};

const withDb = async (settings, work) =>
{
    // 루트는 pg 를 선언하지 않는다. 전송을 맡은 패키지가 선언한 것을 그 위치에서 빌려 온다
    const pg = createRequire(join(repoRoot, settings.pgFrom, "package.json"))("pg");
    const client = new pg.Client({ connectionString: settings.ownerUrl });

    await client.connect();

    try
    {
        return await work(client);
    }
    finally
    {
        await client.end();
    }
};

/** DB 를 다루는 단계는 소유자 접속과 pg 를 빌려 올 경로가 모두 있어야 실행된다 */
const dbReady = (settings) => settings.ownerUrl !== null && settings.pgFrom !== null;

/** 시드의 지문이다. `db reset` 이 붓는 파일과 그 차례를 정하는 설정이다 */
const seedFingerprint = () =>
{
    const hash = createHash("sha256");
    const seedsDir = join(repoRoot, "supabase/seeds");
    const seeds = existsSync(seedsDir) ? readdirSync(seedsDir).filter((file) => file.endsWith(".sql")).sort().map((file) => `supabase/seeds/${file}`) : [];

    for (const file of ["supabase/config.toml", "supabase/seed.sql", ...seeds].filter((each) => existsSync(join(repoRoot, each))))
    {
        hash.update(`${file}\0${readFileSync(join(repoRoot, file))}\0`);
    }

    return hash.digest("hex");
};

/**
 * 이 DB 를 `pr:check` 가 어떤 시드로 올렸고 그 뒤에 e2e 가 실행됐는지다. DB 의 주석에 적는다. `db reset` 은 DB 를 새로 만들어
 * 주석이 삭제되므로, 손으로 올린 DB 는 기록이 없는 DB 로 읽힌다
 */
const DB_RECORD = /^pr-check (.+)$/;

const readDbRecord = (client) =>
    client.query("select shobj_description(oid, 'pg_database') as note from pg_database where datname = current_database()")
        .then(({ rows }) =>
        {
            const match = DB_RECORD.exec(rows[0]?.note ?? "");

            return match === null ? null : JSON.parse(match[1]);
        });

const writeDbRecord = async (client, record) =>
{
    // comment 는 매개변수를 받지 않아 `format` 으로 지금 붙은 DB 의 이름과 값을 인용한 문을 만든다
    const { rows } = await client.query("select format('comment on database %I is %L', current_database(), $1::text) as statement", [`pr-check ${JSON.stringify(record)}`]);

    await client.query(rows[0].statement);
};

/**
 * 로컬 DB 에 아직 붓지 않은 마이그레이션이다. `supabase start` 는 지난번 볼륨이 남아 있으면 그 DB 를 그대로 올리고 그 뒤에
 * 들어온 마이그레이션을 붓지 않는다. 그 DB 에 대고 e2e 를 실행하면 새 칸을 읽는 화면이 서버 오류를 내고 검사가 시간 초과로 죽는다
 */
const pendingMigrations = (settings) =>
    withDb(settings, async (client) =>
    {
        const { rows } = await client.query("select to_regclass('supabase_migrations.schema_migrations') is not null as present");
        const applied = rows[0].present
            ? new Set((await client.query("select version from supabase_migrations.schema_migrations")).rows.map((row) => row.version))
            : new Set();
        const pending = readdirSync(join(repoRoot, "supabase/migrations"))
            .filter((file) => file.endsWith(".sql"))
            .filter((file) => !applied.has(file.split("_")[0]));
        const { rows: tables } = await client.query(`select count(*)::int as count from pg_tables
            where schemaname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'extensions', 'realtime', '_realtime',
                'graphql', 'graphql_public', 'vault', 'pgsodium', 'net', 'supabase_functions', 'supabase_migrations', 'cron', 'pgbouncer')`);

        return { pending, empty: applied.size === 0 && tables[0].count === 0 };
    });

/** 빠진 마이그레이션을 붓는다. 붓지 못하면 이유를 돌려준다 */
export const syncMigrations = async (settings) =>
{
    // postgres 는 prepareDb 가 항상 새로 세우며 모두 붓는다
    if (isPostgres(settings) || !dbReady(settings))
    {
        return null;
    }

    const before = await pendingMigrations(settings);

    if (before.pending.length === 0)
    {
        return null;
    }

    const args = before.empty ? ["db", "reset", "--local"] : ["migration", "up", "--local", "--include-all"];

    console.log(`로컬 DB 에 붓지 않은 마이그레이션 ${before.pending.length}개 · supabase ${args.join(" ")}`);
    const applied = run("npx", ["supabase", ...args], { timeout: 600_000 });
    const after = await pendingMigrations(settings);

    return after.pending.length === 0
        ? null
        : `붓고 나서도 ${after.pending.length}개가 남음(${after.pending.slice(0, 3).join(", ")})\n${applied.output.slice(-2000)}`;
};

/**
 * 시작하기 전에 DB 를 새로 올릴지 정한다. 셋 가운데 하나면 `db reset --local` 이다.
 *
 *   시드가 바뀜     `db reset` 만 시드를 붓는다. 시드를 고친 PR 이 옛 시드에 대고 e2e 를 실행하지 않게 한다
 *   e2e 가 실행된 뒤    e2e 는 만든 행을 치우지 않는다. 끊긴 실행이 남긴 행이 다음 실행의 스펙을 빨갛게 만든다
 *   기록이 없음     손으로 올린 DB 라 어느 시드로 올렸는지 모른다. 컨테이너마다 첫 실행에 한 번이다
 */
export const prepareDb = async (settings) =>
{
    if (isPostgres(settings))
    {
        return startPostgres(settings);
    }

    if (!dbReady(settings))
    {
        return null;
    }

    const seeds = seedFingerprint();
    const record = await withDb(settings, readDbRecord);
    const reason = record === null
        ? "어느 시드로 올렸는지 기록이 없음"
        : record.seeds !== seeds
            ? "시드가 바뀜"
            : record.dirty
                ? "앞선 e2e 가 남긴 행이 있음"
                : null;

    if (reason === null)
    {
        return null;
    }

    console.log(`로컬 DB 를 새로 올림(${reason}) · supabase db reset --local`);
    const reset = run("npx", ["supabase", "db", "reset", "--local"], { timeout: 600_000 });

    if (!reset.ok)
    {
        return `로컬 DB 를 새로 올리지 못했습니다\n${reset.output.slice(-2000)}`;
    }

    await withDb(settings, (client) => writeDbRecord(client, { seeds, dirty: false }));

    return null;
};

export const markDbDirty = (settings) =>
    !isPostgres(settings) && dbReady(settings)
        ? withDb(settings, async (client) => writeDbRecord(client, { seeds: (await readDbRecord(client))?.seeds ?? null, dirty: true }))
        : Promise.resolve();

const readWorkingFile = (file) => (existsSync(join(repoRoot, file)) ? readFileSync(join(repoRoot, file), "utf8") : undefined);

/** 읽는 앱을 묻지 못하면 모르는 것으로 두어 모든 앱을 실행한다. 이 질의 때문에 결과 표 없이 멈추지 않는다 */
const askReaders = (settings, files, what, ask) =>
    withDb(settings, (client) => ask((sql, params) => client.query(sql, params)))
        .catch((error) => new Map(files.map((file) => [file, { unknown: `${what}가 닿는 앱을 묻지 못함(${error instanceof Error ? error.message : String(error)})` }])));

/** 바뀐 시드 파일마다 그 변경을 읽는 앱이다. 기준과 갈라진 지점에서 작업 폴더까지 비교한다 */
export const changedSeedReaders = async (settings, base, files) =>
{
    const seedFiles = files.filter((file) => /^supabase\/(seed\.sql|seeds\/[^/]+\.sql)$/.test(file));

    if (seedFiles.length === 0 || !dbReady(settings))
    {
        return new Map();
    }

    const mergeBase = run("git", ["merge-base", base, "HEAD"]).stdout.trim();

    return askReaders(settings, seedFiles, "시드", (query) => seedReaders({
        files: seedFiles,
        roles: settings.roles,
        query,
        diffOf: (file) => run("git", ["diff", "-U0", mergeBase, "--", file]).stdout,
        beforeOf: (file) =>
        {
            const before = run("git", ["show", `${mergeBase}:${file}`]);

            return before.ok ? before.stdout : undefined;
        },
        afterOf: readWorkingFile,
    }));
};

/** 바뀐 마이그레이션 파일마다 그 변경을 읽는 앱이다. 시작하기 전에 빠진 마이그레이션을 부었으므로 DB 는 이번 PR 의 모양이다 */
export const changedMigrationReaders = async (settings, files) =>
{
    const migrationFiles = files.filter((file) => /^supabase\/migrations\/[^/]+\.sql$/.test(file));

    if (migrationFiles.length === 0)
    {
        return new Map();
    }

    if (isPostgres(settings))
    {
        return new Map(migrationFiles.map((file) => [file, { unknown: "앱마다의 접속 롤이 없어 모든 앱이 읽는다고 본다" }]));
    }

    if (!dbReady(settings))
    {
        return new Map();
    }

    return askReaders(settings, migrationFiles, "마이그레이션", (query) => migrationReaders({
        files: migrationFiles,
        roles: settings.roles,
        query,
        afterOf: readWorkingFile,
    }));
};
