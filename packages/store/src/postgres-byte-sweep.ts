import type { ByteSweepStore } from "@os-playground/agents";

import type { Database } from "./postgres-db";

/**
 * Postgres DB 의 지울 바이트의 대기열(`os.byte_sweep`, `20261123001000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 줄은 (조직, 키)가 기본 키라 다시 넣으면 `on conflict do nothing` 으로 처음 넣은 때가 남는다.
 * ⚠ 읽을 때 그 조직의 지금 파일(`drive_file`)이나 버전(`drive_file_version`)이 아직 그 키를 가리키는지(`in_use`)를 함께 싣는다(보안 리뷰 2026-11-23).
 *    커널은 가리키는 키의 바이트를 지우지 않는다. 대기열은 서버가 뜰 때만 읽고 곧 비므로 `blob_key` 에 색인을 두지 않았다.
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
        (await rows<{ key: string; in_use: boolean }>(
            `select q.key,
                    exists (select 1 from os.drive_file f where f.tenant_id = q.tenant_id and f.blob_key = q.key)
                    or exists (select 1 from os.drive_file_version v where v.tenant_id = q.tenant_id and v.blob_key = q.key) as in_use
             from os.byte_sweep q
             where q.tenant_id = $1
             order by q.queued_at, q.key collate "C"
             limit $2`,
            [tenantId, Math.max(0, limit)],
        )).map((row) => ({ key: row.key, inUse: row.in_use })),
    clearByteSweep: async (tenantId, keys) =>
        keys.length === 0
            ? 0
            : (await rows("delete from os.byte_sweep where tenant_id = $1 and key = any($2::text[]) returning key", [tenantId, [...keys]])).length,
});
