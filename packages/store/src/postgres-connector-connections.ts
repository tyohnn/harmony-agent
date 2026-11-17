import type { ConnectorConnection, ReconnectReason } from "@os-playground/apps";
import type { ConnectorConnectionStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 커넥터 연결(B2). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 봉인한 텍스트(sealed · pending)은 풀지 않고 받은 그대로 적고 돌려준다. 받지 않은 칸은 null 로 덮는다.
 * ⚠ 잠금은 트랜잭션 하나의 advisory lock 이다(`postgres-app-credentials.ts` 와 같은 이유). 기다림은 15초까지다.
 * ⚠ 프로필 번호는 uuid 칸이다. uuid 가 아닌 번호로 찾으면 없는 것으로 답한다.
 */
const LOCK_TIMEOUT = "15s";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ConnectionRow
{
    connector_id: string;
    publisher_id: string;
    status: ConnectorConnection["status"];
    reason: ReconnectReason | null;
    issuer: string | null;
    client_id: string | null;
    resource: string | null;
    scope: string | null;
    expires_at: Date | null;
    sealed: string | null;
    pending: string | null;
    created_at: Date;
    updated_at: Date;
}

const toConnection = (row: ConnectionRow): ConnectorConnection => ({
    connectorId: row.connector_id,
    publisherId: row.publisher_id,
    status: row.status,
    ...(row.reason === null ? {} : { reason: row.reason }),
    ...(row.issuer === null ? {} : { issuer: row.issuer }),
    ...(row.client_id === null ? {} : { clientId: row.client_id }),
    ...(row.resource === null ? {} : { resource: row.resource }),
    ...(row.scope === null ? {} : { scope: row.scope }),
    ...(row.expires_at === null ? {} : { expiresAt: iso(row.expires_at) }),
    ...(row.sealed === null ? {} : { sealed: row.sealed }),
    ...(row.pending === null ? {} : { pending: row.pending }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

export const postgresConnectorConnections = ({ rows, transaction }: Database): ConnectorConnectionStore => ({
    lockConnectorConnection: async <T>(connectorId: string, publisherId: string, work: () => Promise<T>): Promise<T> =>
        transaction(async (client) =>
        {
            await client.query(`set local lock_timeout = '${LOCK_TIMEOUT}'`);
            await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`os.connector_connection/${connectorId}/${publisherId}`]);

            return work();
        }),
    saveConnectorConnection: async (connection) =>
    {
        if (!UUID.test(connection.publisherId))
        {
            return undefined;
        }

        const [row] = await rows<ConnectionRow>(
            `insert into os.connector_connection (connector_id, publisher_id, status, reason, issuer, client_id, resource, scope, expires_at, sealed, pending, created_at, updated_at)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12
             where exists (select 1 from os.connector where id = $1)
             on conflict (connector_id, publisher_id) do update set
                 status = excluded.status, reason = excluded.reason, issuer = excluded.issuer, client_id = excluded.client_id,
                 resource = excluded.resource, scope = excluded.scope, expires_at = excluded.expires_at,
                 sealed = excluded.sealed, pending = excluded.pending, updated_at = excluded.updated_at
             returning *`,
            [
                connection.connectorId,
                connection.publisherId,
                connection.status,
                connection.reason ?? null,
                connection.issuer ?? null,
                connection.clientId ?? null,
                connection.resource ?? null,
                connection.scope ?? null,
                connection.expiresAt ?? null,
                connection.sealed ?? null,
                connection.pending ?? null,
                connection.now,
            ],
        );

        return row === undefined ? undefined : toConnection(row);
    },
    getConnectorConnection: async (connectorId, publisherId) =>
    {
        if (!UUID.test(publisherId))
        {
            return undefined;
        }

        const [row] = await rows<ConnectionRow>("select * from os.connector_connection where connector_id = $1 and publisher_id = $2", [connectorId, publisherId]);

        return row === undefined ? undefined : toConnection(row);
    },
    deleteConnectorConnection: async (connectorId, publisherId) =>
        UUID.test(publisherId) && (await rows<{ connector_id: string }>("delete from os.connector_connection where connector_id = $1 and publisher_id = $2 returning connector_id", [connectorId, publisherId])).length > 0,
});
