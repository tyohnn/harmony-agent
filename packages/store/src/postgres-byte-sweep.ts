import type { ByteSweepStore } from "@os-playground/agents";

import type { Database } from "./postgres-db";

/**
 * Postgres DB 의 지울 바이트의 대기열(`os.byte_sweep`, `20261123001000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 줄은 (조직, 키)가 기본 키라 다시 넣으면 `on conflict do nothing` 으로 처음 넣은 때가 남는다.
 * ⚠ 마이그레이션이 팀 공간의 버전이 가리키던 키를 처음 채웠다. 커널이 바이트 저장소에서 지운 뒤 뺀다(`packages/kernel` 의 `sweepBytes`).
 */
export const postgresByteSweep = ({ rows }: Database): ByteSweepStore => ({
    queueByteSweep: async (tenantId, keys, now) =>
    {
        if (keys.length > 0)
        {
            await rows(
                "insert into os.byte_sweep (tenant_id, key, queued_at) select $1, key, $3 from unnest($2::text[]) as key on conflict do nothing",
                [tenantId, [...keys], now],
            );
        }
    },
    listByteSweep: async (tenantId, limit) =>
        (await rows<{ key: string }>(
            "select key from os.byte_sweep where tenant_id = $1 order by queued_at, key collate \"C\" limit $2",
            [tenantId, Math.max(0, limit)],
        )).map((row) => row.key),
    clearByteSweep: async (tenantId, keys) =>
        keys.length === 0
            ? 0
            : (await rows("delete from os.byte_sweep where tenant_id = $1 and key = any($2::text[]) returning key", [tenantId, [...keys]])).length,
});
