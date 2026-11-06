import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";

import { fileParamsOf, resolveFileParams, type FileRef } from "@os-playground/apps";
import type { SessionEvent } from "@os-playground/session";

import { saveAttachments, type Upload } from "./attachments";
import { type KernelConfig } from "./config";
import { insideWorkspace } from "./files";
import { publicUrl } from "./grants";
import { contextOf, loadSession } from "./registry";

/**
 * 세션의 파일과 그 내려받기 주소(7b). ChatGPT 의 `uploadFile` · `selectFiles` · `getFileDownloadUrl` · `openai/fileParams` 를 이 창의
 * 첨부(작업 폴더의 `.attachments/`)에 잇는다.
 *
 * ⚠ **화면이 올린 파일은 그 세션의 첨부가 된다.** 바이트는 사람이 말에 붙인 파일과 같은 `.attachments/` 에 두고, 사건 `app.file` 에
 *    서버가 지은 번호(`file_…`)를 남긴다. 사람이 말에 붙인 파일도 같은 목록에 서고, 번호는 세션과 자리로 짓는다.
 * ⚠ **내려받기 주소는 서버만 짓고 5분 뒤에 끝난다.** 파일 번호 · 세션 · 끝나는 때를 서버의 비밀로 서명한다. 모델이 지어낸 주소나
 *    다른 세션의 번호로는 받지 못한다. 앱 서버가 읽을 수 있게 창의 바깥 주소(`OS_PUBLIC_URL`)로 짓는다.
 * ⚠ 비밀은 `KERNEL_APP_SECRET` 에서 이 쓰임의 열쇠를 따로 뽑고, 없으면 프로세스가 뜰 때 새로 만든다.
 */
export const FILE_LIMIT = 20 * 1024 * 1024;

export const URL_LIFETIME_MS = 5 * 60 * 1000;

export interface SessionFile
{
    readonly fileId: string;
    readonly name: string;
    readonly mediaType: string;
    readonly size: number;
    /** 작업 폴더 안의 자리 */
    readonly path: string;
    readonly source: "widget" | "attachment";
}

const holder = globalThis as typeof globalThis & { osPlaygroundFileSecret?: Buffer };

const secret = (): Buffer =>
{
    const fromEnv = process.env.KERNEL_APP_SECRET ?? "";

    holder.osPlaygroundFileSecret ??= fromEnv === "" ? randomBytes(32) : createHmac("sha256", fromEnv).update("os-playground/file-url").digest();

    return holder.osPlaygroundFileSecret;
};

const sign = (body: string): string => createHmac("sha256", secret()).update(body).digest("base64url");

const attachmentId = (sessionId: string, path: string): string => `file_${createHash("sha256").update(`${sessionId}\u0000${path}`).digest("hex").slice(0, 24)}`;

/** 세션의 파일. 사람이 말에 붙인 파일을 먼저, 화면이 올린 파일을 뒤에 둔다 */
export const filesOf = (sessionId: string, events: ReadonlyArray<SessionEvent>): ReadonlyArray<SessionFile> =>
{
    const attached = events.flatMap((event) => (event.kind === "user.said" ? event.attachments ?? [] : []));
    const unique = attached.filter((attachment, index) => attached.findIndex((other) => other.path === attachment.path) === index);

    return [
        ...unique.map((attachment): SessionFile => ({ fileId: attachmentId(sessionId, attachment.path), name: attachment.name, mediaType: attachment.mediaType, size: attachment.size, path: attachment.path, source: "attachment" })),
        ...events.flatMap((event): ReadonlyArray<SessionFile> => (event.kind === "app.file" ? [{ fileId: event.fileId, name: event.name, mediaType: event.mediaType, size: event.size, path: event.path, source: "widget" }] : [])),
    ];
};

const eventsOf = async (sessionId: string, config: KernelConfig): Promise<ReadonlyArray<SessionEvent> | undefined> =>
    (await loadSession(sessionId, config))?.events.map((timed) => timed.event);

/** 세션의 파일 목록. 화면의 `selectFiles` 가 고를 목록이다 */
export const sessionFileList = async (sessionId: string, config: KernelConfig): Promise<ReadonlyArray<SessionFile> | undefined> =>
{
    const events = await eventsOf(sessionId, config);

    return events === undefined ? undefined : filesOf(sessionId, events);
};

export type SaveResult = { readonly ok: true; readonly file: SessionFile } | { readonly ok: false; readonly reason: "missing" | "too-large" };

/** 화면이 올린 파일을 그 세션의 첨부로 둔다. 그 세션에 그 화면이 있어야 한다 */
export const saveWidgetFile = async (sessionId: string, toolUseId: string, upload: Upload, config: KernelConfig, now: number = Date.now()): Promise<SaveResult> =>
{
    const session = await loadSession(sessionId, config);
    const events = session?.events.map((timed) => timed.event) ?? [];
    const widget = events.find((event) => (event.kind === "app.widget" || event.kind === "app.call") && event.toolUseId === toolUseId);

    if (session === undefined || widget === undefined || (widget.kind !== "app.widget" && widget.kind !== "app.call"))
    {
        return { ok: false, reason: "missing" };
    }

    if (Buffer.byteLength(upload.data, "base64") > FILE_LIMIT)
    {
        return { ok: false, reason: "too-large" };
    }

    const [attachment] = saveAttachments(session.places.cwd, sessionId, [upload], now);

    if (attachment === undefined)
    {
        return { ok: false, reason: "missing" };
    }

    const file: SessionFile = { fileId: `file_${randomBytes(12).toString("hex")}`, name: attachment.name, mediaType: attachment.mediaType, size: attachment.size, path: attachment.path, source: "widget" };

    contextOf(session, "", new AbortController().signal).emit({ kind: "app.file", appId: widget.appId, toolUseId, fileId: file.fileId, name: file.name, mediaType: file.mediaType, size: file.size, path: file.path });

    return { ok: true, file };
};

/**
 * 서명한 내려받기 주소. 창의 라우트 `GET /api/files/[fileId]` 와 같아야 한다.
 *
 * ⚠ 조직(`tenant`)도 서명한다. 사람의 쿠키 없이 받는 주소라서 창구가 주소의 조직으로 커널을 부르고, 조직을 바꿔 적으면 서명이 맞지 않는다.
 */
export const signedFileUrl = (sessionId: string, fileId: string, tenantId: string, now: number, env: NodeJS.ProcessEnv = process.env): string =>
{
    const expires = now + URL_LIFETIME_MS;
    const query = new URLSearchParams({ tenant: tenantId, session: sessionId, expires: String(expires), signature: sign(`${fileId}.${sessionId}.${expires}.${tenantId}`) });

    return `${publicUrl(env)}/api/files/${encodeURIComponent(fileId)}?${query.toString()}`;
};

/** 그 세션의 파일이면 새 내려받기 주소를 짓는다 */
export const fileDownloadUrl = async (sessionId: string, fileId: string, config: KernelConfig, now: number = Date.now()): Promise<string | undefined> =>
{
    const files = await sessionFileList(sessionId, config);

    return files?.some((file) => file.fileId === fileId) === true ? signedFileUrl(sessionId, fileId, config.tenantId, now) : undefined;
};

export type DownloadResult =
    | { readonly ok: true; readonly path: string; readonly name: string; readonly mediaType: string }
    | { readonly ok: false; readonly reason: "expired" | "forbidden" | "missing" };

/** 내려받기 주소를 확인하고 파일의 자리를 돌려준다. 서명이 틀리면 거절, 때가 지났으면 끝남이다 */
export const openDownload = async (fileId: string, query: { readonly session: string; readonly expires: string; readonly signature: string }, config: KernelConfig, now: number = Date.now()): Promise<DownloadResult> =>
{
    const expected = Buffer.from(sign(`${fileId}.${query.session}.${query.expires}.${config.tenantId}`));
    const given = Buffer.from(query.signature);

    if (expected.length !== given.length || !timingSafeEqual(expected, given))
    {
        return { ok: false, reason: "forbidden" };
    }

    if (!(Number(query.expires) > now))
    {
        return { ok: false, reason: "expired" };
    }

    const session = await loadSession(query.session, config);
    const file = session === undefined ? undefined : filesOf(query.session, session.events.map((timed) => timed.event)).find((found) => found.fileId === fileId);
    const path = session === undefined || file === undefined ? undefined : insideWorkspace(session.places.cwd, file.path);

    return path === undefined || file === undefined || !existsSync(path) ? { ok: false, reason: "missing" } : { ok: true, path, name: file.name, mediaType: file.mediaType };
};

/**
 * 도구 설명의 `openai/fileParams` 칸을 그 세션의 파일로 채운다. 파일 칸이 없으면 넣은 값 그대로다.
 *
 * ⚠ 그 세션에 없는 파일이 하나라도 있으면 `undefined` 다. 부르는 쪽은 도구를 부르지 않는다.
 */
export const resolveToolFiles = async (sessionId: string, toolMeta: unknown, args: Readonly<Record<string, unknown>>, config: KernelConfig, now: number = Date.now()): Promise<Readonly<Record<string, unknown>> | undefined> =>
{
    const params = fileParamsOf(toolMeta);

    if (params.length === 0)
    {
        return args;
    }

    const files = (await sessionFileList(sessionId, config)) ?? [];
    const resolve = (fileId: string): FileRef | undefined =>
    {
        const file = files.find((found) => found.fileId === fileId);

        return file === undefined ? undefined : { download_url: signedFileUrl(sessionId, file.fileId, config.tenantId, now), file_id: file.fileId, mime_type: file.mediaType, file_name: file.name };
    };
    const result = resolveFileParams(args, params, resolve);

    return result.ok ? result.args : undefined;
};
