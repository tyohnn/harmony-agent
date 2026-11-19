import type { AppInstallation } from "@os-playground/apps";

import { inTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type AppInstallationLedger = Pick<Store, "saveAppInstallation" | "getAppInstallation" | "listAppInstallations" | "deleteAppInstallation" | "listAppInstallers">;

/**
 * 메모리 DB 의 사람이 추가한 앱(2026-11-18). 키는 `<테넌트>/<사람>/<앱>` 이라 (조직, 사람, 앱 번호)마다 한 줄이다. Postgres 의 기본 키
 * `(tenant_id, user_id, app_id)` 와 같은 규칙이다.
 *
 * ⚠ 목록은 처음 추가한 턴이고, 같은 때면 앱 번호의 바이트 차례다. Postgres 는 `order by installed_at, app_id collate "C"` 로 같게 세운다.
 * ⚠ 조직 앱의 등록 줄(`appInstallations`)은 여기서 읽거나 쓰지 않는다(`memory-org-skills.ts`).
 */
const keyOf = (tenantId: string, userId: string, appId: string): string => `${tenantId}/${userId}/${appId}`;

const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const ordered = (rows: ReadonlyArray<AppInstallation>): ReadonlyArray<AppInstallation> =>
    [...rows].sort((left, right) => byteOrder(left.installedAt, right.installedAt) || byteOrder(left.manifest.id, right.manifest.id) || byteOrder(left.userId ?? "", right.userId ?? "")).map((row) => structuredClone(row));

export const memoryAppInstallations = (state: LedgerState, save: () => void): AppInstallationLedger => ({
    saveAppInstallation: async (tenantId, userId, installation) =>
    {
        if (!inTenant(state, tenantId, { type: "user", userId }))
        {
            return undefined;
        }

        const key = keyOf(tenantId, userId, installation.manifest.id);
        const record: AppInstallation = {
            tenantId,
            userId,
            manifest: structuredClone(installation.manifest),
            ...(installation.source === undefined ? {} : { source: structuredClone(installation.source) }),
            installedAt: state.personApps[key]?.installedAt ?? installation.now,
            updatedAt: installation.now,
        };

        state.personApps[key] = record;
        save();

        return structuredClone(record);
    },
    getAppInstallation: async (tenantId, userId, appId) =>
    {
        const found = state.personApps[keyOf(tenantId, userId, appId)];

        return found === undefined ? undefined : structuredClone(found);
    },
    listAppInstallations: async (tenantId, userId) => ordered(Object.values(state.personApps).filter((row) => row.tenantId === tenantId && row.userId === userId)),
    deleteAppInstallation: async (tenantId, userId, appId) =>
    {
        const key = keyOf(tenantId, userId, appId);

        if (state.personApps[key] === undefined)
        {
            return false;
        }

        delete state.personApps[key];
        save();

        return true;
    },
    listAppInstallers: async (tenantId, appId) => ordered(Object.values(state.personApps).filter((row) => row.tenantId === tenantId && row.manifest.id === appId)),
});
