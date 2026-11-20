import { randomUUID } from "node:crypto";

import { canSeeChannel, isEveryoneTeam, purposeVerdict, teamRemoval, type Actor, type ChannelVisibility, type Team } from "@os-playground/agents";

import { rosterOf } from "./access";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import { isManagedDeployment } from "./managed";
import { ownsDeployment } from "./project-control";

/**
 * 팀(10단계). 팀은 조직의 사람과 고용한 에이전트가 함께 있는 상설 단위이고, 팀장 에이전트 하나와 팀 공간 하나를 둔다
 * (`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 4번).
 *
 * ⚠ **팀을 만들면 팀 공간이 함께 선다.** 팀 공간에는 그 팀이 일하는 지침과 프레임을 두고, 팀원만 읽는다(`@os-playground/agents` 의 `canRead`).
 * ⚠ 팀장은 그 팀의 에이전트 팀원 가운데 하나다. 팀원이 아닌 에이전트를 팀장으로 정하면 DB 가 `undefined` 로 답하고,
 *    팀장을 팀에서 빼면 팀장 자리가 빈다.
 * ⚠ 누가 팀을 만들고 고칠 수 있는지는 아직 판정하지 않는다. 지금은 창의 사람(로컬 테넌트의 소유자) 하나만 호출한다.
 * ⚠ **팀 채널은 공개이거나 비공개다(12b).** 목록과 상세는 호출하는 쪽이 볼 수 있는 팀만 준다(`canSeeChannel`). 비공개 팀은 구성원이 아닌
 *    사람에게 없는 팀이다. 사람이 팀을 만들면 그 사람이 첫 팀원이 된다. 채널에서 에이전트를 멘션하려면 구성원이어야 하기 때문이다.
 * ⚠ **조직마다 「전체」 팀이 하나 있다.** DB 가 조직과 함께 세우고 조직의 사람을 모두 넣는다. 여기서 만들지 않고, 사람은 빼지 못한다
 *    (`@os-playground/agents` 의 `teamRemoval`).
 */
export type { Actor, Team } from "@os-playground/agents";

/** 그 조직의 「전체」 팀인가. 없는 팀이면 아니다 */
const isEveryone = async (teamId: string, config: KernelConfig): Promise<boolean> =>
{
    const team = await config.store.getTeam(config.tenantId, teamId);

    return team !== undefined && isEveryoneTeam(team);
};

/** 호출하는 쪽이 볼 수 있는 팀. 만든 차례다 */
export const listTeams = async (config: KernelConfig): Promise<ReadonlyArray<Team>> =>
{
    const roster = await rosterOf(config);

    return roster.teams.filter((team) => canSeeChannel(config.principal, { kind: "team", teamId: team.id }, roster));
};

/** 팀 하나. 없거나 호출하는 쪽이 볼 수 없는 팀이면 `undefined` 다(부재) */
export const getTeam = async (id: string, config: KernelConfig): Promise<Team | undefined> => (await listTeams(config)).find((team) => team.id === id);

/** 팀을 만들 때 선택하는 것. 공개 여부의 기본은 공개이고, 만든 사람을 첫 팀원으로 세우는 것이 기본이다 */
export interface TeamOptions
{
    readonly visibility?: ChannelVisibility;
    /** 팀 채널의 목적(200자). 비우거나 주지 않으면 빈 목적이다 */
    readonly purpose?: string;
    /** `false` 면 만든 사람을 팀원으로 세우지 않는다. 템플릿 넣기는 계획의 승인자와 팀원만 세운다 */
    readonly joinCreator?: boolean;
}

/**
 * 팀을 만든다. 이름이 비거나 목적이 200자를 넘으면 만들지 않는다. 공개 여부를 선택하지 않으면 공개이고, 사람이 만들면 그 사람이 첫 팀원이다.
 * 목적은 앞뒤 빈칸을 걷어 적고, 주지 않아도 빈 목적으로 적는다. 새 팀에는 옮길 캔버스가 없기 때문이다.
 */
export const createTeam = async (name: string, config: KernelConfig, now: Date = new Date(), options: TeamOptions = {}): Promise<Team | undefined> =>
{
    const purpose = purposeVerdict(options.purpose ?? "");

    if (name.trim() === "" || purpose.kind === "too_long")
    {
        return undefined;
    }

    await ensureTenant(config);

    const created = await config.store.createTeam(config.tenantId, {
        id: randomUUID(),
        name: name.trim(),
        createdAt: now.toISOString(),
        visibility: options.visibility ?? "public",
        purpose: purpose.purpose,
    });
    const person = options.joinCreator === false ? undefined : personOf(config);
    const team = person === undefined ? created : (await config.store.addTeamMember(config.tenantId, created.id, { type: "user", userId: person.userId }, now.toISOString())) ?? created;

    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "team", teamId: team.id }, createdAt: now.toISOString() });

    return team;
};

/**
 * 조직의 사람이나 고용한 에이전트를 팀원으로 더한다. 조직 밖의 이와, 사람이 더할 때 남이 고용한 에이전트는 `undefined` 다(`ownsDeployment`, 2026-11-20).
 *
 * ⚠ 팀을 볼 수 있는지는 창구가 먼저 판정한다(`getTeam`). 템플릿 넣기는 아직 팀원이 아닌 사람의 이름으로 비공개 팀을 세우므로 여기서 막지 않는다.
 * ⚠ 하모니는 「전체」 팀에만 선다(`managed`, 2026-11-10). 「전체」 팀의 자리는 커널의 `ensureHarmony` 가 맞추고, 여기서 「전체」에 다시 더하면
 *    이미 팀원이라 바뀌는 것이 없다. 팀장 · 코디네이터는 팀원 · 초대받은 이 가운데서만 선택하므로 다른 팀에서 막으면 함께 막힌다.
 */
export const addTeamMember = async (teamId: string, member: Actor, config: KernelConfig, now: Date = new Date()): Promise<Team | "managed" | undefined> =>
{
    if (member.type === "instance" && await isManagedDeployment(member.instanceId, config))
    {
        return await isEveryone(teamId, config) ? config.store.addTeamMember(config.tenantId, teamId, member, now.toISOString()) : "managed";
    }

    // ⚠ 사람이 더하는 에이전트는 그 사람이 고용한 것만이다(보안 리뷰 2026-11-20). 남이 고용한 에이전트는 없는 에이전트다
    if (member.type === "instance" && !await ownsDeployment(member.instanceId, config))
    {
        return undefined;
    }

    return config.store.addTeamMember(config.tenantId, teamId, member, now.toISOString());
};

/** 「전체」 팀의 에이전트 팀원이 하모니의 내부 줄(agent_instance)인가. 다른 팀에서는 판정이 쓰지 않으므로 DB 를 읽지 않는다 */
const managedInEveryone = async (team: Team, member: Actor, config: KernelConfig): Promise<boolean> =>
    isEveryoneTeam(team) && member.type === "instance" && await isManagedDeployment(member.instanceId, config);

export type TeamMemberRemoval =
    | { readonly kind: "removed"; readonly team: Team }
    /** 「전체」 팀의 사람이다. 조직에서 빼야 빠진다 */
    | { readonly kind: "everyone" }
    /** 「전체」 팀의 하모니다. 「전체」의 자리는 운영이 정한다(2026-11-10) */
    | { readonly kind: "managed" }
    | { readonly kind: "missing" };

/**
 * 팀원을 뺀다. 없거나 호출하는 쪽이 볼 수 없는 팀이면 `missing` 이다(부재). 「전체」 팀의 사람은 빼지 않고(`everyone`), 「전체」 팀의 하모니도
 * 빼지 않는다(`managed`).
 *
 * ⚠ **호출하는 쪽이 그 팀을 보는지 먼저 판정한다**(12b). 비공개 팀의 번호만 알면 팀원을 빼고, 답으로 팀의 명부까지 읽게 된다.
 */
export const removeTeamMember = async (teamId: string, member: Actor, config: KernelConfig): Promise<TeamMemberRemoval> =>
{
    const team = await getTeam(teamId, config);

    if (team === undefined)
    {
        return { kind: "missing" };
    }

    const verdict = teamRemoval(team, member, await managedInEveryone(team, member, config));

    if (verdict.kind !== "ok")
    {
        return verdict;
    }

    const removed = await config.store.removeTeamMember(config.tenantId, teamId, member);

    return removed === undefined ? { kind: "missing" } : { kind: "removed", team: removed };
};

/** 팀원마다 팀에서 뺄 수 있는지. 「팀에서 제거하기」 단추가 쓰고, 판정은 `removeTeamMember` 와 같은 `teamRemoval` 이다 */
export const memberRemovals = async (team: Team, config: KernelConfig): Promise<ReadonlyArray<boolean>> =>
    Promise.all(team.members.map(async (member) => teamRemoval(team, member, await managedInEveryone(team, member, config)).kind === "ok"));

/**
 * 팀장을 정하거나 비운다(`null`). 그 팀의 에이전트 팀원이 아니면 `undefined` 다.
 *
 * ⚠ 「전체」 팀의 코디네이터는 하모니이고 운영이 정한다(2026-11-10). 다른 고용한 에이전트로 바꾸거나 비우면 `managed` 다.
 */
export const setTeamLead = async (teamId: string, instanceId: string | null, config: KernelConfig): Promise<Team | "managed" | undefined> =>
{
    if (await isEveryone(teamId, config) && (instanceId === null || !await isManagedDeployment(instanceId, config)))
    {
        return "managed";
    }

    // ⚠ 사람이 세우는 팀 코디네이터는 그 사람이 고용한 에이전트만이다(보안 리뷰 2026-11-20). 하모니는 「전체」의 자리라 위에서 다룬다
    if (instanceId !== null && !await isManagedDeployment(instanceId, config) && !await ownsDeployment(instanceId, config))
    {
        return undefined;
    }

    return config.store.setTeamLead(config.tenantId, teamId, instanceId);
};
