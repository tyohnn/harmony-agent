import { connectorKey, type Connector, type Publisher } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import { memoryAppEvals, type AppEvalMethods } from "./memory-app-evals";
import { memoryAppStore, type AppStoreMethods } from "./memory-app-store";
import type { MarketplaceStore } from "./store-marketplace";

/**
 * 메모리 DB 의 앱 스토어 표(7c). 조직을 가리지 않는 전역 표다. Postgres 의 유일 제약(사람 하나에 프로필 하나 · 정준 주소 · 슬러그)과 같은 규칙을
 * 여기서 지킨다.
 *
 * ⚠ 커넥터의 목록은 슬러그의 바이트 차례다. Postgres 는 `order by slug collate "C"` 로 같게 세운다.
 */
const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const memoryConnectors = (state: LedgerState, save: () => void): Omit<MarketplaceStore, AppStoreMethods | AppEvalMethods> => ({
    savePublisher: async (publisher) =>
    {
        const taken = Object.values(state.publishers).find((row) => row.userId === publisher.userId && row.id !== publisher.id);

        if (taken !== undefined)
        {
            return { ok: false, reason: "user-taken" };
        }

        const found = state.publishers[publisher.id];
        const { now, ...fields } = publisher;
        const record: Publisher = { ...fields, verified: found?.verified ?? false, createdAt: found?.createdAt ?? now, updatedAt: now };

        state.publishers[publisher.id] = record;
        save();

        return { ok: true, publisher: structuredClone(record) };
    },
    getPublisher: async (id) =>
    {
        const found = state.publishers[id];

        return found === undefined ? undefined : structuredClone(found);
    },
    publisherOfUser: async (userId) =>
    {
        const found = Object.values(state.publishers).find((row) => row.userId === userId);

        return found === undefined ? undefined : structuredClone(found);
    },

    saveConnector: async (connector) =>
    {
        const key = connectorKey(connector.url);

        if (key === undefined)
        {
            return { ok: false, reason: "invalid-url" };
        }

        const others = Object.values(state.connectors).filter((row) => row.id !== connector.id);

        if (others.some((row) => connectorKey(row.url) === key))
        {
            return { ok: false, reason: "url-taken" };
        }

        if (others.some((row) => row.slug === connector.slug))
        {
            return { ok: false, reason: "slug-taken" };
        }

        const { now, ...fields } = connector;
        const record: Connector = { ...structuredClone(fields), createdAt: state.connectors[connector.id]?.createdAt ?? now, updatedAt: now };

        state.connectors[connector.id] = record;
        save();

        return { ok: true, connector: structuredClone(record) };
    },
    getConnector: async (id) =>
    {
        const found = state.connectors[id];

        return found === undefined ? undefined : structuredClone(found);
    },
    connectorBySlug: async (slug) =>
    {
        const found = Object.values(state.connectors).find((row) => row.slug === slug);

        return found === undefined ? undefined : structuredClone(found);
    },
    connectorByUrl: async (url) =>
    {
        const key = connectorKey(url);
        const found = key === undefined ? undefined : Object.values(state.connectors).find((row) => connectorKey(row.url) === key);

        return found === undefined ? undefined : structuredClone(found);
    },
    listConnectors: async (filter = {}) =>
        Object.values(state.connectors)
            .filter((row) => filter.owner === undefined
                || (filter.owner.kind === "platform" ? row.owner.kind === "platform" : row.owner.kind === "publisher" && row.owner.publisherId === filter.owner.publisherId))
            .sort((left, right) => byteOrder(left.slug, right.slug))
            .map((row) => structuredClone(row)),
    deleteConnector: async (id) =>
    {
        if (state.connectors[id] === undefined)
        {
            return false;
        }

        delete state.connectors[id];
        delete state.connectorScans[id];

        for (const key of Object.keys(state.connectorConnections).filter((each) => each.startsWith(`${id}/`)))
        {
            delete state.connectorConnections[key];
        }
        save();

        return true;
    },

    addConnectorScan: async (scan) =>
    {
        if (state.connectors[scan.connectorId] === undefined)
        {
            return undefined;
        }

        const record = structuredClone(scan);

        state.connectorScans[scan.connectorId] = [...(state.connectorScans[scan.connectorId] ?? []), record];
        save();

        return structuredClone(record);
    },
    latestConnectorScan: async (connectorId) =>
    {
        const scans = state.connectorScans[connectorId] ?? [];
        const latest = scans.reduce<(typeof scans)[number] | undefined>((best, scan) => (best === undefined || scan.at >= best.at ? scan : best), undefined);

        return latest === undefined ? undefined : structuredClone(latest);
    },
});

export const memoryMarketplace = (state: LedgerState, save: () => void): MarketplaceStore => ({
    ...memoryConnectors(state, save),
    ...memoryAppStore(state, save),
    ...memoryAppEvals(state, save),
});
