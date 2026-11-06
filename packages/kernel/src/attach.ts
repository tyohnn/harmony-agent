import {
    attachRefusal,
    attachTargetsFor,
    attachVerdict,
    canSeeChannel,
    currentVersionOf,
    itemRefusal,
    itemVerdict,
    loadedFor,
    type Actor,
    type Attachment,
    type AttachItem,
    type AttachPlace,
    type AttachTarget,
    type Loaded,
} from "@os-playground/agents";

import { rosterOf } from "./access";
import { ensureTenant, personOf, type KernelConfig } from "./config";

/**
 * 붙이기(2026-11-06, `docs/decisions/2026-11-06-앱과-독립-스킬은-팀-프로젝트-에이전트에-붙인다.md`). 조직에 설치한 앱과 독립 스킬을 팀 · 프로젝트 ·
 * 배포에 붙이고 떼며, 세션이 싣는 것의 합을 셈한다. 판정은 도메인(`attachVerdict` · `itemVerdict`)이 하고 여기는 명부와 장부를 읽어 넘긴 뒤 지난 것만 적는다.
 *
 * ⚠ **사람만 붙이고 뗀다.** 사람 없이 도는 길(일정 · 웹훅 · 시스템)과 에이전트는 붙이지 못한다.
 * ⚠ **`loadedForSeat` 는 아직 세션 차례에 이어지지 않았다.** 지금의 차례는 설치한 앱을 모두 싣는다(`turns.ts`). 붙이기로 바꾸는 배선은 링크 열기의 작업이
 *    같은 자리를 고친 뒤에 잇는다.
 */
export type AttachOutcome =
    | { readonly ok: true; readonly attachment: Attachment }
    | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 };

export type DetachOutcome =
    | { readonly ok: true; readonly removed: boolean }
    | { readonly ok: false; readonly reason: string; readonly status: 403 | 404 };

const humanOf = (config: KernelConfig): Actor | undefined =>
{
    const person = personOf(config);

    return person === undefined ? undefined : { type: "user", userId: person.userId };
};

const SYSTEM_REFUSAL = "붙이기는 사람만 할 수 있어요.";

/** 붙일 것을 붙일 수 있는지 장부에서 읽어 판정한다. 앱은 설치한 번호, 스킬은 보관 여부와 승인한 판의 수를 본다 */
const checkItem = async (item: AttachItem, config: KernelConfig): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string; readonly status: 404 | 409 }> =>
{
    const [installations, skills] = await Promise.all([
        item.kind === "app" ? config.store.listAppInstallations(config.tenantId) : Promise.resolve([]),
        item.kind === "skill" ? config.store.listSkills(config.tenantId, { archived: true }) : Promise.resolve([]),
    ]);
    const versions = item.kind === "skill" ? await config.store.listSkillVersions(config.tenantId, item.skillId) : [];
    const verdict = itemVerdict(
        item,
        installations.map((row) => row.manifest.id),
        skills.map((skill) => ({ id: skill.id, archived: skill.archived, approvedVersions: versions.filter((each) => each.skillId === skill.id && each.status === "approved").length })),
    );
    const reason = itemRefusal(verdict);

    return reason === undefined ? { ok: true } : { ok: false, reason, status: verdict.kind === "skill_unapproved" ? 409 : 404 };
};

export const attach = async (target: AttachTarget, item: AttachItem, config: KernelConfig, now: Date = new Date()): Promise<AttachOutcome> =>
{
    await ensureTenant(config);

    const actor = humanOf(config);

    if (actor === undefined || actor.type !== "user")
    {
        return { ok: false, reason: SYSTEM_REFUSAL, status: 403 };
    }

    const verdict = attachVerdict(await rosterOf(config), actor, target);
    const refusal = attachRefusal(verdict);

    if (refusal !== undefined)
    {
        return { ok: false, reason: refusal, status: verdict.kind === "unknown_target" ? 404 : 403 };
    }

    const checked = await checkItem(item, config);

    if (!checked.ok)
    {
        return checked;
    }

    const attachment = await config.store.attach(config.tenantId, { target, item, attachedBy: actor.userId, attachedAt: now.toISOString() });

    return attachment === undefined ? { ok: false, reason: "붙이지 못했어요. 자리나 붙일 것을 다시 확인해 주세요.", status: 409 } : { ok: true, attachment };
};

export const detach = async (target: AttachTarget, item: AttachItem, config: KernelConfig): Promise<DetachOutcome> =>
{
    const actor = humanOf(config);

    if (actor === undefined)
    {
        return { ok: false, reason: SYSTEM_REFUSAL, status: 403 };
    }

    const verdict = attachVerdict(await rosterOf(config), actor, target);
    const refusal = attachRefusal(verdict);

    if (refusal !== undefined)
    {
        return { ok: false, reason: refusal, status: verdict.kind === "unknown_target" ? 404 : 403 };
    }

    return { ok: true, removed: await config.store.detach(config.tenantId, target, item) };
};

/** 부른 사람이 그 자리에 붙이고 뗄 수 있는가. 화면이 붙이는 단추를 보일지 정한다 */
export const attachAllowed = async (target: AttachTarget, config: KernelConfig): Promise<boolean> =>
{
    const actor = humanOf(config);

    return actor !== undefined && attachVerdict(await rosterOf(config), actor, target).kind === "allowed";
};

/**
 * 붙인 줄. 부른 사람이 볼 수 없는 채널(비공개 팀 · 프로젝트)에 붙인 줄은 싣지 않는다. 배포는 조직의 누구나 보는 자리다.
 */
export const listAttached = async (config: KernelConfig, filter?: { readonly target?: AttachTarget; readonly item?: AttachItem }): Promise<ReadonlyArray<Attachment>> =>
{
    const [rows, roster] = await Promise.all([config.store.listAttachments(config.tenantId, filter), rosterOf(config)]);

    return rows.filter((row) => row.target.kind === "agent" || canSeeChannel(config.principal, row.target.kind === "team" ? { kind: "team", teamId: row.target.teamId } : { kind: "project", projectId: row.target.projectId }, roster));
};

/** 붙일 수 있는 것: 설치한 앱(커넥터로 설치한 연결 포함)과 승인한 판이 있는 보관하지 않은 스킬 */
export interface Attachable
{
    readonly apps: ReadonlyArray<{ readonly id: string; readonly name: string; readonly connector: boolean }>;
    readonly skills: ReadonlyArray<{ readonly id: string; readonly name: string; readonly description: string; readonly version: number }>;
}

export const attachable = async (config: KernelConfig): Promise<Attachable> =>
{
    const [installations, skills] = await Promise.all([config.store.listAppInstallations(config.tenantId), config.store.listSkills(config.tenantId)]);
    const apps = installations.map((row) => ({ id: row.manifest.id, name: row.manifest.name, connector: row.source?.kind === "connector" }));
    const ready = await Promise.all(skills.map(async (skill) =>
    {
        const versions = await config.store.listSkillVersions(config.tenantId, skill.id);
        const current = currentVersionOf(versions);
        const found = versions.find((each) => each.version === current);

        return found === undefined ? [] : [{ id: skill.id, name: skill.name, description: found.description, version: found.version }];
    }));

    return { apps, skills: ready.flat() };
};

/**
 * 세션이 선 자리에 붙은 것의 합. 자리는 넓은 곳에서 좁은 곳 차례(프로젝트 → 이 배포가 속한 참여 팀 → 배포)이고, 같은 것이 여러 자리에 붙었으면 한 번만 싣는다.
 * 붙이지 않은 것은 싣지 않는다.
 */
export const loadedForSeat = async (place: AttachPlace, config: KernelConfig): Promise<ReadonlyArray<Loaded>> =>
{
    const [rows, roster] = await Promise.all([config.store.listAttachments(config.tenantId), rosterOf(config)]);

    return loadedFor(rows, attachTargetsFor(place, roster));
};
