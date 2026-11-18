import { rmSync } from "node:fs";
import { join, sep } from "node:path";

import { MEMORY_DIR, type SessionRecord } from "@os-playground/agents";
import { fold, type SessionEvent, type SessionStatus } from "@os-playground/session";

import { seatOf, seesSeat, visibleRecords } from "./access";
import { filesOf } from "./app-files";
import { ATTACHMENTS_DIR } from "./attachments";
import { personOf, type KernelConfig } from "./config";
import { controlsSession } from "./project-control";
import { fileTree, insideWorkspace, readWorkspaceFile, type FileNode, type FileRead } from "./files";
import { wakeClock } from "./wake-clock";
import { sessionEnvironment, type SessionEnvironment } from "./session-spec";
import { live, loadSession, placesOf } from "./registry";
import { seatKey } from "./runner/host";
import { notifyEnded } from "./webhooks";
import { workspacePath } from "./workspace";
import { errorText } from "./failure";

/**
 * 세션의 목록과 꼬리표, 작업 폴더의 파일.
 *
 * ⚠ 목록의 행은 DB 의 세션이고, 상태와 둘째 줄(마지막 답이나 실패의 이유)은 그 세션의 이벤트를 접어(`fold`) 얻는다.
 *    실행되는 세션은 메모리의 이벤트를, 아니면 DB 의 이벤트를 읽는다.
 * ⚠ 보관한 세션은 목록에서 뺀다. 삭제하면 DB 의 세션과 이벤트, 그리고 임시 작업 폴더를 함께 삭제한다(인스턴스의 홈 폴더는 남긴다).
 * ⚠ 보관하거나 삭제하면 구독한 앱에 `session.ended` 웹훅을 보낸다. 삭제할 때는 DB 에서 삭제하기 전에 보낸다.
 */
export interface SessionSummary
{
    readonly id: string;
    readonly title: string;
    readonly startedAt: string;
    readonly updatedAt: string;
    readonly status: SessionStatus;
    /** 마지막 답이나 실패의 이유. 스레드 칸의 둘째 줄이다 */
    readonly summary: string;
    /** 사람이 한 말의 수. 채널 스레드의 답글 수를 셀 때 쓴다 */
    readonly said?: number;
    readonly projectId?: string;
    readonly instanceId?: string;
    /** 채널 스레드의 세션이면 그 스레드의 뿌리 메시지 */
    readonly threadId?: string;
    /** 코디네이터의 채널 세션이면 그 채널(10c-5, 하루치 채널 세션이면 날짜도). 「최근 세션」과 DM 은 이 세션을 뺀다 */
    readonly channel?: { readonly key: string; readonly day?: string };
    /**
     * 호출한 사람과 그 배포의 DM 세션이면 `true`(2026-11-08, `dm.ts`). 사이드바의 DM 줄이 이 세션으로 간다. 소유자는 남의 DM 도 보므로, 그 DM 을 연
     * 사람이 호출할 때만 단다
     */
    readonly dm?: true;
    /** DM 스레드면 그 스레드가 선 DM 세션 · 제목 · 연 답의 차례(2026-11-08, `dm-threads.ts`) */
    readonly dmThread?: { readonly parent: string; readonly title: string; readonly turn?: number };
    /** 인스턴스로 연 세션이 고정한 정의의 버전 */
    readonly agentVersion?: number;
    /** 세션이 실행된 환경과 배포의 세션이면 연 때 컴퓨터가 뜬 설정(13단계). 세션 하나의 요약(`sessionSummary`)에만 싣는다 */
    readonly environment?: SessionEnvironment;
    /**
     * 다른 사람이 만든 프로젝트의 세션이라 보기만 하면 `true`(2026-11-18, `project-control.ts`). 화면은 입력칸과 승인 단추 대신 「보기만 할 수 있어요」를
     * 세운다. 세션 하나의 요약(`sessionSummary`)에만 싣는다
     */
    readonly viewOnly?: true;
    readonly pinned: boolean;
    readonly archived: boolean;
}

const eventsOf = async (config: KernelConfig, id: string): Promise<ReadonlyArray<SessionEvent>> =>
{
    const found = live().get(id);

    return found === undefined ? (await config.store.readEvents(id)).map((entry) => entry.event) : found.events.map((timed) => timed.event);
};

const summarize = async (config: KernelConfig, record: SessionRecord): Promise<SessionSummary> =>
{
    const view = fold(await eventsOf(config, record.id));
    const lastReply = [...view.turns].reverse().find((turn) => turn.kind === "replied");

    return {
        id: record.id,
        title: record.title ?? record.header.prompt,
        startedAt: record.header.recordedAt,
        updatedAt: record.updatedAt,
        status: view.status,
        summary: view.error ?? (lastReply?.kind === "replied" ? lastReply.text.split("\n")[0] ?? "" : ""),
        said: view.turns.filter((turn) => turn.kind === "said").length,
        ...(record.projectId === undefined ? {} : { projectId: record.projectId }),
        ...(record.instanceId === undefined ? {} : { instanceId: record.instanceId }),
        ...(record.threadId === undefined ? {} : { threadId: record.threadId }),
        ...(record.header.channel === undefined ? {} : { channel: record.header.channel }),
        ...(record.header.dm === true && record.openedBy !== undefined && record.openedBy === personOf(config)?.userId ? { dm: true } : {}),
        ...(record.header.dmThread === undefined ? {} : { dmThread: record.header.dmThread }),
        ...(record.agentVersion === undefined ? {} : { agentVersion: record.agentVersion }),
        pinned: record.pinned,
        archived: record.archived,
    };
};

export const listSessions = async (
    config: KernelConfig,
    options: { readonly archived?: boolean; readonly projectId?: string; readonly instanceId?: string; readonly threadIds?: ReadonlyArray<string> } = {},
): Promise<ReadonlyArray<SessionSummary>> =>
    Promise.all((await visibleRecords(await config.store.listSessions(config.tenantId, options), config)).map((record) => summarize(config, record)));

export const hasSession = async (id: string, config: KernelConfig): Promise<boolean> => (await loadSession(id, config)) !== undefined;

/** 호출하는 쪽이 볼 수 있는 세션의 행. 다른 조직의 세션이거나 볼 수 없으면 `undefined` 다(부재) */
const visibleRecord = async (id: string, config: KernelConfig): Promise<SessionRecord | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, id);

    return record !== undefined && await seesSeat(await seatOf(record, config), config) ? record : undefined;
};

export const sessionSummary = async (id: string, config: KernelConfig): Promise<SessionSummary | undefined> =>
{
    const record = await visibleRecord(id, config);

    if (record === undefined)
    {
        return undefined;
    }

    const [summary, environment, controls] = await Promise.all([summarize(config, record), sessionEnvironment(record, config), controlsSession(id, config)]);

    return { ...summary, ...(environment === undefined ? {} : { environment }), ...(controls ? {} : { viewOnly: true }) };
};

/**
 * 볼 수 있는 세션인데 다른 사람이 만든 프로젝트의 세션이면 `view-only` 다(2026-11-18, `project-control.ts`). 이름 바꾸기 · 보관 · 삭제는 만든 사람만 한다.
 * 볼 수 없는 세션은 판정하지 않고 없는 것으로 둔다.
 */
const viewOnlyAt = async (id: string, config: KernelConfig): Promise<boolean> => !await controlsSession(id, config);

export const renameSession = async (id: string, title: string, config: KernelConfig): Promise<boolean | "view-only"> =>
{
    if (title.trim() === "" || (await visibleRecord(id, config)) === undefined)
    {
        return false;
    }

    return await viewOnlyAt(id, config) ? "view-only" : (await config.store.updateSession(config.tenantId, id, { title: title.trim() }, new Date().toISOString())) !== undefined;
};

/** 보관 · 고정을 바꾼다. 보관은 만든 사람만 하고(`view-only`), 고정은 보는 사람 누구나 한다 */
export const setSessionFlags = async (id: string, flags: { readonly archived?: boolean; readonly pinned?: boolean }, config: KernelConfig): Promise<boolean | "view-only"> =>
{
    if ((await visibleRecord(id, config)) === undefined)
    {
        return false;
    }

    if (flags.archived !== undefined && await viewOnlyAt(id, config))
    {
        return "view-only";
    }

    const updated = (await config.store.updateSession(config.tenantId, id, flags, new Date().toISOString())) !== undefined;

    if (updated && flags.archived === true)
    {
        await notifyEnded(config, id);
    }

    return updated;
};

/** 세션을 삭제한다. 실행되는 턴이 있으면 멈추고, DB 의 세션과 이벤트와 임시 작업 폴더를 삭제한다 */
export const deleteSession = async (id: string, config: KernelConfig): Promise<boolean | "view-only"> =>
{
    const record = await visibleRecord(id, config);

    if (record === undefined)
    {
        return false;
    }

    if (await viewOnlyAt(id, config))
    {
        return "view-only";
    }

    const running = live().get(id);

    running?.turn?.abort.abort();
    await running?.persisted;
    live().delete(id);

    if (record.instanceId === undefined)
    {
        rmSync(workspacePath(id), { recursive: true, force: true });
        // ⚠ 배포 없는 세션은 세션 하나가 자리다. 그 자리에서 「항상 허용」으로 허락한 규칙은 세션과 함께 삭제한다. 배포의 자리에 적은 규칙은 남는다
        await config.store.forgetPermissionRules(config.tenantId, seatKey(id, undefined, {}));
    }

    await notifyEnded(config, id);

    // ⚠ DB 의 예약은 세션과 함께 사라지지만 바깥 시계(Vercel Schedules)에 건 되풀이는 남는다. 삭제하기 전에 거둔다
    const clock = wakeClock();

    for (const wake of await config.store.listSessionWakes(config.tenantId, { sessionId: id, status: "pending" }))
    {
        await clock.disarm(wake).catch((error: unknown) => console.error(`[kernel] 삭제한 세션의 예약을 바깥 시계에서 거두지 못했어요(${wake.id})`, errorText(error)));
    }

    return config.store.deleteSession(config.tenantId, id);
};

/**
 * 세션의 작업 폴더와 그 세션이 열 수 있는 첨부. 호출하는 쪽이 볼 수 없는 세션이면 `undefined` 다(12b: 남의 DM 의 파일도 읽지 못한다).
 *
 * ⚠ **첨부(`.attachments/`)는 그 세션의 것만 연다.** 인스턴스로 연 세션들은 홈 폴더 하나를 함께 쓰므로, 작업 폴더 안이라는 것만으로는
 *    다른 세션(비공개 채널 · 남의 DM)에 붙인 파일까지 열린다. 이 세션의 이벤트가 적은 첨부의 자리만 남긴다.
 * ⚠ **기억(`.memory/`)은 파일 창구로 열지 않는다.** 홈에는 지난 턴이 펼친 다른 공개 범위(비공개 채널 · DM 의 사람)의 기억이 남을 수
 *    있다. 기억은 범위를 판정하는 기억 창구로만 읽는다.
 */
interface Workspace
{
    readonly cwd: string;
    /** 이 세션의 첨부(사람이 붙인 것 · 화면이 올린 것)의 절대 경로 */
    readonly own: ReadonlySet<string>;
}

const workspaceOf = async (id: string, config: KernelConfig): Promise<Workspace | undefined> =>
{
    const record = await visibleRecord(id, config);

    if (record === undefined)
    {
        return undefined;
    }

    const { cwd } = await placesOf(config, record);
    const session = await loadSession(id, config);
    const files = session === undefined ? [] : filesOf(id, session.events.map((timed) => timed.event));
    const own = new Set(files.flatMap((file) => insideWorkspace(cwd, file.path) ?? []));

    return { cwd, own };
};

const under = (full: string, root: string): boolean => full === root || full.startsWith(`${root}${sep}`);

/** 작업 폴더 안이고, 기억이 아니며, 첨부라면 이 세션의 첨부일 때만 절대 경로를 돌려준다 */
const allowedPath = (workspace: Workspace, path: string): string | undefined =>
{
    const full = insideWorkspace(workspace.cwd, path);

    if (full === undefined || under(full, join(workspace.cwd, MEMORY_DIR)))
    {
        return undefined;
    }

    return under(full, join(workspace.cwd, ATTACHMENTS_DIR)) && !workspace.own.has(full) ? undefined : full;
};

/** 나무에서 다른 세션의 첨부를 걷는다. 이 세션의 첨부가 하나도 없으면 `.attachments` 칸도 세우지 않는다 */
const ownTree = (workspace: Workspace, nodes: ReadonlyArray<FileNode>): ReadonlyArray<FileNode> =>
    nodes.flatMap((node): ReadonlyArray<FileNode> =>
    {
        if (node.path === MEMORY_DIR)
        {
            return [];
        }

        if (node.path !== ATTACHMENTS_DIR)
        {
            return [node];
        }

        const keep = (children: ReadonlyArray<FileNode>): ReadonlyArray<FileNode> => children.flatMap((child): ReadonlyArray<FileNode> =>
            child.kind === "file"
                ? (allowedPath(workspace, child.path) === undefined ? [] : [child])
                : (() =>
                {
                    const kept = keep(child.children ?? []);

                    return kept.length === 0 ? [] : [{ ...child, children: kept }];
                })());
        const children = keep(node.children ?? []);

        return children.length === 0 ? [] : [{ ...node, children }];
    });

export const sessionFiles = async (id: string, config: KernelConfig): Promise<ReadonlyArray<FileNode>> =>
{
    const workspace = await workspaceOf(id, config);

    return workspace === undefined ? [] : ownTree(workspace, fileTree(workspace.cwd));
};

export const readSessionFile = async (id: string, path: string, config: KernelConfig): Promise<FileRead> =>
{
    const workspace = await workspaceOf(id, config);

    if (workspace === undefined)
    {
        return { ok: false, reason: "missing" };
    }

    return allowedPath(workspace, path) === undefined ? { ok: false, reason: "outside" } : readWorkspaceFile(workspace.cwd, path);
};

/** 작업 폴더 안의 파일(첨부는 이 세션의 것)이면 그 절대 경로를, 아니면 `undefined` 를 돌려준다. 그림을 바이트로 낼 때 쓴다 */
export const sessionFilePath = async (id: string, path: string, config: KernelConfig): Promise<string | undefined> =>
{
    const workspace = await workspaceOf(id, config);

    return workspace === undefined ? undefined : allowedPath(workspace, path);
};
