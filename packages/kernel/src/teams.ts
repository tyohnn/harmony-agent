import { randomUUID } from "node:crypto";

import type { Actor, Team } from "@os-playground/agents";

import { ensureTenant, readConfig, type KernelConfig } from "./config";

/**
 * 팀(10단계). 팀은 조직의 사람과 고용한 에이전트(배포)가 함께 있는 상설 단위이고, 팀장 에이전트 하나와 팀 공간 하나를 둔다
 * (`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 4번).
 *
 * ⚠ **팀을 만들면 팀 공간이 함께 선다.** 팀 공간에는 그 팀이 일하는 지침과 틀을 두고, 팀원만 읽는다(`@os-playground/agents` 의 `canRead`).
 * ⚠ 팀장은 그 팀의 에이전트 팀원 가운데 하나다. 팀원이 아닌 에이전트를 팀장으로 정하면 장부가 `undefined` 로 답하고,
 *    팀장을 팀에서 빼면 팀장 자리가 빈다.
 * ⚠ 누가 팀을 만들고 고칠 수 있는지는 아직 판정하지 않는다. 지금은 창의 사람(로컬 테넌트의 소유자) 하나만 부른다.
 */
export type { Actor, Team } from "@os-playground/agents";

export const listTeams = async (config: KernelConfig = readConfig()): Promise<ReadonlyArray<Team>> => config.store.listTeams(config.tenantId);

export const getTeam = async (id: string, config: KernelConfig = readConfig()): Promise<Team | undefined> => config.store.getTeam(config.tenantId, id);

/** 팀을 만든다. 이름이 비면 만들지 않는다 */
export const createTeam = async (name: string, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<Team | undefined> =>
{
    if (name.trim() === "")
    {
        return undefined;
    }

    await ensureTenant(config);

    const team = await config.store.createTeam(config.tenantId, { id: randomUUID(), name: name.trim(), createdAt: now.toISOString() });

    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "team", teamId: team.id }, createdAt: now.toISOString() });

    return team;
};

/** 조직의 사람이나 고용한 에이전트를 팀원으로 더한다. 조직 밖의 이는 `undefined` 다 */
export const addTeamMember = async (teamId: string, member: Actor, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<Team | undefined> =>
    config.store.addTeamMember(config.tenantId, teamId, member, now.toISOString());

export const removeTeamMember = async (teamId: string, member: Actor, config: KernelConfig = readConfig()): Promise<Team | undefined> =>
    config.store.removeTeamMember(config.tenantId, teamId, member);

/** 팀장을 정하거나 비운다(`null`). 그 팀의 에이전트 팀원이 아니면 `undefined` 다 */
export const setTeamLead = async (teamId: string, instanceId: string | null, config: KernelConfig = readConfig()): Promise<Team | undefined> =>
    config.store.setTeamLead(config.tenantId, teamId, instanceId);
