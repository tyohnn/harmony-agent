import type { AppInstallation } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import { legacySkillRename, orgAppIdFor } from "./org-app";
import type { OrgSkill } from "./skill";
import type { StoredToggle } from "./store-toggles";

/**
 * 옛 독립 스킬을 조직 앱으로 옮기기(2026-11-16). 파일 DB 가 열 때마다 호출하고, Postgres 는 같은 일을 마이그레이션(`20261116000000_org_app.sql`)이 한다.
 *
 * ⚠ **스킬 하나가 조직 앱 하나다.** 앱 번호는 스킬 이름에서 짓고(`orgAppIdFor`), 그 조직에 같은 번호의 설치가 있으면 스킬 번호로 꼬리를 붙인다.
 *    보관한 스킬은 보관한 조직 앱이 된다. 만든 차례(만든 때 → 번호)로 지어 열 때마다 같은 번호가 선다.
 * ⚠ 끈 줄의 `org:<이름>` 은 `<앱 번호>:<이름>` 으로 바꾼다. 옮길 스킬이 없는 줄은 그대로 둔다(정의 · 끈 줄은 외래 키가 아니다).
 * ⚠ 이미 옮긴 스킬(`appId` 가 있다)은 건드리지 않는다. 두 번 호출해도 같다.
 */
export type LegacyOrgSkill = Omit<OrgSkill, "appId"> & { readonly appId?: string };

export interface LegacyLedger
{
    readonly appInstallations: Readonly<Record<string, AppInstallation>>;
    readonly orgSkills: Readonly<Record<string, LegacyOrgSkill>>;
    readonly turnedOff: Readonly<Record<string, StoredToggle>>;
}

/** 메모리 DB 의 키 꼴(`memory-app-installations.ts` · `memory-toggles.ts`)과 같다 */
const installKey = (tenantId: string, appId: string): string => `${tenantId}/${appId}`;

const toggleKey = (row: StoredToggle): string => JSON.stringify([row.tenantId, row.seat, row.kind, row.id]);

const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export const withOrgApps = (ledger: LegacyLedger): Pick<LedgerState, "appInstallations" | "orgSkills" | "turnedOff"> =>
{
    const appInstallations: Record<string, AppInstallation> = { ...ledger.appInstallations };
    const orgSkills: Record<string, OrgSkill> = {};
    const legacy = Object.values(ledger.orgSkills)
        .filter((skill) => skill.appId === undefined)
        .sort((left, right) => byteOrder(left.createdAt, right.createdAt) || byteOrder(left.id, right.id));

    for (const skill of Object.values(ledger.orgSkills))
    {
        if (skill.appId !== undefined)
        {
            orgSkills[skill.id] = { ...skill, appId: skill.appId };
        }
    }

    for (const skill of legacy)
    {
        const taken = Object.values(appInstallations).filter((row) => row.tenantId === skill.tenantId).map((row) => row.manifest.id);
        const appId = orgAppIdFor(skill.name, skill.id, taken);

        appInstallations[installKey(skill.tenantId, appId)] = {
            tenantId: skill.tenantId,
            manifest: { id: appId, name: skill.name, permissions: [] },
            source: { kind: "org", createdBy: skill.createdBy, ...(skill.archived ? { archived: true } : {}) },
            installedAt: skill.createdAt,
            updatedAt: skill.createdAt,
        };
        orgSkills[skill.id] = { ...skill, appId };
    }

    const renames = new Map<string, (id: string) => string>();
    const renameIn = (tenantId: string): ((id: string) => string) =>
    {
        const found = renames.get(tenantId);

        if (found !== undefined)
        {
            return found;
        }

        const made = legacySkillRename(Object.values(orgSkills).filter((skill) => skill.tenantId === tenantId));

        renames.set(tenantId, made);

        return made;
    };
    const turnedOff = Object.fromEntries(Object.values(ledger.turnedOff).map((row) =>
    {
        const next = row.kind === "skill" ? { ...row, id: renameIn(row.tenantId)(row.id) } : row;

        return [toggleKey(next), next];
    }));

    return { appInstallations, orgSkills, turnedOff };
};
