import type { AttachItem, Attachment, AttachTarget, NewAttachment } from "./attachment";
import type { NewOrgSkill, NewSkillVersion, OrgSkill, SkillVersion, VersionStatus } from "./skill";
import type { SkillReview } from "./skill-review";

/**
 * 장부의 포트 가운데 붙이기와 독립 스킬(2026-11-06). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 장부는 참조가 맞는지만 지킨다. 붙이는 자리가 이 조직의 팀 · 프로젝트 · 배포이고, 붙일 것이 이 조직이 설치한 앱이거나 보관하지 않은 스킬인지다.
 *    누가 붙일 수 있는지는 도메인의 `attachVerdict` 가, 스킬의 글이 서는지는 `skillIssue` 가 판정하고 커널이 그 판정을 지난 것만 적는다.
 * ⚠ 앱을 지우면(`deleteAppInstallation`) 그 앱에 붙인 줄도, 스킬을 보관하면 그 스킬에 붙인 줄도 함께 사라진다. 사라진 것을 싣는 일이 없게 하려는 것이다.
 * ⚠ 새 판의 상태는 장부가 정한다. 사람이 올린 판은 곧바로 승인한 판이고 에이전트가 올린 판은 제안이다(`statusOfNew`). 에이전트가 승인한 판을 세우는 길을 두지 않는다.
 * ⚠ 제안이 승인한 판이 되는 길은 둘이다. 사람이 정하거나(`decideSkillVersion`), 리뷰어의 점검이 지나는 것이다(`recordSkillReview` 의 `approve`).
 */
export interface AttachmentStore
{
    /**
     * 붙인다. 같은 자리에 같은 것이 이미 붙어 있으면 처음 붙인 줄을 그대로 돌려준다. 자리나 붙일 것이 이 조직에 없거나, 붙인 사람이 이 조직의 사람이
     * 아니면 적지 않고 `undefined` 다
     */
    attach(tenantId: string, attachment: NewAttachment): Promise<Attachment | undefined>;
    /** 뗀다. 떼어 낸 줄이 있었으면 `true` 다 */
    detach(tenantId: string, target: AttachTarget, item: AttachItem): Promise<boolean>;
    /** 붙인 줄. 자리나 붙인 것으로 좁히고, 붙인 때의 차례이며 같은 때면 열쇠(`attachmentKey`)의 바이트 차례다 */
    listAttachments(tenantId: string, filter?: { readonly target?: AttachTarget; readonly item?: AttachItem }): Promise<ReadonlyArray<Attachment>>;

    /** 스킬을 세운다. 같은 이름이 이미 있으면 `name-taken` 이고(보관한 스킬의 이름도 쓰인 것으로 본다), 만든 사람이 이 조직의 사람이 아니면 `undefined` 다 */
    createSkill(tenantId: string, skill: NewOrgSkill): Promise<OrgSkill | "name-taken" | undefined>;
    getSkill(tenantId: string, id: string): Promise<OrgSkill | undefined>;
    /** 이 조직의 스킬. 보관한 것은 `archived: true` 를 줄 때만 싣고, 만든 차례다 */
    listSkills(tenantId: string, filter?: { readonly archived?: boolean }): Promise<ReadonlyArray<OrgSkill>>;
    /** 보관한다. 그 스킬에 붙인 줄도 지운다. 이미 보관했으면 그대로 돌려준다 */
    archiveSkill(tenantId: string, id: string): Promise<OrgSkill | undefined>;
    /** 새 판. 번호는 1 부터 차례로 붙는다(제안도 받는다). 없거나 보관한 스킬이거나 올린 이가 이 조직 사람 · 배포가 아니면 `undefined` 다 */
    addSkillVersion(tenantId: string, skillId: string, version: NewSkillVersion): Promise<SkillVersion | undefined>;
    getSkillVersion(tenantId: string, skillId: string, version: number): Promise<SkillVersion | undefined>;
    /** 번호 차례다 */
    listSkillVersions(tenantId: string, skillId: string): Promise<ReadonlyArray<SkillVersion>>;
    /** 제안을 정한다. 제안이 아니면 `not-proposed` 이고, 없으면 `undefined` 다. 두 사람이 겹쳐 정해도 한 번만 들어간다 */
    decideSkillVersion(tenantId: string, skillId: string, version: number, decision: { readonly status: Exclude<VersionStatus, "proposed">; readonly decidedBy: string; readonly now: string }): Promise<SkillVersion | "not-proposed" | undefined>;
    /** 아직 점검하지 않은 판. 보관하지 않은 스킬의 것이고 거절한 판은 뺀다(점검해도 쓸 데가 없다). 올린 때의 차례로 `limit` 개까지다 */
    listUnreviewedSkillVersions(tenantId: string, limit: number): Promise<ReadonlyArray<SkillVersion>>;
    /**
     * 점검을 적는다. 이미 점검한 판이면 `reviewed` 이고, 없으면 `undefined` 다. `approve` 이고 그 판이 아직 제안이면 승인한 판으로 세운다
     * (정한 사람은 없고 정한 때는 점검한 때다). 사람이 먼저 정한 제안은 상태를 바꾸지 않고 점검만 적는다
     */
    recordSkillReview(tenantId: string, skillId: string, version: number, review: SkillReview, approve: boolean): Promise<SkillVersion | "reviewed" | undefined>;
}
