import { channelAgents, type ChannelScope } from "./channel";
import type { DeploymentStatus } from "./deployment";
import type { Principal } from "./identity";
import type { ProjectStaffing, Roster } from "./roster";
import { isChannelMember } from "./visibility";

/**
 * 채널 입력칸의 `@` 후보(2026-11-09). 구성원 에이전트 → 구성원 사람 → 채널에 없는 조직의 에이전트 차례로 선다.
 *
 * ⚠ **사람을 멘션한 말은 받는 이를 바꾸지 않는다.** 사람 후보는 글에 `@이름` 을 채우고 화면이 강조할 뿐이고, 누가 받는지는 `routeOf` 가
 *    에이전트 구성원만 보고 정한다. 사람마다의 알림은 받은편지함이 사람마다 읽음을 둘 때 붙인다.
 * ⚠ 채널에 없는 에이전트는 서지 않는다. 그 묶음은 팀 채널에서 팀원으로 더하던 길이라 팀과 함께 걷었다(2026-11-20).
 *    프로젝트에는 「에이전트」 탭에서 더한다.
 * ⚠ 호출하는 사람 자신은 후보에 서지 않는다.
 */
export interface MentionCandidate
{
    readonly kind: "agent" | "person";
    /** 고용한 에이전트 번호이거나 사람 번호 */
    readonly id: string;
    readonly name: string;
    /** 채널의 구성원이다. `false` 면 채널에 없는 에이전트이고 선택하면 더할지 묻는다 */
    readonly inChannel: boolean;
}

export interface CandidateDeployment
{
    readonly instanceId: string;
    readonly name: string;
    readonly status: DeploymentStatus;
    /** 운영이 관리하는 고용한 에이전트(하모니). 프로젝트에 더하지 못한다 */
    readonly managed: boolean;
}

export interface CandidateInput
{
    readonly principal: Principal;
    readonly channel: ChannelScope;
    readonly roster: Roster;
    readonly people: ReadonlyArray<{ readonly userId: string; readonly name: string }>;
    readonly deployments: ReadonlyArray<CandidateDeployment>;
    /** 프로젝트 채널이면 그 프로젝트 */
    readonly project?: ProjectStaffing;
}

export const mentionCandidatesOf = ({ principal, channel, roster, people, deployments, project }: CandidateInput): ReadonlyArray<MentionCandidate> =>
{
    const byId = new Map(deployments.map((deployment) => [deployment.instanceId, deployment] as const));
    const memberIds = channelAgents(project);
    const agents = memberIds.flatMap((instanceId): ReadonlyArray<MentionCandidate> =>
    {
        const found = byId.get(instanceId);

        return found === undefined ? [] : [{ kind: "agent", id: instanceId, name: found.name, inChannel: true }];
    });
    const self = principal.kind === "person" ? principal.userId : undefined;
    const humans = people
        .filter((person) => person.userId !== self && isChannelMember(roster, channel, { type: "user", userId: person.userId }))
        .map((person): MentionCandidate => ({ kind: "person", id: person.userId, name: person.name, inChannel: true }));

    return [...agents, ...humans];
};
