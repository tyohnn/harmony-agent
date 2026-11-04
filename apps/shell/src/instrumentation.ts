import { join } from "node:path";

/**
 * 서버가 뜰 때 한 번 커널에 장부를 넣는다.
 *
 * ⚠ `DATABASE_URL` 이 있으면 Postgres(Supabase) 장부를, 없으면 저장소의 `.sessions/ledger` 에 쓰는 파일 장부를 쓴다.
 *    로컬 Postgres 는 `scripts/db-local.sh` 가 띄우고 그 주소를 찍는다.
 * ⚠ Node 실행 환경에서만 넣는다. 에지에서는 커널이 돌지 않는다.
 */
export async function register(): Promise<void>
{
    if (process.env.NEXT_RUNTIME !== "nodejs")
    {
        return;
    }

    const { installStore, readConfig } = await import("@os-playground/kernel");
    const { fileStore, postgresStore } = await import("@os-playground/store");
    const url = process.env.DATABASE_URL;

    await installStore(url === undefined || url === "" ? fileStore(join(readConfig().root, ".sessions", "ledger")) : postgresStore(url));
}
