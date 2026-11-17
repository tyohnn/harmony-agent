import type { ProxyTurnStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 대리 창구 턴 DB(`os.proxy_turn`, `20261107001000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 봉인한 텍스트는 그대로 넣고 그대로 돌려준다. 풀지 않는다.
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 턴을 열 때 그 조직의 만료가 지난 턴을 모두 삭제한다.
 *   봉인한 텍스트라도 버려진 세션의 비밀이 DB 에 오래 남지 않게 한다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const postgresProxyTurns = ({ rows }: Database): ProxyTurnStore => ({
    openProxyTurn: async (tenantId, turn) =>
    {
        if (!UUID.test(turn.turnId) || !UUID.test(turn.sessionId))
        {
            return false;
        }

        await rows("delete from os.proxy_turn where tenant_id = $1 and expires_at <= now()", [tenantId]);

        const inserted = await rows<{ id: string }>(
            `insert into os.proxy_turn (id, tenant_id, session_id, sealed, expires_at)
             select $1, session.tenant_id, session.id, $4, $5
             from os.session as session
             where session.tenant_id = $2 and session.id = $3
             on conflict (id) do nothing
             returning id`,
            [turn.turnId, tenantId, turn.sessionId, turn.sealed, turn.expiresAt],
        );

        return inserted.length > 0;
    },
    getProxyTurn: async (tenantId, sessionId, turnId, now) =>
    {
        if (!UUID.test(turnId) || !UUID.test(sessionId))
        {
            return undefined;
        }

        const [row] = await rows<{ id: string; session_id: string; sealed: string; expires_at: Date }>(
            "select id, session_id, sealed, expires_at from os.proxy_turn where tenant_id = $1 and session_id = $2 and id = $3 and expires_at > $4",
            [tenantId, sessionId, turnId, iso(now)],
        );

        return row === undefined ? undefined : { turnId: row.id, sessionId: row.session_id, sealed: row.sealed, expiresAt: iso(row.expires_at) };
    },
    closeProxyTurn: async (tenantId, turnId) =>
    {
        if (UUID.test(turnId))
        {
            await rows("delete from os.proxy_turn where tenant_id = $1 and id = $2", [tenantId, turnId]);
        }
    },
});
