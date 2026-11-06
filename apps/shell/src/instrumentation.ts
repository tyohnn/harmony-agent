import { join } from "node:path";

/**
 * 이 앱의 롤로 붙는 주소. `SHELL_DATABASE_URL` 이 정본이고, 없으면 옛 이름 `DATABASE_URL` 을 읽되 알린다.
 * 둘 다 없으면 파일 장부다(`undefined`).
 *
 * ⚠ 앱마다 롤이 다르다(`supabase/migrations/20261106001100_app_roles.sql`). `DATABASE_URL` 은 마이그레이션 · 스크립트가 쓰는 소유자의 주소라
 *    앱이 그대로 쓰면 GRANT 의 경계를 지나지 않는다. 배포의 환경 변수를 옮기는 동안만 읽는다.
 */
const databaseUrl = (env: NodeJS.ProcessEnv): string | undefined =>
{
    const own = env.SHELL_DATABASE_URL;

    if (own !== undefined && own !== "")
    {
        return own;
    }

    if (env.DATABASE_URL !== undefined && env.DATABASE_URL !== "")
    {
        console.warn("[shell] SHELL_DATABASE_URL 이 없어 DATABASE_URL 로 붙어요. 이 앱의 롤(`shell_app`)로 붙는 주소를 SHELL_DATABASE_URL 에 넣어 주세요.");

        return env.DATABASE_URL;
    }

    return undefined;
};

/**
 * 서버가 뜰 때 한 번 커널에 장부를 넣고, 배포의 일정을 깨우기 시작한다.
 *
 * ⚠ `SHELL_DATABASE_URL`(없으면 `DATABASE_URL`)이 있으면 Postgres(Supabase) 장부를, 없으면 저장소의 `.sessions/ledger` 에 쓰는 파일 장부를 쓴다.
 *    로컬 Postgres 는 `scripts/db-local.sh` 가 띄우고 그 주소를 찍는다.
 * ⚠ 드라이브 파일의 바이트는 바이트 저장소에 둔다. `DRIVE_BYTES` 와 `SUPABASE_URL` · 서버 열쇠로 고르고(`@os-playground/store` 의
 *    `chooseByteStore`), 개발은 저장소의 `.sessions/bytes`, 프로덕션은 Supabase Storage 다. 고르지 못하면 닫힌 저장소를 넣고 이유를 찍는다.
 * ⚠ Node 실행 환경에서만 넣는다. 에지에서는 커널이 돌지 않는다.
 * ⚠ 장부를 넣은 뒤 인증을 준비한다(`prepareAuth`). 어느 어댑터인지는 `AUTH_ADAPTER` 가 정한다(커널의 `auth/gate.ts`).
 * ⚠ **일정은 이 서버 안에서 30초마다 깨운다(`startScheduler`). 로컬 개발용이다.** 배포한 서버는 요청이 없으면 함수가 잠들어
 *    시계가 서지 않으므로, Vercel Cron 이나 Workflow 가 매분 커널의 `tick` 을 부르는 창구를 따로 둔다. `KERNEL_SCHEDULER=off` 면
 *    깨우지 않고, `next build` 중에도 깨우지 않는다.
 */
export async function register(): Promise<void>
{
    if (process.env.NEXT_RUNTIME !== "nodejs")
    {
        return;
    }

    const { installByteStore, installStore, kernelEnv, prepareAuth, startScheduler } = await import("@os-playground/kernel");
    const { chooseByteStore, fileStore, postgresStore } = await import("@os-playground/store");
    const url = databaseUrl(process.env);
    const bytes = chooseByteStore(process.env, kernelEnv().root);

    await installStore(url === undefined || url === "" ? fileStore(join(kernelEnv().root, ".sessions", "ledger")) : postgresStore(url));
    installByteStore(bytes.bytes);

    if (!bytes.ok)
    {
        console.error(`[shell] 바이트 저장소를 닫았어요: ${bytes.reason}`);
    }
    // ⚠ 로컬 어댑터면 시드의 조직 둘 · 계정 둘을 세운다(`npm run dev` 와 e2e 가 그 계정으로 들어간다). Supabase 어댑터면 아무것도 세우지 않는다
    await prepareAuth(kernelEnv());

    if (process.env.KERNEL_SCHEDULER !== "off" && process.env.NEXT_PHASE !== "phase-production-build")
    {
        startScheduler();
    }
}
