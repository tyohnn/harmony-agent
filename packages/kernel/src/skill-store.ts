import { categoriesOf } from "@os-playground/apps";
import { canManageListing, currentVersionOf, listingFilesProblem, type SkillListing, type SkillListingFile } from "@os-playground/agents";

import { isReviewer } from "./app-submissions";
import { personOf, type KernelConfig } from "./config";
import { createOrgSkill } from "./org-skills";
import { skillFileBytes, skillFilesOf } from "./skill-folders";

/**
 * 독립 스킬의 스토어 게시(2026-11-10). 조직 소유자가 독립 스킬의 지금 버전을 올리고, 심사자가 게시하면 모든 조직의 탐색에 선다. 다른 조직의 소유자가
 * 「추가」하면 그 버전이 그 조직의 독립 스킬로 복사된다(승인한 첫 버전).
 *
 * ⚠ 올릴 때의 버전의 글을 줄에 그대로 담는다. 글 파일만 · 크기 한도는 도메인의 `listingFilesProblem` 이 정한다.
 * ⚠ 올리기 · 거두기 · 추가는 조직 소유자만 한다. 심사는 심사자(`isReviewer`)만 하고 거절에는 이유가 있어야 한다.
 * ⚠ 추가는 복사다. 이름이 이 조직에 이미 있으면 거절하고(`409`), 복사한 스킬은 원본과 이어지지 않는다.
 */
export type ListingOutcome<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 };

const refused = (reason: string, status: 400 | 403 | 404 | 409): { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 } => ({ ok: false, reason, status });

const ownerOf = (config: KernelConfig): { readonly userId: string } | undefined =>
{
    const person = personOf(config);

    return person !== undefined && config.principal.kind === "person" && canManageListing(config.principal.role) ? { userId: person.userId } : undefined;
};

/** 올린다. 조직 소유자가 이 조직의 독립 스킬의 지금 버전을 올린다 */
export const submitSkillToStore = async (skillId: string, categories: unknown, config: KernelConfig, now: Date = new Date()): Promise<ListingOutcome<SkillListing>> =>
{
    const owner = ownerOf(config);

    if (owner === undefined)
    {
        return refused("조직 소유자만 스토어에 올릴 수 있어요.", 403);
    }

    const skill = await config.store.getSkill(config.tenantId, skillId);

    if (skill === undefined || skill.archived)
    {
        return refused("스킬을 찾지 못했어요.", 404);
    }

    const versions = await config.store.listSkillVersions(config.tenantId, skillId);
    const number = currentVersionOf(versions);
    const version = versions.find((each) => each.version === number);

    if (version === undefined)
    {
        return refused("승인한 버전이 있어야 올릴 수 있어요.", 400);
    }

    const listed = skillFilesOf(version);
    const problem = listingFilesProblem(listed);

    if (problem !== undefined)
    {
        return refused(problem, 400);
    }

    const files: Array<SkillListingFile> = [];

    for (const file of listed)
    {
        const read = await skillFileBytes(version, file.path, config);

        if (read === undefined)
        {
            return refused(`파일을 읽지 못했어요: ${file.path}`, 400);
        }

        files.push({ path: file.path, content: new TextDecoder().decode(read.bytes) });
    }

    const made = await config.store.submitSkillListing(config.tenantId, {
        id: crypto.randomUUID(),
        sourceSkillId: skill.id,
        name: skill.name,
        description: version.description,
        version: version.version,
        files,
        categories: categoriesOf(categories),
        submittedBy: owner.userId,
        now: now.toISOString(),
    });

    return made === "exists" ? refused("이미 심사 중이거나 게시된 스킬이에요.", 409) : { ok: true, value: made };
};

/** 이 조직이 올린 줄 모두 */
export const myListings = (config: KernelConfig): Promise<ReadonlyArray<SkillListing>> => config.store.listTenantSkillListings(config.tenantId);

/** 올린 조직의 소유자가 거둔다 */
export const withdrawListing = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<ListingOutcome<SkillListing>> =>
{
    if (ownerOf(config) === undefined)
    {
        return refused("조직 소유자만 거둘 수 있어요.", 403);
    }

    const withdrawn = await config.store.withdrawSkillListing(config.tenantId, id, now.toISOString());

    return withdrawn === undefined ? refused("올라온 스킬을 찾지 못했어요.", 404) : { ok: true, value: withdrawn };
};

/** 심사를 기다리는 줄. 심사자만 본다 */
export const reviewQueue = async (config: KernelConfig): Promise<ListingOutcome<ReadonlyArray<SkillListing>>> =>
    isReviewer(config) ? { ok: true, value: await config.store.listSkillListings("submitted") } : refused("심사자만 볼 수 있어요.", 403);

/** 심사. 게시하거나 거절한다. 거절에는 이유가 있어야 한다 */
export const decideListing = async (id: string, decision: { readonly status: "published" | "rejected"; readonly reason?: string }, config: KernelConfig, now: Date = new Date()): Promise<ListingOutcome<SkillListing>> =>
{
    const person = personOf(config);

    if (person === undefined || !isReviewer(config))
    {
        return refused("심사자만 정할 수 있어요.", 403);
    }

    const reason = decision.reason?.trim();

    if (decision.status === "rejected" && (reason === undefined || reason === ""))
    {
        return refused("거절하는 이유를 적어 주세요.", 400);
    }

    const decided = await config.store.decideSkillListing(id, { status: decision.status, by: person.userId, now: now.toISOString(), ...(reason === undefined || reason === "" ? {} : { reason }) });

    if (decided === undefined)
    {
        return refused("올라온 스킬을 찾지 못했어요.", 404);
    }

    return decided === "not-submitted" ? refused("이미 게시했거나 거절한 스킬이에요.", 409) : { ok: true, value: decided };
};

/** 탐색에 서는 독립 스킬 한 줄. 게시된 줄과 추가한 조직의 수, 이 조직이 추가했는지다. 파일은 싣지 않는다 */
export interface StandaloneSkill
{
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly categories: ReadonlyArray<string>;
    readonly publisherTenantId: string;
    /** 올린 조직의 이름 */
    readonly publisherName: string;
    readonly version: number;
    readonly publishedAt: string;
    readonly adds: number;
    readonly added: boolean;
    readonly fileCount: number;
}

export const standaloneSkills = async (config: KernelConfig): Promise<ReadonlyArray<StandaloneSkill>> =>
{
    const published = await config.store.listSkillListings("published");
    const [adds, mine, tenants] = await Promise.all([config.store.countSkillListingAdds(published.map((row) => row.id)), config.store.listTenantSkillAdds(config.tenantId), config.store.listTenants()]);
    const names = new Map(tenants.map((tenant) => [tenant.id, tenant.name]));

    return published.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        categories: row.categories,
        publisherTenantId: row.publisherTenantId,
        publisherName: names.get(row.publisherTenantId) ?? "조직",
        version: row.version,
        publishedAt: row.decidedAt ?? row.submittedAt,
        adds: adds[row.id] ?? 0,
        added: mine.includes(row.id),
        fileCount: row.files.length,
    }));
};

/** 게시된 줄의 파일(내용 탭). 게시되지 않은 줄은 없다 */
export const standaloneFiles = async (id: string, config: Pick<KernelConfig, "store">): Promise<{ readonly name: string; readonly version: number; readonly files: ReadonlyArray<SkillListingFile> } | undefined> =>
{
    const found = await config.store.getSkillListing(id);

    return found === undefined || found.status !== "published" ? undefined : { name: found.name, version: found.version, files: found.files };
};

/** 게시된 줄을 이 조직의 독립 스킬로 복사한다. 조직 소유자만, 이름이 겹치면 거절한다 */
export const addStandaloneSkill = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<ListingOutcome<{ readonly skillId: string; readonly appId: string }>> =>
{
    if (ownerOf(config) === undefined)
    {
        return refused("조직 소유자만 추가할 수 있어요.", 403);
    }

    const found = await config.store.getSkillListing(id);

    if (found === undefined || found.status !== "published")
    {
        return refused("스토어에서 스킬을 찾지 못했어요.", 404);
    }

    // ⚠ 추가한 기록을 먼저 적고, 스킬을 만들지 못하면 거둔다. 스킬은 있는데 설치 수에 안 잡히는 쪽으로 어긋나지 않게 한다.
    //    이미 적혀 있으면(앞서 만들다 끊긴 뒤의 다시 하기) 그대로 만들러 간다
    // ⚠ 한 트랜잭션이 아니라 보상이다. 같은 조직의 소유자 둘이 동시에 호출하면 한쪽의 실패가 기록을 거둬 성공한 쪽의 설치 수가 빠질 수 있다(드문 경쟁이고 스킬은 그대로다)
    const recorded = await config.store.addSkillListing(config.tenantId, id, now.toISOString());
    const encoder = new TextEncoder();
    const created = await createOrgSkill(found.name, found.files.map((file) => ({ path: file.path, bytes: encoder.encode(file.content) })), config, now);

    if (!created.ok)
    {
        if (recorded)
        {
            await config.store.removeSkillListingAdd(config.tenantId, id);
        }

        return created.status === 409 ? refused(`이 조직에 「${found.name}」 이름의 스킬이 이미 있어요.`, 409) : refused(created.reason, created.status);
    }

    return { ok: true, value: { skillId: created.value.skill.id, appId: created.value.skill.appId } };
};
