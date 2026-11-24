import { validObjectKey, type QueuedSweep } from "@os-playground/agents";

import { eachTenant, type KernelConfig, type KernelEnv } from "./config";
import { errorText } from "./failure";

/**
 * 지울 바이트의 대기열을 비운다(2026-11-23, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md` 「2단계」).
 * DB 의 줄을 지운 쪽(지금은 팀을 지운 마이그레이션 `20261123001000`)이 그 버전이 가리키던 객체 키를 대기열에 남기고, 서버가 뜰 때 이 파일이
 * 바이트 저장소에서 지운 뒤 대기열에서 뺀다. 마이그레이션의 SQL 은 바이트 저장소에 닿지 못하기 때문이다.
 *
 * ⚠ **바이트를 지우는 일은 되돌릴 수 없어 넣는 쪽을 믿지 않고 지우기 전에 다시 판정한다**(보안 리뷰 2026-11-23, `deletable`). 키가 바이트 저장소의
 *    꼴(`validObjectKey`)이고 그 조직의 드라이브 키(`drive/<조직>/`)이며 그 조직의 지금 파일 · 버전이 가리키지 않을(`inUse`) 때만 지운다.
 *    어긋나는 키는 지우지 않고 대기열에서만 빼며 그 수를 로그에 남긴다.
 * ⚠ **지우지 못한 키는 대기열에 남는다.** 바이트 저장소가 닫혔거나(`closed`) 잠시 실패해도 키를 잃지 않고 다음에 뜰 때 다시 지운다.
 *    바이트 저장소의 `remove` 는 없는 키도 조용히 넘기므로, 지운 뒤 대기열에서 빼다 끊겨도 다시 지우면 된다.
 * ⚠ 키 · 경로는 찍지 않는다. 조직마다 지운 수 · 지우지 않고 뺀 수 · 지우지 못한 수와, 지우지 못한 이유를 키 · 번호를 가린 글로 종류마다 센 수만 찍는다
 *    (`failureKind`). 어댑터의 오류 글에는 키가 섞일 수 있다.
 */

/** 한 번에 읽는 키의 수 */
const ROUND = 200;

/** 한 번 비운 결과 */
export interface SweepRound
{
    /** 바이트 저장소에서 지우고 대기열에서 뺀 수 */
    readonly swept: number;
    /** 판정에 어긋나 지우지 않고 대기열에서만 뺀 수 */
    readonly skipped: number;
    /** 바이트 저장소가 지우지 못해 대기열에 남긴 수 */
    readonly failed: number;
    /** 지우지 못한 이유(키 · 번호를 가린 글)마다의 수 */
    readonly failures: Readonly<Record<string, number>>;
}

const OBJECT_KEY = /\b(?:drive|skills)\/\S*/gu;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu;

/** 지우지 못한 이유를 로그에 남길 글로. 객체 키와 번호를 가리고 앞 80자만 둔다 */
const failureKind = (error: unknown): string => errorText(error).replace(OBJECT_KEY, "<키>").replace(UUID, "<번호>").slice(0, 80);

/** 지워도 되는 키인가. 그 조직의 드라이브 키이고 꼴이 맞으며 아무 파일 · 버전도 가리키지 않아야 한다 */
const deletable = (entry: QueuedSweep, tenantId: string): boolean =>
    !entry.inUse && validObjectKey(entry.key) && entry.key.startsWith(`drive/${tenantId}/`);

/** 그 조직의 대기열에서 `limit` 개까지 판정하고 지운 뒤 대기열에서 뺀다 */
export const sweepBytes = async (config: KernelConfig, limit: number = ROUND): Promise<SweepRound> =>
{
    const entries = await config.store.listByteSweep(config.tenantId, limit);
    const skipped = entries.filter((entry) => !deletable(entry, config.tenantId)).map((entry) => entry.key);
    const removed: Array<string> = [];
    const failures: Record<string, number> = {};
    let failed = 0;

    for (const entry of entries.filter((each) => deletable(each, config.tenantId)))
    {
        try
        {
            await config.bytes.remove(entry.key);
            removed.push(entry.key);
        }
        catch (error)
        {
            // ⚠ 대기열에 남겨 다음에 다시 지운다
            const kind = failureKind(error);

            failures[kind] = (failures[kind] ?? 0) + 1;
            failed += 1;
        }
    }

    if (skipped.length > 0)
    {
        console.warn(`[kernel] 지울 바이트 가운데 ${skipped.length}개는 남의 조직 키이거나 꼴이 틀리거나 아직 쓰는 키라 지우지 않고 대기열에서만 뺐어요(${config.tenantId})`);
    }

    const cleared = await config.store.clearByteSweep(config.tenantId, [...removed, ...skipped]);

    return { swept: Math.min(removed.length, cleared), skipped: skipped.length, failed, failures };
};

/**
 * 서버가 뜰 때 조직마다 대기열을 비운다. 한 번에 `ROUND` 개씩 판정하고, 더 읽을 것이 없거나 하나라도 지우지 못하면 그 조직은 멈춘다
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

                if (round.failed > 0 || round.swept + round.skipped === 0)
                {
                    if (swept > 0 || round.failed > 0)
                    {
                        const reasons = Object.entries(round.failures).map(([kind, count]) => `${kind} ×${count}`).join(", ");

                        console.log(`[kernel] 지울 바이트를 지웠어요(${config.tenantId}): 지움 ${swept} · 지우지 못함 ${round.failed}${reasons === "" ? "" : `(${reasons})`}`);
                    }

                    return;
                }
            }
        }
        catch (error)
        {
            console.error(`[kernel] 지울 바이트를 지우지 못했어요(${config.tenantId}): ${failureKind(error)}`);
        }
    });
};
