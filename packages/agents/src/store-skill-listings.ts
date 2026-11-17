/**
 * Store 포트 가운데 독립 스킬의 스토어 게시(2026-11-10). 조직의 독립 스킬을 스토어에 올리면 심사를 지나 모든 조직의 탐색에 서고, 다른 조직이
 * 「추가」하면 그 버전이 그 조직의 독립 스킬로 복사된다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **전역 표다.** 게시된 줄은 모든 조직이 읽는다. 올리고 거두는 일은 올린 조직의 것이라 그 조직으로 좁히고(`submitSkillListing` · `withdrawSkillListing`),
 *    심사(`decideSkillListing`)는 심사자 판정을 지난 커널만 호출한다.
 * ⚠ 버전의 텍스트는 올릴 때의 것을 줄에 그대로 담는다(텍스트 파일만). 올린 뒤에 원본 스킬이 바뀌어도 게시된 버전은 그대로다.
 * ⚠ 한 스킬은 심사 중이거나 게시된 줄이 하나뿐이다. 거절 · 거둔 뒤에는 다시 올릴 수 있다.
 * ⚠ 상태 이름은 마이그레이션의 검사 제약(`skill_listing_status_check`)과 짝이다.
 */
export type SkillListingStatus = "submitted" | "published" | "rejected" | "withdrawn";

export const SKILL_LISTING_STATUSES: ReadonlyArray<SkillListingStatus> = ["submitted", "published", "rejected", "withdrawn"];

export interface SkillListingFile
{
    readonly path: string;
    readonly content: string;
}

export interface SkillListing
{
    readonly id: string;
    /** 올린 조직 */
    readonly publisherTenantId: string;
    readonly sourceSkillId: string;
    readonly name: string;
    readonly description: string;
    /** 올릴 때의 원본 버전 번호 */
    readonly version: number;
    readonly files: ReadonlyArray<SkillListingFile>;
    readonly categories: ReadonlyArray<string>;
    readonly status: SkillListingStatus;
    readonly submittedBy: string;
    readonly submittedAt: string;
    readonly decidedBy?: string;
    readonly decidedAt?: string;
    /** 거절한 이유 */
    readonly reason?: string;
}

export interface NewSkillListing
{
    readonly id: string;
    readonly sourceSkillId: string;
    readonly name: string;
    readonly description: string;
    readonly version: number;
    readonly files: ReadonlyArray<SkillListingFile>;
    readonly categories: ReadonlyArray<string>;
    readonly submittedBy: string;
    readonly now: string;
}

export interface SkillListingStore
{
    /** 올린다. 그 스킬에 심사 중이거나 게시된 줄이 이미 있으면 `exists` */
    submitSkillListing(tenantId: string, input: NewSkillListing): Promise<SkillListing | "exists">;
    /** 모든 조직의 줄을 상태로 거른다. 올린 때의 턴이다 */
    listSkillListings(status: SkillListingStatus): Promise<ReadonlyArray<SkillListing>>;
    /** 올린 조직의 모든 줄 */
    listTenantSkillListings(tenantId: string): Promise<ReadonlyArray<SkillListing>>;
    getSkillListing(id: string): Promise<SkillListing | undefined>;
    /** 심사. 심사 중이 아니면 `not-submitted`, 없으면 `undefined` */
    decideSkillListing(id: string, decision: { readonly status: "published" | "rejected"; readonly by: string; readonly now: string; readonly reason?: string }): Promise<SkillListing | "not-submitted" | undefined>;
    /** 올린 조직이 거둔다. 올린 조직의 줄이 아니면 `undefined` */
    withdrawSkillListing(tenantId: string, id: string, now: string): Promise<SkillListing | undefined>;
    /** 이 조직이 게시된 줄을 추가했다고 적는다. 조직마다 한 번이고 처음이면 `true` */
    addSkillListing(tenantId: string, listingId: string, now: string): Promise<boolean>;
    /** 추가한 기록을 거둔다. 복사에 실패했을 때 되돌리려고 쓴다. 이 조직의 기록이 있었으면 `true` */
    removeSkillListingAdd(tenantId: string, listingId: string): Promise<boolean>;
    /** 이 조직이 추가한 줄의 번호들 */
    listTenantSkillAdds(tenantId: string): Promise<ReadonlyArray<string>>;
    /** 줄마다 추가한 조직의 수. 없으면 담지 않는다 */
    countSkillListingAdds(listingIds: ReadonlyArray<string>): Promise<Readonly<Record<string, number>>>;
}
