import { randomUUID } from "node:crypto";

import { canCoordinate, canSeeChannel, isParticipant, planProject, purposeVerdict, type Actor, type ChannelVisibility, type Project, type ProjectSpec } from "@os-playground/agents";

import { rosterOf } from "./access";
import { listSessions, type SessionSummary } from "./catalog";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import { listTeams } from "./teams";
import { startSession, type OutgoingMessage } from "./turns";

/**
 * 프로젝트. 세션(스레드) 여럿을 묶고, 코디네이터가 스레드를 열고 그 소식을 모아 보고한다(설계 노트 항목 7).
 *
 * ⚠ **코디네이터는 아직 규칙으로 돈다(v0).** 사람이 코디네이터에게 말하면 그 말을 위임장으로 삼아 프로젝트의 스레드를 하나 연다.
 *    스레드가 승인을 기다리거나 끝나거나 멈추면 코디네이터의 대화에 보고가 선다(`coordinatorLines`). 누구에게 맡길지 정하는
 *    모델 코디네이터는 실물 열쇠로 녹취를 뜬 뒤에 들인다.
 * ⚠ 프로젝트와 코디네이터에게 한 말은 장부(`os.project` · `os.project_message`)에 둔다.
 * ⚠ **10단계부터 프로젝트는 팀과 함께 연다(`openProject`).** 팀과 프로젝트는 여럿 대 여럿이고, 연 팀은 템플릿을 고를 출처로만
 *    적는다. 진행 담당은 고르지 않으면 연 팀의 팀장 에이전트이고, 참여한 이 가운데서 바꾼다. 팀 없이 여는 `createProject` 는
 *    9단계까지의 프로젝트와 같고 그대로 돈다.
 * ⚠ **프로젝트 채널은 공개이거나 비공개다(12b).** 목록과 상세는 부르는 쪽이 볼 수 있는 프로젝트만 준다(`canSeeChannel`). 사람이 프로젝트를
 *    열었는데 그 사람이 참여한 이가 아니면 따로 초대해 구성원으로 세운다. 채널에서 에이전트를 부르려면 구성원이어야 하기 때문이다.
 */
export type { Project, ProjectMessage } from "@os-playground/agents";

/** 부르는 쪽이 볼 수 있는 프로젝트. 최근에 연 것이 앞이다 */
export const listProjects = async (config: KernelConfig): Promise<ReadonlyArray<Project>> =>
{
    const roster = await rosterOf(config);

    return roster.projects.filter((project) => canSeeChannel(config.principal, { kind: "project", projectId: project.id }, roster));
};

/** 프로젝트 하나. 없거나 부르는 쪽이 볼 수 없는 프로젝트면 `undefined` 다(부재) */
export const getProject = async (id: string, config: KernelConfig): Promise<Project | undefined> => (await listProjects(config)).find((project) => project.id === id);

/** 연 사람이 참여한 이가 아니면 초대해 구성원으로 세운다. 사람 없이 열었으면 그대로다 */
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

/** 팀 없이 프로젝트를 연다. 목적은 앞뒤 빈칸을 걷어 적고 200자를 넘으면 열지 않는다(창구가 먼저 잰다) */
export const createProject = async (name: string, config: KernelConfig, now: Date = new Date(), visibility: ChannelVisibility = "public", purpose = ""): Promise<Project> =>
{
    const verdict = purposeVerdict(purpose);

    if (verdict.kind === "too_long")
    {
        throw new Error(`프로젝트의 목적은 ${verdict.limit}자까지예요`);
    }

    await ensureTenant(config);

    const created = await config.store.createProject(config.tenantId, { id: randomUUID(), name: name.trim(), createdAt: now.toISOString(), pinned: true, visibility, purpose: verdict.purpose });

    // ⚠ 팀 없는 프로젝트는 장부가 거절할 까닭이 없다. 그래도 비면 장부가 어긋난 것이라 조용히 넘기지 않는다
    if (created === undefined)
    {
        throw new Error("프로젝트를 만들지 못했어요");
    }

    return withOpener(created, config, now);
};

export interface ProjectOpening extends ProjectSpec
{
    readonly name: string;
    /** 프로젝트 채널의 공개 여부. 고르지 않으면 공개다 */
    readonly visibility?: ChannelVisibility;
    /** 프로젝트 채널의 목적(200자). 비우거나 주지 않으면 빈 목적이다 */
    readonly purpose?: string;
}

export type OpenedProject =
    | { readonly kind: "opened"; readonly project: Project }
    | { readonly kind: "unknown_team"; readonly teamId: string }
    | { readonly kind: "outsider_coordinator" }
    | { readonly kind: "long_purpose"; readonly limit: number };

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

    await ensureTenant(config);

    // ⚠ 볼 수 없는 비공개 팀은 없는 팀이다
    const plan = planProject(spec, await listTeams(config));

    if (plan.kind !== "planned")
    {
        return plan;
    }

    const project = await config.store.createProject(config.tenantId, {
        id: randomUUID(),
        name: spec.name.trim(),
        createdAt: now.toISOString(),
        pinned: true,
        teamIds: plan.teamIds,
        originTeamId: plan.originTeamId,
        visibility: spec.visibility ?? "public",
        purpose: purpose.purpose,
        ...(plan.coordinator === undefined ? {} : { coordinator: plan.coordinator }),
    });

    if (project === undefined)
    {
        // ⚠ 판정과 쓰기 사이에 팀이 사라진 때다. 팀이 없는 것과 같게 답한다
        return { kind: "unknown_team", teamId: plan.originTeamId };
    }

    await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: { kind: "project", projectId: project.id }, createdAt: now.toISOString() });

    return { kind: "opened", project: await withOpener(project, config, now) };
};

/** 조직의 사람이나 에이전트를 프로젝트에 따로 초대한다. 그 프로젝트 공간을 읽고 쓰게 되고, 진행 담당으로 고를 수 있다 */
export const inviteToProject = async (id: string, invitee: Actor, config: KernelConfig, now: Date = new Date()): Promise<Project | undefined> =>
    config.store.inviteToProject(config.tenantId, id, invitee, now.toISOString());

/** 진행 담당을 바꾸거나 비운다(`null`). 참여한 팀의 팀원이나 초대받은 이가 아니면 `outsider` 다 */
export const setProjectCoordinator = async (id: string, coordinator: Actor | null, config: KernelConfig): Promise<Project | "outsider" | undefined> =>
{
    const project = await getProject(id, config);

    if (project === undefined)
    {
        return undefined;
    }

    if (coordinator !== null && !canCoordinate(project, await config.store.listTeams(config.tenantId), coordinator))
    {
        return "outsider";
    }

    return config.store.setProjectCoordinator(config.tenantId, id, coordinator);
};

/**
 * 프로젝트의 이름 · 고정을 고친다. 없거나 부르는 쪽이 볼 수 없는 프로젝트면 `undefined` 다(부재).
 *
 * ⚠ **부르는 쪽이 그 프로젝트를 보는지 먼저 판정한다**(12b). 비공개 프로젝트의 번호만 알면 이름을 바꾸고, 답으로 목적 · 초대한 이 · 코디네이터의
 *    말까지 읽게 된다.
 */
export const updateProject = async (id: string, change: { readonly name?: string; readonly pinned?: boolean }, config: KernelConfig): Promise<Project | undefined> =>
    (await getProject(id, config)) === undefined ? undefined : config.store.updateProject(config.tenantId, id, { ...(change.name === undefined ? {} : { name: change.name.trim() }), ...(change.pinned === undefined ? {} : { pinned: change.pinned }) });

/** 코디네이터에게 말한다. 그 말로 프로젝트의 스레드를 하나 열고, 말과 스레드를 프로젝트에 적는다 */
export const tellCoordinator = async (id: string, message: OutgoingMessage, config: KernelConfig, now: Date = new Date()): Promise<string | undefined> =>
{
    const project = await getProject(id, config);

    if (project === undefined)
    {
        return undefined;
    }

    const started = await startSession(message, config, { projectId: id });

    await config.store.addProjectMessage(config.tenantId, id, { text: message.text, threadId: started.id, at: now.toISOString() });

    return started.id;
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
 * ⚠ 스레드마다 지금 상태의 소식 하나만 선다. 도는 중인 스레드는 소식이 없다.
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
