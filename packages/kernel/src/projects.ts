import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { listSessions, type SessionSummary } from "./catalog";
import { readConfig, type KernelConfig } from "./config";
import { startSession, type OutgoingMessage } from "./turns";

/**
 * 프로젝트. 세션(스레드) 여럿을 묶고, 코디네이터가 스레드를 열고 그 소식을 모아 보고한다(설계 노트 항목 7).
 *
 * ⚠ **코디네이터는 아직 규칙으로 돈다(v0).** 사람이 코디네이터에게 말하면 그 말을 위임장으로 삼아 프로젝트의 스레드를 하나 연다.
 *    스레드가 승인을 기다리거나 끝나거나 멈추면 코디네이터의 대화에 보고가 선다(`coordinatorReports`). 누구에게 맡길지 정하는
 *    모델 코디네이터는 실물 열쇠로 녹취를 뜬 뒤에 들인다.
 * ⚠ 프로젝트는 `.sessions/projects/<번호>.json` 에 둔다. 4단계에서 DB 의 표가 된다.
 */
export interface ProjectMessage
{
    readonly text: string;
    readonly threadId: string;
    readonly at: string;
}

export interface Project
{
    readonly id: string;
    readonly name: string;
    readonly createdAt: string;
    readonly pinned: boolean;
    readonly messages: ReadonlyArray<ProjectMessage>;
}

const dir = (root: string): string => join(root, ".sessions", "projects");

const file = (root: string, id: string): string => join(dir(root), `${id}.json`);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const parse = (text: string): Project | undefined =>
{
    try
    {
        const value: unknown = JSON.parse(text);

        if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string" || typeof value.createdAt !== "string")
        {
            return undefined;
        }

        const messages = Array.isArray(value.messages)
            ? value.messages.flatMap((message): ReadonlyArray<ProjectMessage> =>
                isRecord(message) && typeof message.text === "string" && typeof message.threadId === "string" && typeof message.at === "string"
                    ? [{ text: message.text, threadId: message.threadId, at: message.at }]
                    : [])
            : [];

        return { id: value.id, name: value.name, createdAt: value.createdAt, pinned: value.pinned === true, messages };
    }
    catch
    {
        return undefined;
    }
};

const write = (root: string, project: Project): Project =>
{
    mkdirSync(dir(root), { recursive: true });
    writeFileSync(file(root, project.id), `${JSON.stringify(project, null, 2)}\n`);

    return project;
};

export const getProject = (id: string, config: KernelConfig = readConfig()): Project | undefined =>
    /^[0-9a-f-]{36}$/.test(id) && existsSync(file(config.root, id)) ? parse(readFileSync(file(config.root, id), "utf8")) : undefined;

export const listProjects = (config: KernelConfig = readConfig()): ReadonlyArray<Project> =>
    existsSync(dir(config.root))
        ? readdirSync(dir(config.root))
            .filter((name) => name.endsWith(".json"))
            .flatMap((name) => parse(readFileSync(join(dir(config.root), name), "utf8")) ?? [])
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : [];

export const createProject = (name: string, config: KernelConfig = readConfig(), now: Date = new Date()): Project =>
    write(config.root, { id: randomUUID(), name: name.trim(), createdAt: now.toISOString(), pinned: true, messages: [] });

export const updateProject = (id: string, change: { readonly name?: string; readonly pinned?: boolean }, config: KernelConfig = readConfig()): Project | undefined =>
{
    const project = getProject(id, config);

    return project === undefined
        ? undefined
        : write(config.root, { ...project, ...(change.name === undefined ? {} : { name: change.name.trim() }), ...(change.pinned === undefined ? {} : { pinned: change.pinned }) });
};

/** 코디네이터에게 말한다. 그 말로 프로젝트의 스레드를 하나 열고, 말과 스레드를 프로젝트에 적는다 */
export const tellCoordinator = (id: string, message: OutgoingMessage, config: KernelConfig = readConfig(), now: Date = new Date()): string | undefined =>
{
    const project = getProject(id, config);

    if (project === undefined)
    {
        return undefined;
    }

    const started = startSession(message, config, { projectId: id });

    write(config.root, { ...project, messages: [...project.messages, { text: message.text, threadId: started.id, at: now.toISOString() }] });

    return started.id;
};

export const projectThreads = (id: string, config: KernelConfig = readConfig()): ReadonlyArray<SessionSummary> =>
    listSessions(config).filter((session) => session.projectId === id);

/** 코디네이터의 대화 한 줄. 사람이 한 말이거나 스레드의 소식이다 */
export type CoordinatorLine =
    | { readonly kind: "said"; readonly at: string; readonly text: string; readonly threadId: string }
    | { readonly kind: "report"; readonly at: string; readonly threadId: string; readonly title: string; readonly status: SessionSummary["status"]; readonly text: string };

const reportText = (thread: SessionSummary): string | undefined =>
{
    switch (thread.status)
    {
        case "waiting":
            return "가 승인을 기다려요. 스레드에서 「허용」이 보이면 눌러 주세요.";
        case "finished":
            return thread.summary === "" ? "가 끝났어요." : `가 끝났어요. ${thread.summary}`;
        case "failed":
            return thread.summary === "" ? "가 멈췄어요." : `가 멈췄어요. ${thread.summary}`;
        case "starting":
        case "running":
            return undefined;
    }
};

/**
 * 코디네이터의 대화. 사람이 한 말과 스레드마다의 마지막 소식을 시각 차례로 늘어놓는다.
 *
 * ⚠ 스레드마다 지금 상태의 소식 하나만 선다. 도는 중인 스레드는 소식이 없다.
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
