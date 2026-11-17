import type { ConnectorConnection } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import { keyedLock } from "./memory-app-credentials";
import type { ConnectorConnectionStore } from "./store-connector-connections";

/**
 * 메모리 DB 의 커넥터 연결(B2). 키는 `<커넥터>/<프로필>` 이라 커넥터 하나 · 프로필 하나에 한 줄이다. Postgres 의 기본 키와 같은 규칙이다.
 *
 * ⚠ 봉인한 텍스트는 풀지 않는다. 받지 않은 칸은 비운다(흐름을 마친 뒤 `pending` 을 빼고 적으면 흐름이 삭제된다).
 * ⚠ 잠금은 이 DB 안에서만 지킨다(`memory-app-credentials.ts` 와 같다).
 */
const keyOf = (connectorId: string, publisherId: string): string => `${connectorId}/${publisherId}`;

export const memoryConnectorConnections = (state: LedgerState, save: () => void): ConnectorConnectionStore =>
{
    const lock = keyedLock();

    return {
        lockConnectorConnection: async (connectorId, publisherId, work) => lock(keyOf(connectorId, publisherId), work),
        saveConnectorConnection: async (connection) =>
        {
            if (state.connectors[connection.connectorId] === undefined)
            {
                return undefined;
            }

            const key = keyOf(connection.connectorId, connection.publisherId);
            const record: ConnectorConnection = {
                connectorId: connection.connectorId,
                publisherId: connection.publisherId,
                status: connection.status,
                ...(connection.reason === undefined ? {} : { reason: connection.reason }),
                ...(connection.issuer === undefined ? {} : { issuer: connection.issuer }),
                ...(connection.clientId === undefined ? {} : { clientId: connection.clientId }),
                ...(connection.resource === undefined ? {} : { resource: connection.resource }),
                ...(connection.scope === undefined ? {} : { scope: connection.scope }),
                ...(connection.expiresAt === undefined ? {} : { expiresAt: connection.expiresAt }),
                ...(connection.sealed === undefined ? {} : { sealed: connection.sealed }),
                ...(connection.pending === undefined ? {} : { pending: connection.pending }),
                createdAt: state.connectorConnections[key]?.createdAt ?? connection.now,
                updatedAt: connection.now,
            };

            state.connectorConnections[key] = record;
            save();

            return structuredClone(record);
        },
        getConnectorConnection: async (connectorId, publisherId) =>
        {
            const found = state.connectorConnections[keyOf(connectorId, publisherId)];

            return found === undefined ? undefined : structuredClone(found);
        },
        deleteConnectorConnection: async (connectorId, publisherId) =>
        {
            const key = keyOf(connectorId, publisherId);

            if (state.connectorConnections[key] === undefined)
            {
                return false;
            }

            delete state.connectorConnections[key];
            save();

            return true;
        },
    };
};
