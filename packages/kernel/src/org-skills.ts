import {
    canEditAppSkills,
    canManageSkill,
    frontmatterOf,
    orgAppIdFor,
    orgAppOf,
    currentVersionOf,
    decideRefusal,
    decideVerdict,
    type Actor,
    type SkillFile,
    type OrgSkill,
    type SkillVersion,
} from "@os-playground/agents";

import { rosterOf } from "./access";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import { addOrgApp, takenAppIds } from "./org-apps";
import { prepareFolder, skillFileBytes, skillFilesOf, storeBlobs, type SkillUpload } from "./skill-folders";

/**
 * 독립 스킬(2026-11-06). 앱에 속하지 않은 스킬이고 버전이 쌓이는 조직의 객체다. 글이 서는지는 도메인(`skillIssue`)이, 누가 정하는지는 `decideVerdict` 가 판정한다.
 *
 * ⚠ **사람이 올린 버전은 곧바로 서고, 에이전트가 올린 버전은 제안이다.** 상태는 DB 가 올린 이를 보고 정한다. 이 파일은 에이전트가 제안하는 길
 *    (`addOrgSkillVersion` 에 에이전트를 넘긴다)까지 받고, 에이전트가 호출하는 길은 시스템 도구 `skill.propose` 다.
 * ⚠ **버전은 폴더다**(2026-11-07). 글 하나를 받으면 `SKILL.md` 하나뿐인 폴더로 보고, 폴더의 바이트는 버전을 적기 전에 바이트 저장소에 둔다(`skill-folders.ts`).
 * ⚠ 한 스킬에 기다리는 제안은 `PENDING_PROPOSAL_LIMIT` 개까지다. 사람이 정하지 않은 제안이 쌓여 승인하는 사람을 덮지 않게 한다.
 */
/** 한 스킬에 사람이 정하기를 기다리는 제안을 둘 수 있는 수 */
export const PENDING_PROPOSAL_LIMIT = 10;

export type SkillOutcome<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 };

const refused = (reason: string, status: 400 | 403 | 404 | 409): { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 } => ({ ok: false, reason, status });

const humanOf = (config: KernelConfig): Actor | undefined =>
{
    const person = personOf(config);

    return person === undefined ? undefined : { type: "user", userId: person.userId };
};

export interface SkillSummary
{
    readonly skill: OrgSkill;
    /** 지금 버전의 번호. 승인한 버전이 없으면 없다 */
    readonly current?: number;
    readonly description?: string;
    /** 사람이 정하기를 기다리는 제안의 수 */
    readonly pending: number;
}

const summarize = async (skill: OrgSkill, config: KernelConfig): Promise<SkillSummary> =>
{
    const versions = await config.store.listSkillVersions(config.tenantId, skill.id);
    const current = currentVersionOf(versions);
    const found = versions.find((each) => each.version === current);

    return { skill, ...(current === undefined ? {} : { current }), ...(found === undefined ? {} : { description: found.description }), pending: versions.filter((each) => each.status === "proposed").length };
};

export const listOrgSkills = async (config: KernelConfig, options: { readonly archived?: boolean } = {}): Promise<ReadonlyArray<SkillSummary>> =>
    Promise.all((await config.store.listSkills(config.tenantId, options)).map((skill) => summarize(skill, config)));

export interface SkillDetail extends SkillSummary
{
    readonly versions: ReadonlyArray<SkillVersion>;
}

export const orgSkillDetail = async (id: string, config: KernelConfig): Promise<SkillDetail | undefined> =>
{
    const skill = await config.store.getSkill(config.tenantId, id);

    if (skill === undefined)
    {
        return undefined;
    }

    // ⚠ 폴더를 받기 전의 버전도 화면이 트리로 그리도록 `SKILL.md` 하나를 채워 내준다
    return { ...(await summarize(skill, config)), versions: (await config.store.listSkillVersions(config.tenantId, id)).map((version) => ({ ...version, files: skillFilesOf(version) })) };
};

/**
 * 스킬이 들 조직 앱(2026-11-16). `into` 를 주면 그 조직 앱이어야 하고 호출한 사람이 그 앱의 스킬을 고칠 수 있어야 한다(`canEditAppSkills`).
 * 주지 않으면 스킬 이름으로 조직 앱 하나를 새로 세운다(지난 「독립 스킬 만들기」와 스킬 스토어에서 추가하기의 길).
 */
const appFor = async (name: string, skillId: string, into: string | undefined, config: KernelConfig, author: string, now: Date): Promise<SkillOutcome<string>> =>
{
    if (into !== undefined)
    {
        const installed = await config.store.getOrgApp(config.tenantId, into);
        const app = installed === undefined ? undefined : orgAppOf(installed);

        if (app === undefined)
        {
            return refused("스킬을 넣을 앱을 찾지 못했어요.", 404);
        }

        return canEditAppSkills({ kind: "org", app, connected: installed?.manifest.server !== undefined }, config.principal) ? { ok: true, value: app.id } : refused("이 앱에는 스킬을 더할 수 없어요.", 403);
    }

    const taken = await takenAppIds(config, now);
    const made = await config.store.createOrgApp(config.tenantId, { id: orgAppIdFor(name, skillId, taken), name, createdBy: author, createdAt: now.toISOString() });

    if (made === "id-taken")
    {
        return refused("같은 앱이 방금 생겼어요. 다시 만들어 주세요.", 409);
    }

    if (made === undefined)
    {
        return refused("이 조직의 사람만 스킬을 만들 수 있어요.", 403);
    }

    // ⚠ 새로 세운 조직 앱은 만든 사람의 목록에 함께 선다(2026-11-18)
    await addOrgApp(made.manifest.id, config, now);

    return { ok: true, value: made.manifest.id };
};

/** 스킬을 세우고 첫 버전을 올린다. 사람만 한다. 글이 서지 않으면 스킬도 세우지 않는다. `into` 는 스킬이 들 조직 앱이다(`appFor`) */
export const createOrgSkill = async (name: string, upload: SkillUpload, config: KernelConfig, now: Date = new Date(), into?: string): Promise<SkillOutcome<SkillDetail>> =>
{
    await ensureTenant(config);

    const author = humanOf(config);

    if (author === undefined || author.type !== "user")
    {
        return refused("스킬은 사람만 만들 수 있어요.", 403);
    }

    const folder = prepareFolder(name, upload, config.tenantId);

    if (!folder.ok)
    {
        return refused(folder.reason, 400);
    }

    // ⚠ 바이트를 먼저 둔다. 버전을 적지 못하면 바이트만 남지만(키가 해시라 다음 버전이 다시 쓴다) 바이트 없는 버전은 남지 않는다
    if (!(await storeBlobs(folder.blobs, config)))
    {
        return refused("파일을 두지 못했어요. 다시 업로드해 주세요.", 409);
    }

    // ⚠ 이름이 쓰였으면 앱을 세우기 전에 거절한다. 빈 조직 앱이 남지 않게 한다
    if ((await config.store.listSkills(config.tenantId, { archived: true })).some((skill) => skill.name === name))
    {
        return refused("같은 이름의 스킬이 이미 있어요. 보관한 스킬과 겹치지 않는 이름을 적어 주세요.", 409);
    }

    const skillId = crypto.randomUUID();
    const app = await appFor(name, skillId, into, config, author.userId, now);

    if (!app.ok)
    {
        return app;
    }

    const created = await config.store.createSkill(config.tenantId, { id: skillId, appId: app.value, name, createdBy: author.userId, createdAt: now.toISOString() });

    if (created === "name-taken")
    {
        return refused("같은 이름의 스킬이 이미 있어요. 보관한 스킬과 겹치지 않는 이름을 적어 주세요.", 409);
    }

    if (created === undefined)
    {
        return refused("이 조직의 사람만 스킬을 만들 수 있어요.", 403);
    }

    const version = await config.store.addSkillVersion(config.tenantId, created.id, { content: folder.entry, files: folder.files, description: frontmatterOf(folder.entry)?.description ?? "", authoredBy: author, now: now.toISOString() });

    if (version === undefined)
    {
        await config.store.archiveSkill(config.tenantId, created.id);

        return refused("첫 버전을 올리지 못했어요. 다시 올려 주세요.", 409);
    }

    const detail = await orgSkillDetail(created.id, config);

    return detail === undefined ? refused("스킬을 찾지 못했어요.", 404) : { ok: true, value: detail };
};

/**
 * 새 버전. `author` 가 사람이면 곧바로 서고 에이전트면 제안이다. 사람 쪽 길은 호출한 사람을 올린 이로 쓰고, 스킬을 만든 사람이나 조직 소유자만 올린다.
 */
export const addOrgSkillVersion = async (skillId: string, upload: SkillUpload, config: KernelConfig, author: Actor | undefined = humanOf(config), now: Date = new Date()): Promise<SkillOutcome<SkillVersion>> =>
{
    if (author === undefined)
    {
        return refused("새 버전은 사람이나 이 조직의 에이전트만 올릴 수 있어요.", 403);
    }

    const skill = await config.store.getSkill(config.tenantId, skillId);

    if (skill === undefined)
    {
        return refused("스킬을 찾지 못했어요.", 404);
    }

    if (skill.archived)
    {
        return refused("보관한 스킬에는 새 버전을 올릴 수 없어요.", 409);
    }

    if (author.type === "user" && !canManageSkill(await rosterOf(config), author, skill))
    {
        return refused("스킬을 만든 사람이나 조직 소유자만 새 버전을 올릴 수 있어요. 다른 멤버는 에이전트에게 제안을 맡겨 주세요.", 403);
    }

    const folder = prepareFolder(skill.name, upload, config.tenantId);

    if (!folder.ok)
    {
        return refused(folder.reason, 400);
    }

    if (author.type !== "user" && (await config.store.listSkillVersions(config.tenantId, skillId)).filter((each) => each.status === "proposed").length >= PENDING_PROPOSAL_LIMIT)
    {
        return refused(`이 스킬에는 기다리는 제안이 이미 ${PENDING_PROPOSAL_LIMIT}개예요. 사람이 승인하거나 거절한 뒤에 다시 제안해 주세요.`, 409);
    }

    if (!(await storeBlobs(folder.blobs, config)))
    {
        return refused("파일을 두지 못했어요. 다시 업로드해 주세요.", 409);
    }

    const version = await config.store.addSkillVersion(config.tenantId, skillId, { content: folder.entry, files: folder.files, description: frontmatterOf(folder.entry)?.description ?? "", authoredBy: author, now: now.toISOString() });

    return version === undefined ? refused("버전을 올리지 못했어요. 이 조직의 멤버나 에이전트로 올려 주세요.", 403) : { ok: true, value: version };
};

/** 제안을 승인하거나 거절한다. 스킬을 만든 사람이나 조직 소유자만 한다 */
export const decideOrgSkillVersion = async (skillId: string, version: number, status: "approved" | "rejected", config: KernelConfig, now: Date = new Date()): Promise<SkillOutcome<SkillVersion>> =>
{
    const actor = humanOf(config);
    const [skill, found, roster] = await Promise.all([config.store.getSkill(config.tenantId, skillId), config.store.getSkillVersion(config.tenantId, skillId, version), rosterOf(config)]);

    if (skill === undefined || found === undefined)
    {
        return refused("제안을 찾지 못했어요.", 404);
    }

    if (actor === undefined || actor.type !== "user")
    {
        return refused(decideRefusal({ kind: "agent_actor" }) ?? "", 403);
    }

    const verdict = decideVerdict(roster, actor, skill, found);
    const refusal = decideRefusal(verdict);

    if (refusal !== undefined)
    {
        return refused(refusal, verdict.kind === "not_proposed" || verdict.kind === "archived" ? 409 : 403);
    }

    const decided = await config.store.decideSkillVersion(config.tenantId, skillId, version, { status, decidedBy: actor.userId, now: now.toISOString() });

    if (decided === undefined)
    {
        return refused("제안을 찾지 못했어요.", 404);
    }

    return decided === "not-proposed" ? refused(decideRefusal({ kind: "not_proposed" }) ?? "", 409) : { ok: true, value: decided };
};

/** 스킬을 보관한다. 붙인 줄도 함께 사라진다. 스킬을 만든 사람이나 조직 소유자만 한다 */
export const archiveOrgSkill = async (skillId: string, config: KernelConfig): Promise<SkillOutcome<OrgSkill>> =>
{
    const actor = humanOf(config);
    const skill = await config.store.getSkill(config.tenantId, skillId);

    if (skill === undefined)
    {
        return refused("스킬을 찾지 못했어요.", 404);
    }

    if (actor === undefined || !canManageSkill(await rosterOf(config), actor, skill))
    {
        return refused("스킬을 만든 사람이나 조직 소유자만 보관할 수 있어요.", 403);
    }

    const archived = await config.store.archiveSkill(config.tenantId, skillId);

    return archived === undefined ? refused("스킬을 찾지 못했어요.", 404) : { ok: true, value: archived };
};

/** 버전의 파일 하나. 없는 스킬 · 버전 · 경로이면 `undefined` 다. 누가 보는지는 스킬 목록과 같아 조직의 사람이면 본다 */
export const orgSkillFile = async (skillId: string, version: number, path: string, config: KernelConfig): Promise<{ readonly file: SkillFile; readonly bytes: Uint8Array } | undefined> =>
{
    const found = await config.store.getSkillVersion(config.tenantId, skillId, version);

    return found === undefined ? undefined : skillFileBytes(found, path, config);
};
