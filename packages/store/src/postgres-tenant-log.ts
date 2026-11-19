import { TENANT_EVENT_KINDS, type TenantEvent, type TenantEventKind, type TenantLogStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 이벤트 로그와 소비자의 커서(`os.tenant_log_head` · `os.tenant_event` · `os.tenant_log_cursor`, `20261119000000`).
 * `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ **덧붙이기는 한 문장이다.** 머리 줄을 upsert 로 올리면 그 줄이 커밋까지 잠기고, 같은 문장에서 그 번호로 이벤트를 넣는다. 같은 조직의 다음 덧붙이기는
 *    그 잠금을 기다리므로 번호의 차례와 커밋의 차례가 같다. 그래서 `seq > 커서` 로 읽어도 늦게 커밋된 줄을 건너뛰지 않는다.
 * ⚠ 「다시 맞추기」는 번호의 빈틈으로 안다. 커서가 머리보다 앞서거나, 커서가 머리보다 뒤인데 바로 다음 번호의 줄이 없으면 지운 것이다.
 * ⚠ 커서는 저장된 값이 `from` 일 때만 고친다. 줄이 없으면 `from` 이 0 일 때만 넣고, 함께 넣으면 뒤의 것은 충돌해 고치기 조건에 걸린다.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_LIMIT = 100;

interface EventRow
{
    seq: string;
    at: Date;
    kind: string;
    topics: Array<string>;
}

const isKind = (kind: string): kind is TenantEventKind => TENANT_EVENT_KINDS.some((each) => each === kind);

// ⚠ 이 코드가 모르는 종류(뒤에 더한 종류를 앞선 코드가 읽을 때)는 건너뛴다. 번호의 빈틈은 「다시 맞추기」의 판정에 쓰지 않고, 받는 쪽은 `through` 로 커서를 옮겨 그 줄을 지나간다
const toEvent = (row: EventRow): ReadonlyArray<TenantEvent> =>
    isKind(row.kind) ? [{ seq: Number(row.seq), at: iso(row.at), kind: row.kind, topics: row.topics }] : [];

export const postgresTenantLog = ({ rows }: Database): TenantLogStore => ({
    appendTenantEvent: async (tenantId, event) =>
    {
        const [row] = await rows<EventRow>(
            `with head as (
                 insert into os.tenant_log_head as current (tenant_id, seq) values ($1, 1)
                 on conflict (tenant_id) do update set seq = current.seq + 1
                 returning seq
             )
             insert into os.tenant_event (tenant_id, seq, at, kind, topics)
             select $1, head.seq, $2, $3, $4 from head
             returning seq, at, kind, topics`,
            [tenantId, event.at, event.kind, [...event.topics]],
        );

        if (row === undefined)
        {
            throw new Error("이벤트를 로그에 덧붙이지 못했어요");
        }

        return { seq: Number(row.seq), at: iso(row.at), kind: event.kind, topics: row.topics };
    },
    readTenantEvents: async (tenantId, after, limit = DEFAULT_LIMIT) =>
    {
        if (!UUID.test(tenantId))
        {
            return { events: [], head: 0, reset: after > 0, through: after };
        }

        const [state] = await rows<{ head: string; next: boolean }>(
            `select coalesce((select seq from os.tenant_log_head where tenant_id = $1), 0) as head,
                    exists (select 1 from os.tenant_event where tenant_id = $1 and seq = $2::bigint + 1) as next`,
            [tenantId, after],
        );
        const head = Number(state?.head ?? 0);
        const reset = after > head || (after < head && state?.next !== true);

        if (reset)
        {
            return { events: [], head, reset, through: after };
        }

        const events = await rows<EventRow>(
            "select seq, at, kind, topics from os.tenant_event where tenant_id = $1 and seq > $2 order by seq limit $3",
            [tenantId, after, Math.max(0, limit)],
        );

        const through = events.length === 0 ? after : Number(events[events.length - 1]?.seq ?? after);

        return { events: events.flatMap(toEvent), head: Math.max(head, through), reset: false, through };
    },
    // ⚠ 지운 줄을 돌려받지 않고 DB 에서 센다. 7일 치를 처음 지울 때 줄이 많아도 서버로 실어 오지 않는다
    pruneTenantEvents: async (before) =>
        Number((await rows<{ removed: string }>("with removed as (delete from os.tenant_event where at < $1 returning 1) select count(*) as removed from removed", [before]))[0]?.removed ?? 0),
    readLogCursor: async (consumer, tenantId) =>
    {
        if (!UUID.test(tenantId))
        {
            return 0;
        }

        const [row] = await rows<{ seq: string }>("select seq from os.tenant_log_cursor where consumer = $1 and tenant_id = $2", [consumer, tenantId]);

        return Number(row?.seq ?? 0);
    },
    advanceLogCursor: async (consumer, tenantId, from, to) =>
    {
        if (!UUID.test(tenantId))
        {
            return false;
        }

        // ⚠ 줄이 없을 때는 0 에서만 넘길 수 있어 넣는다. 함께 넣으면 뒤의 것은 충돌해 고치기 조건(`seq = 0`)에 걸린다
        const moved = from === 0
            ? await rows<{ seq: string }>(
                `insert into os.tenant_log_cursor as current (consumer, tenant_id, seq) values ($1, $2, $3)
                 on conflict (consumer, tenant_id) do update set seq = excluded.seq where current.seq = 0
                 returning seq`,
                [consumer, tenantId, to],
            )
            : await rows<{ seq: string }>("update os.tenant_log_cursor set seq = $4 where consumer = $1 and tenant_id = $2 and seq = $3 returning seq", [consumer, tenantId, from, to]);

        return moved.length > 0;
    },
});
