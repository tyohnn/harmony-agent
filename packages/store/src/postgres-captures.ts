import type { CaptureKind, CaptureSource, CaptureStatus, CaptureStore, MemoryCapture } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 메모리 날것(`os.memory_capture`, `20261106004100`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 잡기는 질의 하나다. 선택할 줄을 `for update skip locked` 로 잡고 바로 바꾸므로, 서버 여럿이 함께 호출해도 한 날것을 한 번만 내준다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
interface CaptureRow
{
    id: string;
    tenant_id: string;
    kind: CaptureKind;
    text: string | null;
    source: CaptureSource;
    audience: MemoryCapture["audience"];
    agent_instance_id: string | null;
    origin_ref: string;
    status: CaptureStatus;
    attempts: number;
    error: string | null;
    created_at: Date;
    updated_at: Date;
    claimed_at: Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toCapture = (row: CaptureRow): MemoryCapture => ({
    id: row.id,
    tenantId: row.tenant_id,
    kind: row.kind,
    ...(row.text === null ? {} : { text: row.text }),
    source: row.source,
    audience: row.audience,
    ...(row.agent_instance_id === null ? {} : { instanceId: row.agent_instance_id }),
    originRef: row.origin_ref,
    status: row.status,
    attempts: row.attempts,
    ...(row.error === null ? {} : { error: row.error }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.claimed_at === null ? {} : { claimedAt: iso(row.claimed_at) }),
});

export const postgresCaptures = ({ rows }: Database): CaptureStore => ({
    addCapture: async (tenantId, capture) =>
    {
        if (!UUID.test(capture.id) || (capture.instanceId !== undefined && !UUID.test(capture.instanceId)))
        {
            return undefined;
        }

        const [row] = await rows<CaptureRow>(
            `insert into os.memory_capture (id, tenant_id, kind, text, source, audience, agent_instance_id, origin_ref, status, attempts, created_at, updated_at)
             select $1, $2, $3, $4, $5, $6, $7, $8, 'pending', 0, $9, $9
             where $7::uuid is null or exists (select 1 from os.agent_instance where tenant_id = $2 and id = $7)
             on conflict do nothing
             returning *`,
            [capture.id, tenantId, capture.kind, capture.text ?? null, JSON.stringify(capture.source), JSON.stringify(capture.audience), capture.instanceId ?? null, capture.originRef, capture.createdAt],
        );

        return row === undefined ? undefined : toCapture(row);
    },
    claimCaptures: async (tenantId, claim) =>
        (await rows<CaptureRow>(
            `update os.memory_capture set status = 'compiling', attempts = attempts + 1, claimed_at = $2, updated_at = $2
             where id in (
                 select id from os.memory_capture
                 where tenant_id = $1 and (status = 'pending' or (status = 'compiling' and claimed_at < $3))
                 order by created_at, id
                 limit $4
                 for update skip locked
             )
             returning *`,
            [tenantId, claim.now, claim.staleBefore, Math.max(claim.limit, 0)],
        )).map(toCapture).sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)),
    settleCapture: async (tenantId, id, settle) =>
        UUID.test(id) && (await rows<{ id: string }>(
            `update os.memory_capture set status = $3, updated_at = $4, error = $5, text = case when $3::text = 'pending' then text else null end
             where tenant_id = $1 and id = $2 and status = 'compiling' and claimed_at = $6
             returning id`,
            [tenantId, id, settle.status, settle.now, settle.error ?? null, settle.claimedAt],
        )).length > 0,
    listCaptures: async (tenantId, filter = {}) =>
        (await rows<CaptureRow>(
            "select * from os.memory_capture where tenant_id = $1 and ($2::text is null or status = $2) order by created_at desc, id desc limit $3",
            [tenantId, filter.status ?? null, filter.limit ?? 50],
        )).map(toCapture),
});
