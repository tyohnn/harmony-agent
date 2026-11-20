import { randomUUID } from "node:crypto";

import { canEditPurpose, canJoinProject, canSeeChannel, isParticipant, planProject, purposeVerdict, type Actor, type AgentActor, type ChannelVisibility, type Project, type ProjectPlan, type ProjectSpec } from "@os-playground/agents";

import { rosterOf } from "./access";
import { listApps } from "./apps";
import { listSessions, type SessionSummary } from "./catalog";
import { postToCoordinator } from "./channels";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import { ensureHarmony } from "./harmony";
import { isManagedDeployment } from "./managed";
import { copyAgentTriggers } from "./project-triggers";
import { listTeams } from "./teams";
import { releaseAgentTriggers } from "./trigger-app-events";
import { type OutgoingMessage } from "./turns";

/**
 * 프로젝트. 세션(스레드) 여럿을 묶고, 코디네이터가 스레드를 열고 그 소식을 모아 보고한다(설계 노트 항목 7).
 *
 * ⚠ **코디네이터에게 한 말은 프로젝트 채널의 본문에 서고 코디네이터 에이전트의 채널 세션이 받는다(`tellCoordinator`, 2026-11-06).**
 *    9단계의 규칙 코디네이터(v0)가 말을 위임장으로 삼아 연 고용한 에이전트 없는 세션과 그 말(`os.project_message`)은 지난 DB 에만 남고,
 *    채널 본문의 옛 메시지와 `coordinatorLines` 가 그것을 읽는다.
 * ⚠ **프로젝트는 늘 코디네이터 에이전트를 둔다(`openProject`).** 팀과 프로젝트는 여럿 대 여럿이고, 연 팀은 템플릿을
 *    선택할 출처로만 적는다. 코디네이터는 선택하지 않으면 연 팀의 팀장 에이전트이고, 팀장이 없으면 열지 않는다. 사람은 코디네이터를 맡지 못하고,
 *    바꿀 때는 참여한 에이전트 가운데서 선택한다. 팀 없이도 열 수 있고(2026-11-09) 그때는 조직의 고용한 에이전트를 코디네이터로 꼭 선택해야 한다
 *    (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md` · `2026-11-09-팀-없이도-프로젝트를-열-수-있다.md`).
 * ⚠ **프로젝트 채널은 공개이거나 비공개다(12b).** 목록과 상세는 호출하는 쪽이 볼 수 있는 프로젝트만 준다(`canSeeChannel`). 사람이 프로젝트를
 *    열었는데 그 사람이 참여한 이가 아니면 따로 초대해 구성원으로 세운다. 채널에서 에이전트를 멘션하려면 구성원이어야 하기 때문이다.
 */
export type { Project, ProjectMessage } from "@os-playground/agents";

/** 호출하는 쪽이 볼 수 있는 프로젝트. 최근에 연 것이 앞이다 */
export const listProjects = async (config: KernelConfig): Promise<ReadonlyArray<Project>> =>
{
    const roster = await rosterOf(config);

    return roster.projects.filter((project) => canSeeChannel(config.principal, { kind: "project", projectId: project.id }, roster));
};

/** 프로젝트 하나. 없거나 호출하는 쪽이 볼 수 없는 프로젝트면 `undefined` 다(부재) */
export const getProject = async (id: string, config: KernelConfig): Promise<Project | undefined> => (await listProjects(config)).find((project) => project.id === id);

/**
 * 연 사람이 참여한 이가 아니면 초대해 구성원으로 세운다. 사람 없이 열었으면 그대로다. 프로젝트를 다루는 사람은 만든 사람(`createdBy`) 하나이고
 * 다른 조직원은 보기만 한다(2026-11-18, `canControlProject`).
 */
const withOpener = async (project: Project, config: KernelConfig, now: Date): Promise<Project> =>
{
    const person = personOf(config);
    const opener: Actor | undefined = person === undefined ? undefined : { type: "user", userId: person.userId };

    if (opener === undefined || isParticipant(project, await config.store.listTeams(config.tenantId), opener))
    {
        return project;
    }

    return (await config.store.inviteToProject(config.tenantId, project.id, opener, now.toISOString())) ?? project;
};

export interface ProjectOpening extends ProjectSpec
{
    readonly name: string;
    /** 프로젝트 채널의 공개 여부. 선택하지 않으면 공개다 */
    readonly visibility?: ChannelVisibility;
    /** 프로젝트 채널의 목적(200자). 비우거나 주지 않으면 빈 목적이다 */
    readonly purpose?: string;
}

export type OpenedProject =
    | { readonly kind: "opened"; readonly project: Project }
    /** 없는 팀이 섞였거나, 선택한 코디네이터가 맡을 수 없거나(사람 · 팀 밖의 에이전트), 연 팀에 팀장이 없다 */
    | Exclude<ProjectPlan, { readonly kind: "planned" }>
    | { readonly kind: "long_purpose"; readonly limit: number }
    /** 사람 없이 열려 했다. 프로젝트는 만든 사람 없이 만들지 않는다(2026-11-18) */
    | { readonly kind: "no_maker" };

/**
 * 팀과 함께 프로젝트를 연다. 연 팀은 참여한 팀의 맨 앞에 서고, 프로젝트 공간이 조직 드라이브 바로 아래에 함께 선다.
 * 무엇을 받아들이는지는 도메인의 `planProject` 가 정한다.
 */
export const openProject = async (spec: ProjectOpening, config: KernelConfig, now: Date = new Date()): Promise<OpenedProject> =>
{
    const purpose = purposeVerdict(spec.purpose ?? "");

    if (purpose.kind === "too_long")
    {
        return { kind: "long_purpose", limit: purpose.limit };
    }

    // ⚠ 만든 사람이 그 프로젝트를 다루는 하나뿐인 사람이고 턴의 실행 주체다(2026-11-18, `canControlProject` · `runnerOf`). 사람 없이 여는 길은 없다
    const maker = personOf(config);

    if (maker === undefined)
    {
        return { kind: "no_maker" };
    }

    await ensureTenant(config);

    // ⚠ 볼 수 없는 비공개 팀은 없는 팀이다
    // ⚠ 코디네이터는 늘 그 조직의 하모니다(2026-11-17). 팀과 함께 열어도 팀장이 맡지 않고, 코디네이터를 따로 넘기면 열지 않는다.
    //    하모니는 조직마다 늘 있으므로, 없던 옛 조직이면 여기서 고용한다(`ensureHarmony`, 멱등)
    const [teams, harmony] = await Promise.all([listTeams(config), ensureHarmony(config, now)]);
    const plan = planProject(spec, teams, harmony?.id);

    if (plan.kind !== "planned")
    {
        return plan;
    }

    // ⚠ 코디네이터는 하모니라 모든 사람의 프로젝트를 맡는다. 하모니는 어느 사람의 것도 아니라 `canJoinProject`(만든 사람이 고용한 에이전트만)를 걸지 않는다.
    //    하모니의 자리 없는 턴은 맡은 프로젝트가 여럿이라 프로젝트 없는 턴이다(`runner.ts` 의 `projectOfDeployment`)
    const project = await config.store.createProject(config.tenantId, {
        id: randomUUID(),
        name: spec.name.trim(),
        createdAt: now.toISOString(),
        createdBy: maker.userId,
        pinned: true,
        teamIds: plan.teamIds,
        ...(plan.originTeamId === undefined ? {} : { originTeamId: plan.originTeamId }),
        visibility: spec.visibility ?? "public",
        purpose: purpose.purpose,
        coordinator: plan.coordinator,
    });

    if (project === undefined)
    {
        // ⚠ 판정과 쓰기 사이에 팀이나 하모니가 사라진 때다. 팀이 없는 것과 같게 답하고, 팀 없이 열었다면 하모니가 없는 것이다
        return plan.originTeamId === undefined ? { kind: "no_coordinator" } : { kind: "unknown_team", teamId: plan.originTeamId };
    }

    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "project", projectId: project.id }, createdAt: now.toISOString() });

    return { kind: "opened", project: await withOpener(project, config, now) };
};

/**
 * 조직의 에이전트를 프로젝트에 더한다. 그 프로젝트 공간을 읽고 쓰게 되고, 하모니가 일을 맡길 수 있다. 사람은 더하지 않는다(`person`, 2026-11-17).
 * 하모니는 이미 코디네이터라 따로 더하지 않는다(`managed`). 더하는 사람도 빼는 사람처럼 만든 사람 하나이고 다른 조직원은 `view-only` 다(2026-11-19).
 * 더하는 에이전트는 만든 사람이 고용한 것만이고 남이 고용한 에이전트는 없는 에이전트와 같다(`agent_missing`, 2026-11-20).
 */
export const inviteToProject = async (id: string, invitee: Actor, config: KernelConfig, now: Date = new Date()): Promise<Project | "managed" | "person" | "view-only" | "agent_missing" | undefined> =>
{
    // ⚠ 프로젝트를 다루는 사람은 만든 사람 한 명이다(2026-11-17 · 2026-11-18). 사람을 들이는 길은 없고, 에이전트만 더한다
    if (invitee.type === "user")
    {
        return "person";
    }

    if (await isManagedDeployment(invitee.instanceId, config))
    {
        return "managed";
    }

    const before = await getProject(id, config);

    if (before === undefined)
    {
        return undefined;
    }

    if (!canEditPurpose(config.principal, { kind: "project", projectId: id }, await rosterOf(config)))
    {
        return "view-only";
    }

    // ⚠ 프로젝트에는 만든 사람이 고용한 에이전트만 더한다(2026-11-20, 도메인의 `canJoinProject`). 남이 고용한 에이전트는 없는 것과 같다
    const agent = await config.store.getAgentInstance(config.tenantId, invitee.instanceId);

    if (agent === undefined || !canJoinProject(before, agent))
    {
        return "agent_missing";
    }

    const project = await config.store.inviteToProject(config.tenantId, id, invitee, now.toISOString());
    const joinedNow = !before.invitees.some((row) => row.type === "instance" && row.instanceId === invitee.instanceId);

    // ⚠ 새로 더한 에이전트만 그 에이전트 정의의 트리거를 프로젝트의 줄로 복사한다(2026-11-18). 이미 더한 에이전트를 다시 더해도 줄이 겹치지 않는다
    if (project !== undefined && joinedNow)
    {
        await copyAgentTriggers(id, invitee.instanceId, config, now);
    }

    return project;
};

/**
 * 프로젝트의 앱(2026-11-19). 프로젝트의 턴은 만든 사람이 추가한 앱으로 돌아(`runnerOf`), 화면의 「앱」 탭은 보는 사람이 아니라 만든 사람의 앱 목록을 보인다.
 * 이름과 번호만 돌려주고 그 사람의 연결 상태는 싣지 않는다(보는 것과 그 사람의 연결을 들여다보는 것은 다르다, 보안 리뷰 2026-11-18).
 * 볼 수 없는 프로젝트는 `undefined` 다.
 */
export const projectMakerApps = async (id: string, config: KernelConfig): Promise<ReadonlyArray<{ readonly id: string; readonly name: string }> | undefined> =>
{
    const project = await getProject(id, config);

    if (project === undefined)
    {
        return undefined;
    }

    return (await listApps({ ...config, runner: { kind: "person", userId: project.createdBy } })).map((app) => ({ id: app.id, name: app.name }));
};

/**
 * 따로 더한 에이전트를 프로젝트에서 뺀다(2026-11-18). 그 에이전트의 트리거 줄도 함께 빠진다. 없거나 볼 수 없는 프로젝트면 `undefined`(부재),
 * 고칠 수 없는 사람은 `view-only`(만든 사람만 다룬다, 2026-11-18), 코디네이터(하모니)는 빼지 못해 `coordinator` 다.
 */
export const removeFromProject = async (id: string, agent: AgentActor, config: KernelConfig): Promise<Project | "coordinator" | "view-only" | undefined> =>
{
    const project = await getProject(id, config);

    if (project === undefined)
    {
        return undefined;
    }

    if (project.coordinator.instanceId === agent.instanceId)
    {
        return "coordinator";
    }

    if (!canEditPurpose(config.principal, { kind: "project", projectId: id }, await rosterOf(config)))
    {
        return "view-only";
    }

    // ⚠ 그 에이전트의 앱 이벤트 줄은 DB 가 함께 지우므로, 지우기 전에 앱에서 구독을 뗀다
    await releaseAgentTriggers(id, agent.instanceId, config);

    return config.store.removeFromProject(config.tenantId, id, agent);
};

/**
 * 프로젝트의 코디네이터는 바꾸지 못한다(2026-11-17). 코디네이터는 늘 그 조직의 하모니다. 없는 프로젝트면 `undefined`(부재), 있으면 늘 `fixed` 다.
 */
export const setProjectCoordinator = async (id: string, _coordinator: Actor, config: KernelConfig): Promise<"fixed" | undefined> =>
    (await getProject(id, config)) === undefined ? undefined : "fixed";

/**
 * 프로젝트의 이름 · 고정을 고친다. 없거나 호출하는 쪽이 볼 수 없는 프로젝트면 `undefined` 다(부재).
 *
 * ⚠ **호출하는 쪽이 그 프로젝트를 보는지 먼저 판정한다**(12b). 비공개 프로젝트의 번호만 알면 이름을 바꾸고, 답으로 목적 · 초대한 이 · 코디네이터의
 *    말까지 읽게 된다.
 */
export const updateProject = async (id: string, change: { readonly name?: string; readonly pinned?: boolean }, config: KernelConfig): Promise<Project | undefined> =>
    (await getProject(id, config)) === undefined ? undefined : config.store.updateProject(config.tenantId, id, { ...(change.name === undefined ? {} : { name: change.name.trim() }), ...(change.pinned === undefined ? {} : { pinned: change.pinned }) });

/**
 * 코디네이터에게 말한다. 호출한 사람의 이름으로 프로젝트 채널 본문에 그 말을 남기고, 멘션과 상관없이 코디네이터 에이전트의 채널 세션에 보낸다
 * (`postToCoordinator`). 답은 그 메시지의 스레드에 선다. 남긴 메시지의 번호(스레드의 뿌리)를 돌려주고, 남기지 못했으면 `undefined` 다.
 *
 * ⚠ 2026-11-06 까지는 고용한 에이전트 없는 세션을 열고 말을 프로젝트(`project.messages`)에 적었다. 지난 DB 의 그 말은 본문에 옛 메시지로 남는다.
 */
export const tellCoordinator = async (id: string, message: OutgoingMessage, config: KernelConfig, now: Date = new Date()): Promise<string | undefined> =>
{
    const posted = await postToCoordinator({ kind: "project", projectId: id }, message, config, now);

    return posted.kind === "posted" ? posted.id : undefined;
};

export const projectThreads = async (id: string, config: KernelConfig): Promise<ReadonlyArray<SessionSummary>> => listSessions(config, { projectId: id });

/** 코디네이터의 대화 한 줄. 사람이 한 말이거나 스레드의 소식이다 */
export type CoordinatorLine =
    | { readonly kind: "said"; readonly at: string; readonly text: string; readonly threadId: string }
    | { readonly kind: "report"; readonly at: string; readonly threadId: string; readonly title: string; readonly status: SessionSummary["status"]; readonly text: string };

const reportText = (thread: SessionSummary): string | undefined =>
{
    switch (thread.status)
    {
        case "waiting":
            return " 스레드가 승인을 기다려요. 스레드에서 「허용」이 보이면 눌러 주세요.";
        case "finished":
            return thread.summary === "" ? " 스레드가 끝났어요." : ` 스레드가 끝났어요. ${thread.summary}`;
        case "failed":
            return thread.summary === "" ? " 스레드가 멈췄어요." : ` 스레드가 멈췄어요. ${thread.summary}`;
        case "starting":
        case "running":
            return undefined;
    }
};

/**
 * 코디네이터의 대화. 사람이 한 말과 스레드마다의 마지막 소식을 시각 차례로 늘어놓는다.
 *
 * ⚠ 스레드마다 지금 상태의 소식 하나만 선다. 실행되는 중인 스레드는 소식이 없다.
 * ⚠ 소식의 글은 스레드 이름 뒤에 붙는다. 이름이 어떤 글자로 끝나도 조사가 맞도록 「스레드가」로 잇는다(화면은 이름을 「」로 감싼다).
 */
export const coordinatorLines = (project: Project, threads: ReadonlyArray<SessionSummary>): ReadonlyArray<CoordinatorLine> =>
{
    const said: ReadonlyArray<CoordinatorLine> = project.messages.map((message) => ({ kind: "said", at: message.at, text: message.text, threadId: message.threadId }));
    const reports = threads.flatMap((thread): ReadonlyArray<CoordinatorLine> =>
    {
        const text = reportText(thread);

        return text === undefined ? [] : [{ kind: "report", at: thread.updatedAt, threadId: thread.id, title: thread.title, status: thread.status, text }];
    });

    return [...said, ...reports].sort((a, b) => a.at.localeCompare(b.at));
};
