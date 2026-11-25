import type { AgendaStore, SessionWake } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 세션을 잇는 예약(`os.session_wake`, `20261106005000`). 채널의 계획(`os.plan_item`)은 2026-11-23 에 뿌리 작업으로 옮겨
 * (`20261123002000_plan_items_to_tasks.sql`) 더 읽고 쓰지 않고, 표는 `20261124001000_drop_old_tables.sql` 이 지웠다. `postgres-store.ts` 가 같은 풀을 넘겨
 * 이 메서드들을 DB 에 펼친다. 규칙은 메모리 DB(`memory-agenda.ts`)와 같고 계약 테스트 한 벌로 잰다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
interface WakeRow
{
    id: string;
    tenant_id: string;
    session_id: string;
    agent_instance_id: string;
    prompt: string;
    at: Date;
    cron: string | null;
    timezone: string | null;
    status: SessionWake["status"];
    fired: number;
    created_at: Date;
    expires_at: Date | null;
    settled_at: Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value: string): boolean => UUID.test(value);

const toWake = (row: WakeRow): SessionWake => ({
    id: row.id,
    tenantId: row.tenant_id,
    sessionId: row.session_id,
    instanceId: row.agent_instance_id,
    prompt: row.prompt,
    at: iso(row.at),
    ...(row.cron === null || row.timezone === null ? {} : { schedule: { expression: row.cron, timezone: row.timezone } }),
    status: row.status,
    fired: row.fired,
    createdAt: iso(row.created_at),
    ...(row.expires_at === null ? {} : { expiresAt: iso(row.expires_at) }),
    ...(row.settled_at === null ? {} : { settledAt: iso(row.settled_at) }),
});

export const postgresAgenda = ({ rows }: Database): AgendaStore => ({
    scheduleSessionWake: async (tenantId, wake) =>
    {
        if (![wake.id, wake.sessionId, wake.instanceId].every(isUuid))
        {
            return undefined;
        }

        const [row] = await rows<WakeRow>(
            `insert into os.session_wake (id, tenant_id, session_id, agent_instance_id, prompt, at, cron, timezone, status, fired, created_at, expires_at)
             select $2, $1, $3, $4, $5, $6, $7, $8, 'pending', 0, $9, $10
             where exists (select 1 from os.session where tenant_id = $1 and id = $3)
               and exists (select 1 from os.agent_instance where tenant_id = $1 and id = $4)
             on conflict (id) do nothing
             returning *`,
            [tenantId, wake.id, wake.sessionId, wake.instanceId, wake.prompt, wake.at, wake.schedule?.expression ?? null, wake.schedule?.timezone ?? null, wake.createdAt, wake.expiresAt ?? null],
        );

        return row === undefined ? undefined : toWake(row);
    },
    listSessionWakes: async (tenantId, filter = {}) =>
    {
        if (filter.sessionId !== undefined && !isUuid(filter.sessionId))
        {
            return [];
        }

        return (await rows<WakeRow>(
            `select * from os.session_wake
             where tenant_id = $1 and ($2::uuid is null or session_id = $2) and ($3::text is null or status = $3)
             order by at, id`,
            [tenantId, filter.sessionId ?? null, filter.status ?? null],
        )).map(toWake);
    },
    dueSessionWakes: async (tenantId, now) =>
        (await rows<WakeRow>("select * from os.session_wake where tenant_id = $1 and status = 'pending' and at <= $2 order by at, id", [tenantId, now])).map(toWake),
    advanceSessionWake: async (tenantId, id, step) =>
    {
        if (!isUuid(id))
        {
            return undefined;
        }

        const [row] = step.next === undefined
            ? await rows<WakeRow>(
                `update os.session_wake set status = $4, fired = fired + (case when $4 = 'fired' then 1 else 0 end), settled_at = $5
                 where tenant_id = $1 and id = $2 and status = 'pending' and at = $3
                 returning *`,
                [tenantId, id, step.from, step.status, step.now],
            )
            : await rows<WakeRow>(
                `update os.session_wake set at = $4, fired = fired + 1
                 where tenant_id = $1 and id = $2 and status = 'pending' and at = $3
                 returning *`,
                [tenantId, id, step.from, step.next],
            );

        return row === undefined ? undefined : toWake(row);
    },
    cancelSessionWake: async (tenantId, sessionId, id, now) =>
    {
        if (!isUuid(id) || !isUuid(sessionId))
        {
            return undefined;
        }

        const [row] = await rows<WakeRow>(
            "update os.session_wake set status = 'cancelled', settled_at = $4 where tenant_id = $1 and session_id = $2 and id = $3 and status = 'pending' returning *",
            [tenantId, sessionId, id, now],
        );

        return row === undefined ? undefined : toWake(row);
    },
});
