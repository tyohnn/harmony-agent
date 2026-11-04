import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { decodeRecording, fold, type SessionStatus } from "@os-playground/session";

import { readConfig, type KernelConfig } from "./config";
import { fileTree, insideWorkspace, readWorkspaceFile, type FileNode, type FileRead } from "./files";
import { hasLog, logsDir, readLog } from "./logs";
import { readMeta, removeMeta, writeMeta } from "./meta";
import { recordingsDir } from "./recordings";
import { loadSession, placesOf, store } from "./registry";

/**
 * 세션의 목록과 꼬리표, 작업 폴더의 파일, 입력칸이 쓸 능력(슬래시 명령 · 커넥터).
 *
 * ⚠ 목록은 세션 기록을 모두 읽어 접는다(`fold`). 마지막 상태와 마지막 답이 목록의 두 번째 줄이 된다. 세션이 많아지면 4단계의
 *    DB 가 이 일을 맡는다.
 * ⚠ 보관한 세션은 목록에서 뺀다. 지우면 기록 · 꼬리표 · 작업 폴더를 함께 지운다.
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
    readonly projectId?: string;
    readonly pinned: boolean;
    readonly archived: boolean;
}

const summarize = (config: KernelConfig, id: string): SessionSummary | undefined =>
{
    const recording = readLog(placesOf(config, id), id);

    if (recording === undefined)
    {
        return undefined;
    }

    const live = store().get(id);
    const events = live === undefined ? recording.entries.map((entry) => entry.event) : live.events.map((timed) => timed.event);
    const view = fold(events);
    const meta = readMeta(config.root, id);
    const lastReply = [...view.turns].reverse().find((turn) => turn.kind === "replied");
    const lastAt = live?.events.at(-1)?.at ?? recording.entries.at(-1)?.at ?? 0;

    return {
        id,
        title: meta.title ?? recording.header.prompt,
        startedAt: recording.header.recordedAt,
        updatedAt: new Date(Date.parse(recording.header.recordedAt) + lastAt).toISOString(),
        status: view.status,
        summary: view.error ?? (lastReply?.kind === "replied" ? lastReply.text.split("\n")[0] ?? "" : ""),
        ...(meta.projectId === undefined ? {} : { projectId: meta.projectId }),
        pinned: meta.pinned === true,
        archived: meta.archived === true,
    };
};

export const listSessions = (config: KernelConfig = readConfig(), options: { readonly archived?: boolean } = {}): ReadonlyArray<SessionSummary> =>
{
    if (!existsSync(logsDir(config.root)))
    {
        return [];
    }

    return readdirSync(logsDir(config.root))
        .filter((name) => name.endsWith(".jsonl"))
        .map((name) => name.slice(0, -".jsonl".length))
        .flatMap((id) => summarize(config, id) ?? [])
        .filter((summary) => summary.archived === (options.archived === true))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
};

export const hasSession = (id: string, config: KernelConfig = readConfig()): boolean => loadSession(id, config) !== undefined;

export const sessionSummary = (id: string, config: KernelConfig = readConfig()): SessionSummary | undefined =>
    hasLog(config.root, id) ? summarize(config, id) : undefined;

export const renameSession = (id: string, title: string, config: KernelConfig = readConfig()): boolean =>
{
    if (!hasLog(config.root, id) || title.trim() === "")
    {
        return false;
    }

    writeMeta(config.root, id, { title: title.trim() });

    return true;
};

export const setSessionFlags = (id: string, flags: { readonly archived?: boolean; readonly pinned?: boolean }, config: KernelConfig = readConfig()): boolean =>
{
    if (!hasLog(config.root, id))
    {
        return false;
    }

    writeMeta(config.root, id, flags);

    return true;
};

/** 세션을 지운다. 도는 차례가 있으면 멈추고, 기록 · 꼬리표 · 작업 폴더를 지운다 */
export const deleteSession = (id: string, config: KernelConfig = readConfig()): boolean =>
{
    if (!hasLog(config.root, id))
    {
        return false;
    }

    store().get(id)?.turn?.abort.abort();
    store().delete(id);
    rmSync(join(logsDir(config.root), `${id}.jsonl`), { force: true });
    removeMeta(config.root, id);
    rmSync(placesOf(config, id).cwd, { recursive: true, force: true });

    return true;
};

export const sessionFiles = (id: string, config: KernelConfig = readConfig()): ReadonlyArray<FileNode> =>
    hasLog(config.root, id) ? fileTree(placesOf(config, id).cwd) : [];

export const readSessionFile = (id: string, path: string, config: KernelConfig = readConfig()): FileRead =>
    hasLog(config.root, id) ? readWorkspaceFile(placesOf(config, id).cwd, path) : { ok: false, reason: "missing" };

/** 작업 폴더 안의 파일이면 그 절대 경로를, 아니면 `undefined` 를 돌려준다. 그림을 바이트로 낼 때 쓴다 */
export const sessionFilePath = (id: string, path: string, config: KernelConfig = readConfig()): string | undefined =>
    hasLog(config.root, id) ? insideWorkspace(placesOf(config, id).cwd, path) : undefined;

export interface Capabilities
{
    readonly slashCommands: ReadonlyArray<string>;
    readonly mcpServers: ReadonlyArray<{ readonly name: string; readonly status: string }>;
}

/**
 * 입력칸의 슬래시 명령과 커넥터. 세션을 열기 전에도 보여야 해서 가장 늦은 세션 기록 · 녹취의 `session.started` 에서 읽는다.
 *
 * ⚠ 아직 세션을 한 번도 열지 않았으면 빈 목록이다.
 */
export const capabilities = (config: KernelConfig = readConfig()): Capabilities =>
{
    const places = { cwd: "/", root: config.root };
    const files = [logsDir(config.root), recordingsDir(config.root)]
        .filter((dir) => existsSync(dir))
        .flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith(".jsonl")).map((name) => join(dir, name)));
    const started = files
        .flatMap((file) =>
        {
            const result = decodeRecording(readFileSync(file, "utf8"), places);

            return result.ok ? [result.recording] : [];
        })
        .sort((a, b) => b.header.recordedAt.localeCompare(a.header.recordedAt))
        .flatMap((recording) => recording.entries.flatMap((entry) => (entry.event.kind === "session.started" && entry.event.slashCommands !== undefined ? [entry.event] : [])).slice(-1));
    const latest = started[0];

    return latest === undefined || latest.kind !== "session.started"
        ? { slashCommands: [], mcpServers: [] }
        : { slashCommands: latest.slashCommands ?? [], mcpServers: latest.mcpServers ?? [] };
};
