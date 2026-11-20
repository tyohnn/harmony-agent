import type { AppInstallation, AppManifest } from "@os-playground/apps";

import type { NewOrgApp } from "./org-app";
import type { NewOrgSkill, NewSkillVersion, OrgSkill, SkillVersion, VersionStatus } from "./skill";
import type { SkillReview } from "./skill-review";

/**
 * Store 포트 가운데 조직의 스킬(2026-11-06)과 그 스킬이 드는 조직 앱(2026-11-16). `Store` 가 이 포트를 함께 든다. 붙이기는 2026-11-11 에 걷었다(자리마다의 켜기 `store-toggles.ts` 로 갈음).
 *
 * ⚠ DB 는 참조가 맞는지만 지킨다. 스킬의 글이 서는지는 도메인의 `skillIssue` 가 판정하고 커널이 그 판정을 지난 것만 적는다.
 * ⚠ 새 버전의 상태는 DB 가 정한다. 사람이 올린 버전은 곧바로 승인한 버전이고 에이전트가 올린 버전은 제안이다(`statusOfNew`). 에이전트가 승인한 버전을 세우는 길을 두지 않는다.
 * ⚠ 제안이 승인한 버전이 되는 길은 둘이다. 사람이 정하거나(`decideSkillVersion`), 리뷰어의 점검이 지나는 것이다(`recordSkillReview` 의 `approve`).
 */
export interface OrgSkillStore
{
    /**
     * 조직 앱을 세운다(2026-11-16). 출처가 `org` 이고 서버가 없는 설치 한 줄이다. 그 조직에 같은 번호의 설치(조직 앱 · 보관한 조직 앱 포함)가 있으면
     * `id-taken` 이고, 만든 사람이 이 조직의 사람이 아니면 `undefined` 다
     */
    createOrgApp(tenantId: string, app: NewOrgApp): Promise<AppInstallation | "id-taken" | undefined>;
    /** 조직 앱을 보관하고 안의 스킬도 보관한다. 이미 보관했으면 그대로 돌려준다. 조직 앱이 아니면 `undefined` 다 */
    archiveOrgApp(tenantId: string, appId: string): Promise<AppInstallation | undefined>;
    /**
     * 조직 앱의 등록 줄(2026-11-18). 사람이 조직 앱을 추가한 줄(`saveAppInstallation`)과 따로, 조직에 하나인 줄이다. 조직 앱이 아니면 `undefined` 다
     */
    getOrgApp(tenantId: string, appId: string): Promise<AppInstallation | undefined>;
    /** 그 조직의 조직 앱 등록 줄. 보관한 것도 싣고, 만든 차례이고 같은 때면 앱 번호 차례다 */
    listOrgApps(tenantId: string): Promise<ReadonlyArray<AppInstallation>>;
    /**
     * 조직 앱에 커넥터를 이은 매니페스트를 적는다(2026-11-18). 출처는 `org` 그대로이고 만든 사람 · 만든 때는 두며, 번호와 이름은 등록 줄의 것이다.
     * 조직 앱이 아니거나 보관했으면 `undefined` 다
     */
    attachOrgAppServer(tenantId: string, appId: string, server: { readonly manifest: AppManifest; readonly connectorId: string; readonly values?: Readonly<Record<string, string>>; readonly now: string }): Promise<AppInstallation | undefined>;
    /**
     * 스킬을 세운다. 같은 이름이 이미 있으면 `name-taken` 이고(보관한 스킬의 이름도 쓰인 것으로 본다), 만든 사람이 이 조직의 사람이 아니거나
     * 넣을 앱이 그 조직의 보관하지 않은 조직 앱이 아니면 `undefined` 다
     */
    createSkill(tenantId: string, skill: NewOrgSkill): Promise<OrgSkill | "name-taken" | undefined>;
    getSkill(tenantId: string, id: string): Promise<OrgSkill | undefined>;
    /** 이 조직의 스킬. 보관한 것은 `archived: true` 를 줄 때만 싣고, 만든 차례다 */
    listSkills(tenantId: string, filter?: { readonly archived?: boolean }): Promise<ReadonlyArray<OrgSkill>>;
    /** 보관한다. 이미 보관했으면 그대로 돌려준다 */
    archiveSkill(tenantId: string, id: string): Promise<OrgSkill | undefined>;
    /** 새 버전. 번호는 1 부터 차례로 붙는다(제안도 받는다). 없거나 보관한 스킬이거나 올린 이가 이 조직 사람 · 고용한 에이전트가 아니면 `undefined` 다 */
    addSkillVersion(tenantId: string, skillId: string, version: NewSkillVersion): Promise<SkillVersion | undefined>;
    getSkillVersion(tenantId: string, skillId: string, version: number): Promise<SkillVersion | undefined>;
    /** 번호 차례다 */
    listSkillVersions(tenantId: string, skillId: string): Promise<ReadonlyArray<SkillVersion>>;
    /** 제안을 정한다. 제안이 아니면 `not-proposed` 이고, 없으면 `undefined` 다. 두 사람이 겹쳐 정해도 한 번만 들어간다 */
    decideSkillVersion(tenantId: string, skillId: string, version: number, decision: { readonly status: Exclude<VersionStatus, "proposed">; readonly decidedBy: string; readonly now: string }): Promise<SkillVersion | "not-proposed" | undefined>;
    /** 아직 점검하지 않은 버전. 보관하지 않은 스킬의 것이고 거절한 버전은 뺀다(점검해도 쓸 데가 없다). 올린 때의 차례로 `limit` 개까지다 */
    listUnreviewedSkillVersions(tenantId: string, limit: number): Promise<ReadonlyArray<SkillVersion>>;
    /**
     * 점검을 적는다. 이미 점검한 버전이면 `reviewed` 이고, 없으면 `undefined` 다. `approve` 이고 그 버전이 아직 제안이면 승인한 버전으로 세운다
     * (정한 사람은 없고 정한 때는 점검한 때다). 사람이 먼저 정한 제안은 상태를 바꾸지 않고 점검만 적는다
     */
    recordSkillReview(tenantId: string, skillId: string, version: number, review: SkillReview, approve: boolean): Promise<SkillVersion | "reviewed" | undefined>;
}
