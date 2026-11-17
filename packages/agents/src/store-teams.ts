import type { Actor, ChannelVisibility, Team } from "./team";

/**
 * Store 포트 가운데 팀과 팀원 · 팀장. `Store` 가 이 포트를 함께 든다.
 */
export interface TeamStore
{
    /** 팀을 만든다. 공개 여부를 주지 않으면 공개다. 팀과 프로젝트의 읽기는 공개 여부를 항상 채워 돌려준다(12b 전의 줄은 공개). 목적은 주지 않으면 칸이 없다 */
    createTeam(tenantId: string, team: { readonly id: string; readonly name: string; readonly createdAt: string; readonly visibility?: ChannelVisibility; readonly purpose?: string }): Promise<Team>;
    /** 팀 채널의 목적을 적는다(빈 텍스트는 비운 것). 그 테넌트에 없는 팀이면 `undefined` 다. 상한은 도메인의 `purposeVerdict` 가 검사한다 */
    setTeamPurpose(tenantId: string, teamId: string, purpose: string): Promise<Team | undefined>;
    getTeam(tenantId: string, id: string): Promise<Team | undefined>;
    listTeams(tenantId: string): Promise<ReadonlyArray<Team>>;
    /** 조직의 사람이나 고용한 에이전트를 팀원으로 더한다. 이미 팀원이면 그대로 둔다. 없는 팀이나 조직 밖의 이는 `undefined` 다 */
    addTeamMember(tenantId: string, teamId: string, member: Actor, now: string): Promise<Team | undefined>;
    /** 팀원을 뺀다. 팀장이었으면 팀장 자리가 빈다 */
    removeTeamMember(tenantId: string, teamId: string, member: Actor): Promise<Team | undefined>;
    /** 팀장을 정하거나 비운다(`null`). 그 팀의 에이전트 팀원이 아니면 `undefined` 다 */
    setTeamLead(tenantId: string, teamId: string, instanceId: string | null): Promise<Team | undefined>;
}
