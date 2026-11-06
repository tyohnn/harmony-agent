import type { AppInstallation } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import { dropAppAttachments } from "./memory-attachments";
import type { Store } from "./store";

export type AppInstallationLedger = Pick<Store, "saveAppInstallation" | "getAppInstallation" | "listAppInstallations" | "deleteAppInstallation">;

/**
 * 메모리 장부의 설치한 앱. 열쇠는 `<테넌트>/<앱>` 이라 테넌트 하나 · 앱 하나에 한 줄이다. Postgres 의 기본 키 `(tenant_id, app_id)` 와 같은
 * 규칙이다.
 *
 * ⚠ 목록은 처음 설치한 차례이고, 같은 때면 앱 번호의 바이트 차례다. Postgres 는 `order by installed_at, app_id collate "C"` 로 같게 세운다.
 */
const keyOf = (tenantId: string, appId: string): string => `${tenantId}/${appId}`;

const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export const memoryAppInstallations = (state: LedgerState, save: () => void): AppInstallationLedger => ({
    saveAppInstallation: async (tenantId, installation) =>
    {
        const key = keyOf(tenantId, installation.manifest.id);
        const record: AppInstallation = {
            tenantId,
            manifest: structuredClone(installation.manifest),
            ...(installation.source === undefined ? {} : { source: structuredClone(installation.source) }),
            installedAt: state.appInstallations[key]?.installedAt ?? installation.now,
            updatedAt: installation.now,
        };

        state.appInstallations[key] = record;
        save();

        return structuredClone(record);
    },
    getAppInstallation: async (tenantId, appId) =>
    {
        const found = state.appInstallations[keyOf(tenantId, appId)];

        return found === undefined ? undefined : structuredClone(found);
    },
    listAppInstallations: async (tenantId) =>
        Object.values(state.appInstallations)
            .filter((row) => row.tenantId === tenantId)
            .sort((left, right) => byteOrder(left.installedAt, right.installedAt) || byteOrder(left.manifest.id, right.manifest.id))
            .map((row) => structuredClone(row)),
    deleteAppInstallation: async (tenantId, appId) =>
    {
        const key = keyOf(tenantId, appId);

        if (state.appInstallations[key] === undefined)
        {
            return false;
        }

        delete state.appInstallations[key];
        // ⚠ 지운 앱에 붙인 줄도 함께 지운다. Postgres 의 외래 키(`on delete cascade`)와 같은 규칙이다
        dropAppAttachments(state, tenantId, appId);
        save();

        return true;
    },
});
