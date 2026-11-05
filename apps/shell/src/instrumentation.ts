import { join } from "node:path";

/**
 * 서버가 뜰 때 한 번 커널에 장부를 넣고, 배포의 일정을 깨우기 시작한다.
 *
 * ⚠ `DATABASE_URL` 이 있으면 Postgres(Supabase) 장부를, 없으면 저장소의 `.sessions/ledger` 에 쓰는 파일 장부를 쓴다.
 *    로컬 Postgres 는 `scripts/db-local.sh` 가 띄우고 그 주소를 찍는다.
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

    const { installStore, kernelEnv, prepareAuth, startScheduler } = await import("@os-playground/kernel");
    const { fileStore, postgresStore } = await import("@os-playground/store");
    const url = process.env.DATABASE_URL;

    await installStore(url === undefined || url === "" ? fileStore(join(kernelEnv().root, ".sessions", "ledger")) : postgresStore(url));
    // ⚠ 로컬 어댑터면 시드의 조직 둘 · 계정 둘을 세운다(`npm run dev` 와 e2e 가 그 계정으로 들어간다). Supabase 어댑터면 아무것도 세우지 않는다
    await prepareAuth(kernelEnv());

    if (process.env.KERNEL_SCHEDULER !== "off" && process.env.NEXT_PHASE !== "phase-production-build")
    {
        startScheduler();
    }
}
