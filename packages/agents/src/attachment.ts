import { Schema } from "effect";

import type { ChannelScope } from "./channel";
import { isOrgOwner, isParticipant, isTeamMember, type Actor, type Roster } from "./team";

/**
 * 붙이기(2026-11-06, 사람의 결정, `docs/decisions/2026-11-06-앱과-독립-스킬은-팀-프로젝트-에이전트에-붙인다.md`).
 * 조직에 설치한 앱(커넥터로 설치한 연결 포함)과 독립 스킬을 팀 · 프로젝트 · 에이전트(배포)에 붙이고, 세션은 그 자리에 붙은 것의 합을 싣는다.
 *
 * ⚠ **어디에도 붙이지 않은 것은 싣지 않는다.** 설치하는 일과 어느 대화에 쓰는지는 다른 결정이다.
 * ⚠ **붙이기와 떼기는 사람만 한다.** 에이전트는 붙이지 못한다. 스스로 쓸 수 있는 도구를 늘리는 길을 열어 두지 않으려는 것이다.
 * ⚠ **커넥터는 앱이다.** 커넥터를 설치하면 스킬 없는 앱이 서고(`connector-installs.ts`), 붙이는 것은 그 앱의 번호다. 같은 커넥터에 연결을 여럿
 *    세우면 연결마다 따로 붙인다.
 * ⚠ 붙이기는 접근 권한을 주지 않는다. 앱이 무엇을 할 수 있는지는 설치할 때의 동의가 정하고, 이 판정은 어느 대화에 실리는지만 정한다.
 */
export const AttachTarget = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("team"), teamId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("project"), projectId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("agent"), instanceId: Schema.String }),
]);

export type AttachTarget = typeof AttachTarget.Type;

export const AttachItem = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("app"), appId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("skill"), skillId: Schema.String }),
]);

export type AttachItem = typeof AttachItem.Type;

/** 붙인 한 줄. 같은 자리에 같은 것은 한 번만 붙는다 */
export interface Attachment
{
    readonly tenantId: string;
    readonly target: AttachTarget;
    readonly item: AttachItem;
    /** 붙인 사람. 마이그레이션이 옛 동작을 지키려고 채운 줄에는 없다 */
    readonly attachedBy?: string;
    readonly attachedAt: string;
}

export type NewAttachment = Omit<Attachment, "tenantId">;

export const sameTarget = (left: AttachTarget, right: AttachTarget): boolean =>
{
    switch (left.kind)
    {
        case "team":
            return right.kind === "team" && right.teamId === left.teamId;
        case "project":
            return right.kind === "project" && right.projectId === left.projectId;
        case "agent":
            return right.kind === "agent" && right.instanceId === left.instanceId;
    }
};

export const sameItem = (left: AttachItem, right: AttachItem): boolean =>
    left.kind === "app" ? right.kind === "app" && right.appId === left.appId : right.kind === "skill" && right.skillId === left.skillId;

/** 장부의 열쇠로 쓰는 글. 자리와 붙인 것이 같으면 같은 글이다 */
export const attachmentKey = (target: AttachTarget, item: AttachItem): string =>
    `${target.kind}:${target.kind === "team" ? target.teamId : target.kind === "project" ? target.projectId : target.instanceId}/${item.kind}:${item.kind === "app" ? item.appId : item.skillId}`;

export type AttachVerdict =
    | { readonly kind: "allowed" }
    /** 에이전트는 붙이거나 떼지 못한다 */
    | { readonly kind: "agent_actor" }
    /** 이 조직의 사람이 아니다 */
    | { readonly kind: "not_in_org" }
    /** 이 조직에 없는 팀 · 프로젝트 · 배포다 */
    | { readonly kind: "unknown_target" }
    /** 그 자리를 맡은 사람이 아니다 */
    | { readonly kind: "not_allowed" };

/**
 * 그 자리에 붙이거나 뗄 수 있는 사람인가.
 *
 * - 조직의 소유자는 어느 자리든 된다.
 * - 팀은 그 팀의 사람이, 프로젝트는 그 프로젝트에 참여한 사람이 된다.
 * - 에이전트(배포)는 소유자만 된다. 배포는 여러 대화에 걸쳐 서므로 한 팀의 사람에게 맡기지 않는다.
 *
 * ⚠ 붙일 것이 설치한 앱이나 있는 스킬인지는 보지 않는다. 장부를 읽는 커널이 `itemVerdict` 로 따로 본다.
 */
export const attachVerdict = (roster: Roster, actor: Actor, target: AttachTarget): AttachVerdict =>
{
    if (actor.type !== "user")
    {
        return { kind: "agent_actor" };
    }

    const owner = isOrgOwner(roster, actor);

    if (!owner && !roster.members.some((member) => member.userId === actor.userId))
    {
        return { kind: "not_in_org" };
    }

    switch (target.kind)
    {
        case "team":
        {
            const team = roster.teams.find((each) => each.id === target.teamId);

            if (team === undefined)
            {
                return { kind: "unknown_target" };
            }

            return owner || isTeamMember(team, actor) ? { kind: "allowed" } : { kind: "not_allowed" };
        }
        case "project":
        {
            const project = roster.projects.find((each) => each.id === target.projectId);

            if (project === undefined)
            {
                return { kind: "unknown_target" };
            }

            return owner || isParticipant(project, roster.teams, actor) ? { kind: "allowed" } : { kind: "not_allowed" };
        }
        case "agent":
            if (!roster.instanceIds.includes(target.instanceId))
            {
                return { kind: "unknown_target" };
            }

            return owner ? { kind: "allowed" } : { kind: "not_allowed" };
    }
};

/** 사람에게 보이는 거절의 글. 허락이면 `undefined` 다 */
export const attachRefusal = (verdict: AttachVerdict): string | undefined =>
{
    switch (verdict.kind)
    {
        case "allowed":
            return undefined;
        case "agent_actor":
            return "붙이기는 사람만 할 수 있어요.";
        case "not_in_org":
            return "이 조직의 사람만 붙일 수 있어요.";
        case "unknown_target":
            return "붙일 자리를 찾지 못했어요.";
        case "not_allowed":
            return "이 자리를 맡은 사람만 붙일 수 있어요. 팀과 프로젝트는 참여한 사람이, 에이전트는 조직 소유자가 붙여요.";
    }
};

export type ItemVerdict =
    | { readonly kind: "allowed" }
    /** 이 조직에 설치하지 않은 앱이다 */
    | { readonly kind: "app_not_installed" }
    /** 없거나 보관한 스킬이다 */
    | { readonly kind: "skill_unavailable" }
    /** 스킬에 승인한 판이 아직 없다. 제안만 있는 스킬은 싣지 않는다 */
    | { readonly kind: "skill_unapproved" };

/** 붙일 것이 붙일 수 있는 것인가. 설치한 앱의 번호들과 스킬의 지금 상태를 받는다 */
export const itemVerdict = (
    item: AttachItem,
    installedAppIds: ReadonlyArray<string>,
    skills: ReadonlyArray<{ readonly id: string; readonly archived: boolean; readonly approvedVersions: number }>,
): ItemVerdict =>
{
    if (item.kind === "app")
    {
        return installedAppIds.includes(item.appId) ? { kind: "allowed" } : { kind: "app_not_installed" };
    }

    const skill = skills.find((each) => each.id === item.skillId);

    if (skill === undefined || skill.archived)
    {
        return { kind: "skill_unavailable" };
    }

    return skill.approvedVersions > 0 ? { kind: "allowed" } : { kind: "skill_unapproved" };
};

export const itemRefusal = (verdict: ItemVerdict): string | undefined =>
{
    switch (verdict.kind)
    {
        case "allowed":
            return undefined;
        case "app_not_installed":
            return "이 조직에 설치한 앱만 붙일 수 있어요.";
        case "skill_unavailable":
            return "붙일 스킬을 찾지 못했어요. 보관한 스킬은 붙일 수 없어요.";
        case "skill_unapproved":
            return "승인한 판이 아직 없는 스킬이에요. 판을 승인한 뒤에 붙여 주세요.";
    }
};

/** 세션이 서 있는 자리. 커널이 세션의 기록에서 찾아 넘긴다. 배포 없는 세션은 붙은 것이 없다 */
export interface AttachPlace
{
    /** 세션의 배포 */
    readonly instanceId: string;
    /** 세션이 선 채널. 채널 밖의 대화(DM · 일정 · 웹훅으로 깨운 세션)에는 없다 */
    readonly channel?: ChannelScope;
}

/**
 * 세션이 싣는 자리들. 넓은 자리에서 좁은 자리 차례로 선다(메모리의 위계와 같다).
 *
 * - 프로젝트 채널: 프로젝트 → 그 프로젝트에 참여한 팀 가운데 이 배포가 속한 팀 → 배포
 * - 팀 채널: 팀 → 배포
 * - 채널 밖: 배포
 *
 * ⚠ 프로젝트에 참여한 팀이어도 이 배포가 속하지 않은 팀에 붙은 것은 싣지 않는다. 남의 팀이 붙인 도구가 따라오지 않게 한다.
 */
export const attachTargetsFor = (place: AttachPlace, roster: Pick<Roster, "teams" | "projects">): ReadonlyArray<AttachTarget> =>
{
    const agent: AttachTarget = { kind: "agent", instanceId: place.instanceId };
    const member: Actor = { type: "instance", instanceId: place.instanceId };

    if (place.channel === undefined)
    {
        return [agent];
    }

    if (place.channel.kind === "team")
    {
        return [{ kind: "team", teamId: place.channel.teamId }, agent];
    }

    const projectId = place.channel.projectId;
    const project = roster.projects.find((each) => each.id === projectId);
    const teams = project === undefined
        ? []
        : project.teamIds.filter((teamId) => roster.teams.some((team) => team.id === teamId && isTeamMember(team, member))).map((teamId): AttachTarget => ({ kind: "team", teamId }));

    return [{ kind: "project", projectId }, ...teams, agent];
};

/** 이 세션에 실리는 것 하나와 그것을 붙인 자리들 */
export interface Loaded
{
    readonly item: AttachItem;
    readonly via: ReadonlyArray<AttachTarget>;
}

/** 세션이 싣는 자리들에 붙은 것의 합. 같은 것이 여러 자리에 붙었으면 한 번만 싣고 붙은 자리를 모두 적는다 */
export const loadedFor = (attachments: ReadonlyArray<Pick<Attachment, "target" | "item">>, targets: ReadonlyArray<AttachTarget>): ReadonlyArray<Loaded> =>
{
    const loaded: Array<{ item: AttachItem; via: Array<AttachTarget> }> = [];

    for (const target of targets)
    {
        for (const attachment of attachments)
        {
            if (!sameTarget(attachment.target, target))
            {
                continue;
            }

            const found = loaded.find((each) => sameItem(each.item, attachment.item));

            if (found === undefined)
            {
                loaded.push({ item: attachment.item, via: [target] });
            }
            else if (!found.via.some((each) => sameTarget(each, target)))
            {
                found.via.push(target);
            }
        }
    }

    return loaded;
};

/** 실리는 앱의 번호들 */
export const loadedApps = (loaded: ReadonlyArray<Loaded>): ReadonlyArray<string> =>
    loaded.flatMap((each) => (each.item.kind === "app" ? [each.item.appId] : []));

/** 실리는 독립 스킬의 번호들 */
export const loadedSkills = (loaded: ReadonlyArray<Loaded>): ReadonlyArray<string> =>
    loaded.flatMap((each) => (each.item.kind === "skill" ? [each.item.skillId] : []));
