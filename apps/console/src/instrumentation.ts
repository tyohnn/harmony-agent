import { join } from "node:path";

/**
 * 서버가 뜰 때 한 번 커널에 장부를 넣고 인증을 준비한다. 창(`apps/shell`)과 같은 장부를 고른다.
 *
 * ⚠ `DATABASE_URL` 이 있으면 Postgres, 없으면 저장소의 `.sessions/ledger` 파일 장부다. 창과 콘솔이 같은 장부를 읽어야 콘솔에서 낸 앱이 스토어에 선다.
 * ⚠ 배포의 일정은 깨우지 않는다. 시계는 창의 몫이다.
 */
export async function register(): Promise<void>
{
    if (process.env.NEXT_RUNTIME !== "nodejs")
    {
        return;
    }

    const { installStore, kernelEnv, prepareAuth } = await import("@os-playground/kernel");
    const { fileStore, postgresStore } = await import("@os-playground/store");
    const url = process.env.DATABASE_URL;

    await installStore(url === undefined || url === "" ? fileStore(join(kernelEnv().root, ".sessions", "ledger")) : postgresStore(url));
    await prepareAuth(kernelEnv());
}
