import { audienceOf, canSeeChannel, hirersOf, managedInstanceIds, canSeeSession, channelOfKey, type Audience, type ChannelScope, type Project, type Roster, type SessionRecord, type SessionSeat, type SpaceScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 보는 판정의 재료(12b). 도메인의 판정(`canSeeChannel` · `canSeeSession` · 청중의 범위)은 순수 함수라서, 판정에 쓸 조직의 명부와 세션이
 * 선 자리를 DB 에서 읽어 넘기는 일을 이 파일이 맡는다.
 *
 * ⚠ **세션이 선 자리는 세션의 기록으로만 찾는다.** 스레드의 세션이면 뿌리 메시지의 채널, 코디네이터의 채널 세션이면 머리에 적은 채널,
 *    옛 프로젝트의 스레드면 그 프로젝트의 채널이다. 한 번 정해지면 바뀌지 않아 실행되는 세션은 메모리에 들고 다닌다(`LiveSession.seat`).
 * ⚠ 명부는 호출할 때마다 DB 에서 다시 읽는다. 채널에 들어오거나 빠진 일이 다음 판정부터 맞는다.
 * ⚠ 명부는 하모니의 내부 줄(agent_instance)의 번호(`managedInstanceIds`)를 늘 싣는다. 하모니에게는 에이전트 공간이 없어(2026-11-19) 드라이브 · 메모리의 자리가 그 번호로 가린다.
 */
export interface FullRoster extends Roster
{
    /** 프로젝트의 행 그대로. 이름을 읽는 자리가 함께 쓴다 */
    readonly projects: ReadonlyArray<Project>;
}

export const rosterOf = async (config: KernelConfig): Promise<FullRoster> =>
{
    const [members, instances, teams, projects, agents] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listAgentInstances(config.tenantId),
        config.store.listTeams(config.tenantId),
        config.store.listProjects(config.tenantId),
        config.store.listAgents(config.tenantId),
    ]);

    return { members, instanceIds: instances.map((instance) => instance.id), managedInstanceIds: managedInstanceIds(instances, agents), hirers: hirersOf(instances), teams, projects };
};

export type SeatSource = Pick<SessionRecord, "openedBy" | "threadId" | "projectId" | "header">;

/** 세션이 선 채널. 채널에 서지 않은 세션(DM · 최근 세션 · 사람 없이 연 고용한 에이전트의 세션)이면 `undefined` 다 */
const channelOf = async (record: SeatSource, config: KernelConfig): Promise<ChannelScope | undefined> =>
{
    const root = record.threadId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, record.threadId);

    if (root !== undefined)
    {
        return root.channel;
    }

    const marked = record.header.channel === undefined ? undefined : channelOfKey(record.header.channel.key);

    if (marked !== undefined)
    {
        return marked;
    }

    return record.projectId === undefined ? undefined : { kind: "project", projectId: record.projectId };
};

/** 세션이 선 자리: 연 사람과 선 채널 */
export const seatOf = async (record: SeatSource, config: KernelConfig): Promise<SessionSeat> =>
{
    const channel = await channelOf(record, config);

    return { ...(record.openedBy === undefined ? {} : { openedBy: record.openedBy }), ...(channel === undefined ? {} : { channel }) };
};

/** 그 세션의 청중. 세션이 없으면 `undefined` 다 */
export const audienceOfSession = async (sessionId: string, config: KernelConfig): Promise<Audience | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    return record === undefined ? undefined : audienceOf(await seatOf(record, config));
};

/**
 * 그 세션의 에이전트가 꺼낼 수 있는 범위의 재료(12b): 세션의 청중과 조직의 명부. 시스템 도구와 드라이브 API 가 세션의 이름으로 호출할 때
 * 도메인의 `audienceSeesChannel` · `audienceSeesSpace` 에 넘긴다. 세션이 없으면 `undefined` 다.
 */
export interface SessionRange
{
    readonly audience: Audience;
    readonly roster: FullRoster;
}

export const rangeOfSession = async (sessionId: string, config: KernelConfig): Promise<SessionRange | undefined> =>
{
    const [audience, roster] = await Promise.all([audienceOfSession(sessionId, config), rosterOf(config)]);

    return audience === undefined ? undefined : { audience, roster };
};

/** 호출하는 쪽이 그 자리의 세션을 보는가. 시스템은 명부를 읽지 않고 본다 */
export const seesSeat = async (seat: SessionSeat, config: KernelConfig, roster?: Roster): Promise<boolean> =>
    config.principal.kind === "system" || canSeeSession(config.principal, seat, roster ?? await rosterOf(config));

/** 호출하는 쪽이 볼 수 있는 세션만 남긴다. 명부는 한 번만 읽는다 */
export const visibleRecords = async <T extends SeatSource>(records: ReadonlyArray<T>, config: KernelConfig): Promise<ReadonlyArray<T>> =>
{
    if (config.principal.kind === "system" || records.length === 0)
    {
        return records;
    }

    const roster = await rosterOf(config);
    const seats = await Promise.all(records.map((record) => seatOf(record, config)));

    return records.filter((_, index) => canSeeSession(config.principal, seats[index] ?? {}, roster));
};

/** 호출하는 쪽이 그 채널을 보는가 */
export const visibleChannel = async (channel: ChannelScope, config: KernelConfig, roster?: Roster): Promise<boolean> =>
    canSeeChannel(config.principal, channel, roster ?? await rosterOf(config));

/** 공간의 이름을 지을 때 읽는 것. 고용한 에이전트와 사람의 이름은 에이전트 · DM 공간에만 쓰이고, 없으면 번호를 그대로 쓴다 */
export interface SpaceNames extends Pick<Roster, "teams">
{
    readonly projects: ReadonlyArray<Pick<Project, "id" | "name">>;
    readonly instances?: ReadonlyArray<{ readonly id: string; readonly name: string }>;
    readonly people?: ReadonlyArray<{ readonly userId: string; readonly name?: string }>;
}

/**
 * 공간의 이름. 공용 공간은 「공용」, 팀과 프로젝트는 그 이름, 에이전트 공간은 고용한 에이전트의 이름, DM 공간은 「고용한 에이전트 · 사람」이다. 명부에 없으면 번호를
 * 그대로 쓴다. 드라이브 API 와 공유 창구가 함께 쓴다
 */
export const spaceName = (roster: SpaceNames, scope: SpaceScope): string =>
{
    const instanceName = (id: string): string => roster.instances?.find((instance) => instance.id === id)?.name ?? id;

    switch (scope.kind)
    {
        case "org":
            return "공용";
        case "team":
            return roster.teams.find((team) => team.id === scope.teamId)?.name ?? scope.teamId;
        case "project":
            return roster.projects.find((project) => project.id === scope.projectId)?.name ?? scope.projectId;
        case "agent":
            return instanceName(scope.instanceId);
        case "dm":
            return `${instanceName(scope.instanceId)} · ${roster.people?.find((person) => person.userId === scope.userId)?.name ?? scope.userId}`;
    }
};
