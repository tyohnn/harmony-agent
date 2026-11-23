import { eachTenant, type KernelConfig, type KernelEnv } from "./config";
import { errorText } from "./failure";

/**
 * 지울 바이트의 대기열을 비운다(2026-11-23, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md` 「2단계」).
 * DB 의 줄을 지운 쪽(지금은 팀을 지운 마이그레이션 `20261123001000`)이 그 버전이 가리키던 객체 키를 대기열에 남기고, 서버가 뜰 때 이 파일이
 * 바이트 저장소에서 지운 뒤 대기열에서 뺀다. 마이그레이션의 SQL 은 바이트 저장소에 닿지 못하기 때문이다.
 *
 * ⚠ **지우지 못한 키는 대기열에 남는다.** 바이트 저장소가 닫혔거나(`closed`) 잠시 실패해도 키를 잃지 않고 다음에 뜰 때 다시 지운다.
 *    바이트 저장소의 `remove` 는 없는 키도 조용히 넘기므로, 지운 뒤 대기열에서 빼다 끊겨도 다시 지우면 된다.
 * ⚠ 판정은 지나지 않는다. 대기열에 든 키는 어느 버전도 가리키지 않는 바이트이고, 넣는 쪽이 그것을 지킨다(도메인의 `ByteSweepStore`).
 * ⚠ 키 · 경로는 찍지 않는다. 조직마다 지운 수와 지우지 못한 수만 찍는다.
 */

/** 한 번에 읽는 키의 수 */
const ROUND = 200;

/** 그 조직의 대기열에서 `limit` 개까지 바이트를 지우고 대기열에서 뺀다. 지운 수와 지우지 못한 수를 돌려준다 */
export const sweepBytes = async (config: KernelConfig, limit: number = ROUND): Promise<{ readonly swept: number; readonly failed: number }> =>
{
    const keys = await config.store.listByteSweep(config.tenantId, limit);
    const removed: Array<string> = [];

    for (const key of keys)
    {
        try
        {
            await config.bytes.remove(key);
            removed.push(key);
        }
        catch
        {
            // ⚠ 대기열에 남겨 다음에 다시 지운다
        }
    }

    const swept = await config.store.clearByteSweep(config.tenantId, removed);

    return { swept, failed: keys.length - removed.length };
};

/**
 * 서버가 뜰 때 조직마다 대기열을 비운다. 한 번에 `ROUND` 개씩 지우고, 더 지울 것이 없거나 하나라도 지우지 못하면 그 조직은 멈춘다
 * (지우지 못한 키를 되풀이해 고르지 않게). 실패는 로그만 남기고 서버의 기동을 막지 않는다.
 */
export const sweepAllBytes = async (env: KernelEnv): Promise<void> =>
{
    await eachTenant(env, "script", async (config) =>
    {
        try
        {
            let swept = 0;

            for (;;)
            {
                const round = await sweepBytes(config);

                swept += round.swept;

                if (round.failed > 0 || round.swept === 0)
                {
                    if (swept > 0 || round.failed > 0)
                    {
                        console.log(`[kernel] 지울 바이트를 지웠어요(${config.tenantId}): 지움 ${swept} · 지우지 못함 ${round.failed}`);
                    }

                    return;
                }
            }
        }
        catch (error)
        {
            console.error(`[kernel] 지울 바이트를 지우지 못했어요(${config.tenantId}): ${errorText(error)}`);
        }
    });
};
