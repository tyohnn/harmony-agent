import { frontmatterOf } from "./memory-folder";
import { isOrgOwner, type Actor, type Roster } from "./team";

/**
 * 독립 스킬(2026-11-06, 사람의 결정). 앱에 속하지 않은 스킬이고, 판이 쌓이는 조직의 객체다. 붙이면(`attachment.ts`) 그 자리의 세션이 싣는다.
 *
 * ⚠ **판은 사람이 승인해야 선다.** 사람이 올린 판은 곧바로 승인한 판이 되고, 에이전트는 새 판을 제안만 한다(`proposed`). 승인한 판 가운데
 *    가장 높은 번호가 지금 판이다. 거절한 판의 번호는 비어 있는 채로 남는다.
 * ⚠ **스킬은 `SKILL.md` 하나다.** 스크립트나 참고 파일을 함께 싣는 일은 아직 없다. 본문은 100KB 까지이고 frontmatter 의 `name` 은 스킬의 이름과 같아야 한다.
 * ⚠ 세션이 부르는 이름은 `<이름>` 이다. 앱의 스킬은 `<앱 번호>:<이름>` 이라 겹치지 않는다.
 */
export interface OrgSkill
{
    readonly id: string;
    readonly tenantId: string;
    /** 조직 안에서 유일한 이름. 소문자 · 숫자 · 하이픈 */
    readonly name: string;
    /** 만든 사람 */
    readonly createdBy: string;
    readonly createdAt: string;
    readonly archived: boolean;
}

export type NewOrgSkill = Pick<OrgSkill, "id" | "name" | "createdBy" | "createdAt">;

export type VersionStatus = "approved" | "proposed" | "rejected";

export interface SkillVersion
{
    readonly skillId: string;
    /** 1 부터. 제안도 번호를 받는다 */
    readonly version: number;
    readonly content: string;
    /** frontmatter 의 `description`. 목록이 읽는다 */
    readonly description: string;
    readonly status: VersionStatus;
    readonly authoredBy: Actor;
    readonly authoredAt: string;
    /** 승인하거나 거절한 사람. 사람이 올려 곧바로 승인된 판에는 올린 사람이 든다 */
    readonly decidedBy?: string;
    readonly decidedAt?: string;
}

export interface NewSkillVersion
{
    readonly content: string;
    /** frontmatter 의 `description`. 커널이 `skillIssue` 를 지난 글에서 읽어 넘긴다 */
    readonly description: string;
    readonly authoredBy: Actor;
    readonly now: string;
}

export const SKILL_NAME_LIMIT = 64;
export const SKILL_DESCRIPTION_LIMIT = 1024;
export const SKILL_CONTENT_LIMIT = 100_000;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const validSkillName = (name: string): boolean => name.length <= SKILL_NAME_LIMIT && NAME.test(name);

export type SkillIssue =
    | { readonly kind: "bad_name" }
    | { readonly kind: "too_large"; readonly limit: number }
    | { readonly kind: "no_frontmatter" }
    | { readonly kind: "name_mismatch"; readonly found: string | undefined }
    | { readonly kind: "no_description" }
    | { readonly kind: "description_too_long"; readonly limit: number };

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** 스킬의 이름과 `SKILL.md` 가 서는 모양인가. 서면 `undefined` 다 */
export const skillIssue = (name: string, content: string): SkillIssue | undefined =>
{
    if (!validSkillName(name))
    {
        return { kind: "bad_name" };
    }

    if (byteLength(content) > SKILL_CONTENT_LIMIT)
    {
        return { kind: "too_large", limit: SKILL_CONTENT_LIMIT };
    }

    const meta = frontmatterOf(content);

    if (meta === undefined)
    {
        return { kind: "no_frontmatter" };
    }

    if (meta.name !== name)
    {
        return { kind: "name_mismatch", found: meta.name };
    }

    if (meta.description === undefined)
    {
        return { kind: "no_description" };
    }

    return meta.description.length > SKILL_DESCRIPTION_LIMIT ? { kind: "description_too_long", limit: SKILL_DESCRIPTION_LIMIT } : undefined;
};

export const skillIssueText = (issue: SkillIssue): string =>
{
    switch (issue.kind)
    {
        case "bad_name":
            return `스킬 이름은 소문자 · 숫자 · 하이픈으로 ${SKILL_NAME_LIMIT}자까지 적을 수 있어요.`;
        case "too_large":
            return `스킬은 ${Math.round(issue.limit / 1000)}KB 까지 적을 수 있어요.`;
        case "no_frontmatter":
            return "SKILL.md 맨 앞에 name 과 description 을 적어 주세요.";
        case "name_mismatch":
            return issue.found === undefined ? "SKILL.md 의 name 을 적어 주세요." : `SKILL.md 의 name(${issue.found})이 스킬 이름과 달라요.`;
        case "no_description":
            return "SKILL.md 의 description 을 적어 주세요.";
        case "description_too_long":
            return `description 은 ${issue.limit}자까지 적을 수 있어요.`;
    }
};

/** 새 판의 상태. 사람이 올린 판은 곧바로 서고, 에이전트가 올린 판은 제안이다 */
export const statusOfNew = (author: Actor): VersionStatus => (author.type === "user" ? "approved" : "proposed");

/** 지금 판. 승인한 판 가운데 가장 높은 번호이고, 없으면 `undefined` 다 */
export const currentVersionOf = (versions: ReadonlyArray<Pick<SkillVersion, "version" | "status">>): number | undefined =>
{
    const approved = versions.filter((each) => each.status === "approved").map((each) => each.version);

    return approved.length === 0 ? undefined : Math.max(...approved);
};

/** 스킬을 보관하거나 제안을 정하는 사람인가. 조직 소유자이거나 스킬을 만든 사람이다. 에이전트는 아니다 */
export const canManageSkill = (roster: Roster, actor: Actor, skill: Pick<OrgSkill, "createdBy">): boolean =>
    actor.type === "user" && (isOrgOwner(roster, actor) || (actor.userId === skill.createdBy && roster.members.some((member) => member.userId === actor.userId)));

export type DecideVerdict =
    | { readonly kind: "allowed" }
    | { readonly kind: "agent_actor" }
    | { readonly kind: "not_allowed" }
    /** 제안 상태가 아니다. 이미 승인했거나 거절했다 */
    | { readonly kind: "not_proposed" }
    | { readonly kind: "archived" };

/** 제안을 승인하거나 거절할 수 있는가 */
export const decideVerdict = (roster: Roster, actor: Actor, skill: Pick<OrgSkill, "createdBy" | "archived">, version: Pick<SkillVersion, "status">): DecideVerdict =>
{
    if (actor.type !== "user")
    {
        return { kind: "agent_actor" };
    }

    if (!canManageSkill(roster, actor, skill))
    {
        return { kind: "not_allowed" };
    }

    if (skill.archived)
    {
        return { kind: "archived" };
    }

    return version.status === "proposed" ? { kind: "allowed" } : { kind: "not_proposed" };
};

export const decideRefusal = (verdict: DecideVerdict): string | undefined =>
{
    switch (verdict.kind)
    {
        case "allowed":
            return undefined;
        case "agent_actor":
            return "제안은 사람만 승인하거나 거절할 수 있어요.";
        case "not_allowed":
            return "스킬을 만든 사람이나 조직 소유자만 정할 수 있어요.";
        case "not_proposed":
            return "이미 정한 제안이에요.";
        case "archived":
            return "보관한 스킬의 제안은 정할 수 없어요.";
    }
};
