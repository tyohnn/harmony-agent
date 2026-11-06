import { join } from "node:path";

/**
 * 이 앱의 롤로 붙는 주소. `CONSOLE_DATABASE_URL` 이 정본이고, 없으면 옛 이름 `DATABASE_URL` 을 읽되 알린다.
 * 둘 다 없으면 파일 장부다(`undefined`).
 *
 * ⚠ 앱마다 롤이 다르다(`supabase/migrations/20261106001100_app_roles.sql`). `DATABASE_URL` 은 마이그레이션 · 스크립트가 쓰는 소유자의 주소라
 *    앱이 그대로 쓰면 GRANT 의 경계를 지나지 않는다. 배포의 환경 변수를 옮기는 동안만 읽는다.
 */
const databaseUrl = (env: NodeJS.ProcessEnv): string | undefined =>
{
    const own = env.CONSOLE_DATABASE_URL;

    if (own !== undefined && own !== "")
    {
        return own;
    }

    if (env.DATABASE_URL !== undefined && env.DATABASE_URL !== "")
    {
        console.warn("[console] CONSOLE_DATABASE_URL 이 없어 DATABASE_URL 로 붙어요. 이 앱의 롤(`console_app`)로 붙는 주소를 CONSOLE_DATABASE_URL 에 넣어 주세요.");

        return env.DATABASE_URL;
    }

    return undefined;
};

/**
 * 서버가 뜰 때 한 번 커널에 장부를 넣고 인증을 준비한다. 창(`apps/shell`)과 같은 장부를 고른다.
 *
 * ⚠ `CONSOLE_DATABASE_URL`(없으면 `DATABASE_URL`)이 있으면 Postgres, 없으면 저장소의 `.sessions/ledger` 파일 장부다. 창과 콘솔이 같은 장부를 읽어야 콘솔에서 낸 앱이 스토어에 선다.
 * ⚠ 배포의 일정은 깨우지 않는다. 시계는 창의 몫이다.
 * ⚠ Postgres 장부면 로컬 어댑터의 시드 계정 · 조직을 세우지 않는다. 콘솔의 롤(`console_app`)은 조직의 표에 쓰지 못하고, 시드는 창이 뜰 때 세운다.
 *    파일 장부는 롤이 없으므로 콘솔만 띄워도 들어갈 수 있게 그대로 세운다.
 */
export async function register(): Promise<void>
{
    if (process.env.NEXT_RUNTIME !== "nodejs")
    {
        return;
    }

    const { installStore, kernelEnv, prepareAuth } = await import("@os-playground/kernel");
    const { fileStore, postgresStore } = await import("@os-playground/store");
    const url = databaseUrl(process.env);

    if (url === undefined)
    {
        await installStore(fileStore(join(kernelEnv().root, ".sessions", "ledger")));
        await prepareAuth(kernelEnv());

        return;
    }

    await installStore(postgresStore(url), { seed: false });
}
