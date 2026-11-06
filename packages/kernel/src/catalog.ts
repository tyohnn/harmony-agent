import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { SessionRecord } from "@os-playground/ledger";
import { decodeRecording, fold, type SessionEvent, type SessionStatus } from "@os-playground/session";

import { seatOf, seesSeat, visibleRecords } from "./access";
import { type KernelConfig } from "./config";
import { fileTree, insideWorkspace, readWorkspaceFile, type FileNode, type FileRead } from "./files";
import { recordingsDir } from "./recordings";
import { sessionEnvironment, type SessionEnvironment } from "./session-spec";
import { live, loadSession, placesOf } from "./registry";
import { notifyEnded } from "./webhooks";
import { workspacePath } from "./workspace";

/**
 * 세션의 목록과 꼬리표, 작업 폴더의 파일, 입력칸이 쓸 능력(슬래시 명령 · 커넥터).
 *
 * ⚠ 목록의 행은 장부의 세션이고, 상태와 둘째 줄(마지막 답이나 실패의 까닭)은 그 세션의 사건을 접어(`fold`) 얻는다.
 *    도는 세션은 메모리의 사건을, 아니면 장부의 사건을 읽는다.
 * ⚠ 보관한 세션은 목록에서 뺀다. 지우면 장부의 세션과 사건, 그리고 임시 작업 폴더를 함께 지운다(인스턴스의 홈 폴더는 남긴다).
 * ⚠ 보관하거나 지우면 구독한 앱에 `session.ended` 웹훅을 보낸다. 지울 때는 장부에서 지우기 전에 보낸다.
 */
export interface SessionSummary
{
    readonly id: string;
    readonly title: string;
    readonly startedAt: string;
    readonly updatedAt: string;
    readonly status: SessionStatus;
    /** 마지막 답이나 실패의 까닭. 스레드 칸의 둘째 줄이다 */
    readonly summary: string;
    /** 사람이 한 말의 수. 채널 스레드의 답글 수를 셀 때 쓴다 */
    readonly said?: number;
    readonly projectId?: string;
    readonly instanceId?: string;
    /** 채널 스레드의 세션이면 그 스레드의 뿌리 메시지 */
    readonly threadId?: string;
    /** 코디네이터의 채널 세션이면 그 채널(10c-5, 하루치 채널 세션이면 날짜도). 「최근 세션」과 DM 은 이 세션을 뺀다 */
    readonly channel?: { readonly key: string; readonly day?: string };
    /** 인스턴스로 연 세션이 고정한 정의의 버전 */
    readonly agentVersion?: number;
    /** 세션이 돈 환경과 배포의 세션이면 연 때 컴퓨터가 뜬 설정(13단계). 세션 하나의 요약(`sessionSummary`)에만 싣는다 */
    readonly environment?: SessionEnvironment;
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

/** 부르는 쪽이 볼 수 있는 세션의 행. 다른 조직의 세션이거나 볼 수 없으면 `undefined` 다(부재) */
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

    const [summary, environment] = await Promise.all([summarize(config, record), sessionEnvironment(record, config)]);

    return environment === undefined ? summary : { ...summary, environment };
};

export const renameSession = async (id: string, title: string, config: KernelConfig): Promise<boolean> =>
    title.trim() !== "" && (await visibleRecord(id, config)) !== undefined && (await config.store.updateSession(config.tenantId, id, { title: title.trim() }, new Date().toISOString())) !== undefined;

export const setSessionFlags = async (id: string, flags: { readonly archived?: boolean; readonly pinned?: boolean }, config: KernelConfig): Promise<boolean> =>
{
    const updated = (await visibleRecord(id, config)) !== undefined && (await config.store.updateSession(config.tenantId, id, flags, new Date().toISOString())) !== undefined;

    if (updated && flags.archived === true)
    {
        await notifyEnded(config, id);
    }

    return updated;
};

/** 세션을 지운다. 도는 차례가 있으면 멈추고, 장부의 세션과 사건과 임시 작업 폴더를 지운다 */
export const deleteSession = async (id: string, config: KernelConfig): Promise<boolean> =>
{
    const record = await visibleRecord(id, config);

    if (record === undefined)
    {
        return false;
    }

    const running = live().get(id);

    running?.turn?.abort.abort();
    await running?.persisted;
    live().delete(id);

    if (record.instanceId === undefined)
    {
        rmSync(workspacePath(id), { recursive: true, force: true });
    }

    await notifyEnded(config, id);

    return config.store.deleteSession(config.tenantId, id);
};

/** 세션의 작업 폴더. 부르는 쪽이 볼 수 없는 세션이면 `undefined` 다(12b: 남의 DM 의 파일도 읽지 못한다) */
const cwdOf = async (id: string, config: KernelConfig): Promise<string | undefined> =>
{
    const record = await visibleRecord(id, config);

    return record === undefined ? undefined : (await placesOf(config, record)).cwd;
};

export const sessionFiles = async (id: string, config: KernelConfig): Promise<ReadonlyArray<FileNode>> =>
{
    const cwd = await cwdOf(id, config);

    return cwd === undefined ? [] : fileTree(cwd);
};

export const readSessionFile = async (id: string, path: string, config: KernelConfig): Promise<FileRead> =>
{
    const cwd = await cwdOf(id, config);

    return cwd === undefined ? { ok: false, reason: "missing" } : readWorkspaceFile(cwd, path);
};

/** 작업 폴더 안의 파일이면 그 절대 경로를, 아니면 `undefined` 를 돌려준다. 그림을 바이트로 낼 때 쓴다 */
export const sessionFilePath = async (id: string, path: string, config: KernelConfig): Promise<string | undefined> =>
{
    const cwd = await cwdOf(id, config);

    return cwd === undefined ? undefined : insideWorkspace(cwd, path);
};

export interface Capabilities
{
    readonly slashCommands: ReadonlyArray<string>;
    readonly mcpServers: ReadonlyArray<{ readonly name: string; readonly status: string }>;
}

const startedOf = (events: ReadonlyArray<SessionEvent>): Capabilities | undefined =>
{
    const started = events.flatMap((event) => (event.kind === "session.started" && event.slashCommands !== undefined ? [event] : [])).at(-1);

    return started === undefined ? undefined : { slashCommands: started.slashCommands ?? [], mcpServers: started.mcpServers ?? [] };
};

/**
 * 입력칸의 슬래시 명령과 커넥터. 세션을 열기 전에도 보여야 해서 가장 최근 세션의 `session.started` 에서 읽고, 그것이 없으면
 * 가장 늦은 녹취에서 읽는다.
 *
 * ⚠ 세션도 녹취도 없으면 빈 목록이다.
 */
export const capabilities = async (config: KernelConfig): Promise<Capabilities> =>
{
    const latest = (await config.store.listSessions(config.tenantId))[0];
    const fromSession = latest === undefined ? undefined : startedOf(await eventsOf(config, latest.id));

    if (fromSession !== undefined)
    {
        return fromSession;
    }

    const dir = recordingsDir(config.root);
    const places = { cwd: "/", root: config.root };
    const recordings = (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".jsonl")) : [])
        .flatMap((name) =>
        {
            const result = decodeRecording(readFileSync(join(dir, name), "utf8"), places);

            return result.ok ? [result.recording] : [];
        })
        .sort((a, b) => b.header.recordedAt.localeCompare(a.header.recordedAt));

    return recordings.map((recording) => startedOf(recording.entries.map((entry) => entry.event))).find((found) => found !== undefined) ?? { slashCommands: [], mcpServers: [] };
};
