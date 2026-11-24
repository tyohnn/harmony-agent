/**
 * 서버가 뜰 때 한 번 커널에 DB 를 넣고 인증을 준비한다. 창(`apps/shell`)과 같은 DB 를 선택한다.
 *
 * ⚠ `DATABASE_URL` 이 있으면 Postgres, 없으면 저장소의 `.sessions/ledger` 파일 DB 다(`chooseLedger`). 주소가 틀렸거나 Vercel 에서 없으면 이유를 적고 멈춘다. 창과 콘솔이 같은 DB 를 읽어야 콘솔에서 낸 앱이 스토어에 선다.
 * ⚠ 프로젝트의 트리거는 실행하지 않는다. 시계는 창의 몫이다.
 */
export async function register(): Promise<void>
{
    if (process.env.NEXT_RUNTIME !== "nodejs")
    {
        return;
    }

    const { installStore, kernelEnv, prepareAuth } = await import("@os-playground/kernel");
    const { chooseLedger } = await import("@os-playground/store");
    const ledger = chooseLedger(process.env, kernelEnv().root);

    if (!ledger.ok)
    {
        throw new Error(`[console] DB 를 열지 못했어요: ${ledger.reason}`);
    }

    await installStore(ledger.store);
    // ⚠ 맞추기 재료의 포트를 넘겨 이미 선 시드는 다시 세우지 않는다(2026-11-24, 창과 같다)
    await prepareAuth(kernelEnv(), process.env, ledger.store);
}
