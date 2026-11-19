import { principalOf, type SystemTurnRecord, type SystemTurnStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 `os` 창구 턴 DB(`os.system_turn` · `system_turn_call` · `system_turn_approval`, `20261106009000`). `postgres-store.ts` 가 같은 풀을
 * 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 호출과 허락은 그 조직의 턴을 선택하는 `select` 에서 넣으므로, 다른 조직의 턴 번호로는 넣는 줄이 없다.
 * ⚠ 꺼내기(`takeSystemCall` · `takeSystemApproval`)는 `delete … returning` 한 문장이다. 두 요청이 같은 줄을 함께 꺼내도 하나만 삭제한다.
 * ⚠ 턴을 열 때 그 세션의 만료가 지난 턴을 삭제한다. 함수가 죽어 삭제하지 못한 턴이 쌓이지 않게 한다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface TurnRow
{
    id: string;
    session_id: string;
    agent_instance_id: string;
    tools: Array<string>;
    principal: unknown;
    expires_at: Date;
}

const recordOf = (row: TurnRow): SystemTurnRecord | undefined =>
{
    const principal = principalOf(row.principal);

    return principal === undefined ? undefined : { turnId: row.id, sessionId: row.session_id, instanceId: row.agent_instance_id, tools: row.tools, principal, expiresAt: iso(row.expires_at) };
};

export const postgresSystemTurns = ({ rows }: Database): SystemTurnStore => ({
    openSystemTurn: async (tenantId, turn) =>
    {
        if (!UUID.test(turn.turnId) || !UUID.test(turn.sessionId))
        {
            return false;
        }

        await rows("delete from os.system_turn where tenant_id = $1 and session_id = $2 and expires_at <= now()", [tenantId, turn.sessionId]);

        const inserted = await rows<{ id: string }>(
            `insert into os.system_turn (id, tenant_id, session_id, agent_instance_id, tools, principal, expires_at)
             select $1, session.tenant_id, session.id, $4, $5::text[], $6::jsonb, $7
             from os.session as session
             where session.tenant_id = $2 and session.id = $3
             on conflict (id) do nothing
             returning id`,
            [turn.turnId, tenantId, turn.sessionId, turn.instanceId, [...turn.tools], JSON.stringify(turn.principal), turn.expiresAt],
        );

        return inserted.length > 0;
    },
    getSystemTurn: async (tenantId, sessionId, turnId, now) =>
    {
        if (!UUID.test(turnId) || !UUID.test(sessionId))
        {
            return undefined;
        }

        const [row] = await rows<TurnRow>(
            "select id, session_id, agent_instance_id, tools, principal, expires_at from os.system_turn where tenant_id = $1 and session_id = $2 and id = $3 and expires_at > $4",
            [tenantId, sessionId, turnId, iso(now)],
        );

        return row === undefined ? undefined : recordOf(row);
    },
    closeSystemTurn: async (tenantId, turnId) =>
    {
        if (UUID.test(turnId))
        {
            await rows("delete from os.system_turn where tenant_id = $1 and id = $2", [tenantId, turnId]);
        }
    },
    expectSystemCall: async (tenantId, turnId, toolUseId, key, held) =>
    {
        if (UUID.test(turnId))
        {
            await rows(
                `insert into os.system_turn_call (turn_id, tenant_id, tool_use_id, key, held)
                 select id, tenant_id, $3, $4, $5 from os.system_turn where tenant_id = $1 and id = $2
                 on conflict (turn_id, tool_use_id) do update set key = excluded.key, held = excluded.held`,
                [tenantId, turnId, toolUseId, key ?? null, held],
            );
        }
    },
    holdSystemCall: async (tenantId, turnId, toolUseId, held) =>
    {
        if (UUID.test(turnId))
        {
            await rows("update os.system_turn_call set held = $4 where tenant_id = $1 and turn_id = $2 and tool_use_id = $3", [tenantId, turnId, toolUseId, held]);
        }
    },
    settleSystemCall: async (tenantId, turnId, toolUseId) =>
    {
        if (UUID.test(turnId))
        {
            await rows("delete from os.system_turn_call where tenant_id = $1 and turn_id = $2 and tool_use_id = $3", [tenantId, turnId, toolUseId]);
        }
    },
    takeSystemCall: async (tenantId, turnId, toolUseId, key) =>
        UUID.test(turnId) && (await rows<{ tool_use_id: string }>(
            `delete from os.system_turn_call
             where tenant_id = $1 and turn_id = $2 and tool_use_id = $3 and not held and ($4::text is null or key = $4::text)
             returning tool_use_id`,
            [tenantId, turnId, toolUseId, key ?? null],
        )).length > 0,
    approveSystemCall: async (tenantId, turnId, key) =>
    {
        if (UUID.test(turnId))
        {
            await rows("insert into os.system_turn_approval (turn_id, tenant_id, key) select id, tenant_id, $3 from os.system_turn where tenant_id = $1 and id = $2", [tenantId, turnId, key]);
        }
    },
    takeSystemApproval: async (tenantId, turnId, key) =>
        UUID.test(turnId) && (await rows<{ id: string }>(
            `delete from os.system_turn_approval
             where id = (select id from os.system_turn_approval where tenant_id = $1 and turn_id = $2 and key = $3 order by id limit 1 for update skip locked)
             returning id`,
            [tenantId, turnId, key],
        )).length > 0,
});
