import { NOBODY, runnerOf, type Project, type Runner, type SessionRecord } from "@os-playground/agents";
import { speakerOf } from "@os-playground/session";

import { seatOf } from "./access";
import type { KernelConfig } from "./config";

/**
 * 턴과 세션에 묶인 부름의 실행 주체(2026-11-18). 판정은 도메인의 `runnerOf` 하나이고, 여기서는 그 재료(프로젝트 · 시작한 사람 · 대화를 연 사람)를 DB 에서
 * 모은다.
 *
 * ⚠ **그 턴의 프로젝트는 세션이 선 채널로 찾는다.** 프로젝트 채널의 코디네이터 세션 · 스레드 세션이 그 프로젝트의 턴이다. 자리 없이 실행된 고용한 에이전트의 턴(일정 ·
 *    웹훅 · 앱 이벤트 · 지금 실행)은 그 고용한 에이전트가 코디네이터인 프로젝트가 꼭 하나일 때 그 프로젝트의 턴으로 본다. 여럿이면 어느 프로젝트의 턴인지 정할 수 없어
 *    프로젝트 없는 턴이다(사람이 프로젝트 기획을 아직 논의 중이라 `runnerOf` 와 함께 바꾸기 쉽게 이 함수 하나에 둔다).
 */
export type RunnerSource = Pick<SessionRecord, "openedBy" | "threadId" | "projectId" | "header" | "instanceId">;

/** 그 세션의 턴이 선 프로젝트. 없으면 `undefined` 다 */
export const projectOfSession = async (record: RunnerSource, config: KernelConfig): Promise<Project | undefined> =>
{
    const seat = await seatOf(record, config);

    if (seat.channel?.kind === "project")
    {
        return config.store.getProject(config.tenantId, seat.channel.projectId);
    }

    // ⚠ 채널에 서지 않고 사람이 열지도 않은 고용한 에이전트의 세션만 그 고용한 에이전트가 맡은 프로젝트를 본다
    if (seat.channel !== undefined || record.openedBy !== undefined || record.instanceId === undefined)
    {
        return undefined;
    }

    return projectOfDeployment(record.instanceId, config);
};

/** 그 고용한 에이전트가 코디네이터인 프로젝트가 꼭 하나면 그 프로젝트다 */
export const projectOfDeployment = async (deploymentId: string, config: KernelConfig): Promise<Project | undefined> =>
{
    const coordinated = (await config.store.listProjects(config.tenantId)).filter((project) => project.coordinator.instanceId === deploymentId);

    return coordinated.length === 1 ? coordinated[0] : undefined;
};

/** 도메인에 넘길 프로젝트의 재료 */
const projectOrigin = (project: Project | undefined): { readonly project?: { readonly createdBy: string } } =>
    project === undefined ? {} : { project: { createdBy: project.createdBy } };

/** 그 세션의 턴의 실행 주체. `starter` 는 그 턴을 시작한 사람(사람이 보낸 메시지의 보낸 이)이다 */
export const sessionRunner = async (record: RunnerSource, starter: string | undefined, config: KernelConfig): Promise<Runner> =>
{
    const project = await projectOfSession(record, config);

    return runnerOf({
        ...projectOrigin(project),
        ...(starter === undefined ? {} : { starter }),
        ...(record.openedBy === undefined ? {} : { dmOwner: record.openedBy }),
    });
};

/**
 * 고용한 에이전트에 묶인 부름(앱 이벤트 구독 · 끊기)의 실행 주체. 그 고용한 에이전트가 맡은 프로젝트가 하나면 그 프로젝트를 만든 사람이고, 아니면 호출한 사람이다(사람 없이 실행되는
 * 길은 아무도 아니다).
 */
export const deploymentRunner = async (deploymentId: string, config: KernelConfig): Promise<Runner> =>
    runnerOf({ ...projectOrigin(await projectOfDeployment(deploymentId, config)), ...(config.principal.kind === "person" ? { starter: config.principal.userId } : {}) });

/** 그 세션에서 마지막으로 턴을 시작한 사람(마지막 `user.said` 의 말한 이). 사람이 시작한 턴이 없으면 `undefined` 다 */
const lastStarter = async (sessionId: string, config: KernelConfig): Promise<string | undefined> =>
{
    const said = (await config.store.readEvents(sessionId)).flatMap((entry) => (entry.kind === "event" && entry.event.kind === "user.said" ? [entry.event] : [])).at(-1);

    return said === undefined ? undefined : speakerOf(said)?.userId;
};

/**
 * 세션 하나의 실행 주체를 실은 설정. 실물 턴(`turn-real.ts`)과 세션의 이벤트를 앱에 알리는 웹훅, 앱이 그 세션의 키로 호출하는 API 처럼 그 세션의 앱을 읽는
 * 길이 쓴다. `starter` 는 그 턴을 시작한 사람이고 `null` 이면 사람이 시작하지 않은 턴이다. 주지 않으면 호출한 사람, 사람 없이 호출했으면 그 세션의 마지막 턴을
 * 시작한 사람이다(앱이 키로 부르는 길은 그 키를 받은 턴의 실행 주체로 읽는다). 없는 세션이면 아무도 아니다(앱이 없다).
 */
export const withSessionRunner = async (sessionId: string, config: KernelConfig, starter?: string | null): Promise<KernelConfig> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const inferred = config.principal.kind === "person" ? config.principal.userId : record === undefined ? undefined : await lastStarter(sessionId, config);
    const person = starter === null ? undefined : starter ?? inferred;

    return { ...config, runner: record === undefined ? NOBODY : await sessionRunner(record, person, config) };
};
