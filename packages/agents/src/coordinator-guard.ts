import { coordinatedChannels, type ChannelScope } from "./channel";
import type { ProjectStaffing, Team } from "./team";

/**
 * 코디네이터를 지키는 두 막기(2026-11-06, 사람의 결정, `docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`
 * 「만들며 더 정한 것」). 코디네이터는 멘션 없는 말을 받고 스레드 끝을 모으므로, 맡은 이가 사라진 채널이 생기면 그 길이 멈춘다.
 *
 * - 팀 코디네이터(코드의 `leadInstanceId`)나 프로젝트의 코디네이터인 고용한 에이전트는 보관하지 못한다(`archiveVerdict`).
 * - 프로젝트를 연 팀(`originTeamId`)은 그 프로젝트에서 빼지 못한다(`teamRemovalVerdict`).
 *
 * ⚠ 어느 쪽이든 거절할 때는 「먼저 다른 에이전트로 코디네이터를 바꿔 주세요」라고 안내한다. 코디네이터를 다른 에이전트로 바꾸는 길은 그대로 둔다.
 * ⚠ 이미 연 프로젝트에서 팀을 빼는 연산은 아직 없다. 그 연산을 만들면 이 판정을 먼저 지나게 한다.
 */
export type ArchiveVerdict =
    | { readonly kind: "allowed" }
    /** 그 고용한 에이전트가 코디네이터를 맡은 채널. 팀 채널이 먼저 선다 */
    | { readonly kind: "coordinating"; readonly channels: ReadonlyArray<ChannelScope> };

/** 그 고용한 에이전트를 보관해도 되는가. 팀 코디네이터인 팀이나 코디네이터인 프로젝트가 하나라도 있으면 막는다 */
export const archiveVerdict = (instanceId: string, teams: ReadonlyArray<Team>, projects: ReadonlyArray<ProjectStaffing & { readonly id: string }>): ArchiveVerdict =>
{
    const channels = coordinatedChannels(instanceId, teams, projects);

    return channels.length === 0 ? { kind: "allowed" } : { kind: "coordinating", channels };
};

export type TeamRemovalVerdict =
    | { readonly kind: "allowed" }
    /** 그 프로젝트를 연 팀이다 */
    | { readonly kind: "origin_team" }
    /** 그 프로젝트에 함께하는 팀이 아니다 */
    | { readonly kind: "not_joined" };

/** 그 팀을 프로젝트에서 빼도 되는가. 연 팀은 빼지 못한다 */
export const teamRemovalVerdict = (project: Pick<ProjectStaffing, "teamIds" | "originTeamId">, teamId: string): TeamRemovalVerdict =>
{
    if (project.originTeamId === teamId)
    {
        return { kind: "origin_team" };
    }

    return project.teamIds.includes(teamId) ? { kind: "allowed" } : { kind: "not_joined" };
};
