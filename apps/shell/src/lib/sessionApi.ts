"use client";

import type { Answers, Decision, Mention, TurnOptions } from "@os-playground/session";

import { paths } from "@/lib/paths";

/**
 * 창이 세션 API 를 부르는 자리. 화면의 조각들은 fetch 를 직접 쓰지 않고 이 함수들을 부른다.
 *
 * ⚠ 실패는 던지지 않고 `false` 나 `undefined` 로 돌려준다. 부르는 쪽이 사람에게 보일 말을 고른다.
 */
export interface Upload
{
    readonly name: string;
    readonly mediaType: string;
    readonly data: string;
}

export interface OutgoingDraft
{
    readonly text: string;
    readonly options: TurnOptions;
    readonly uploads: ReadonlyArray<Upload>;
    readonly excerpts: ReadonlyArray<string>;
    readonly mentions?: ReadonlyArray<Mention>;
    readonly projectId?: string;
    readonly instanceId?: string;
}

const send = async (url: string, method: string, body?: unknown): Promise<Response | undefined> =>
{
    try
    {
        return await fetch(url, {
            method,
            ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
        });
    }
    catch
    {
        return undefined;
    }
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 새 세션을 연다. 세션 번호를 돌려준다 */
export const startSession = async (draft: OutgoingDraft): Promise<string | undefined> =>
{
    const response = await send(paths.sessionsApi(), "POST", draft);
    const body: unknown = response?.ok === true ? await response.json() : undefined;

    return isRecord(body) && typeof body.id === "string" ? body.id : undefined;
};

/** 이어 말한다. 도는 차례가 있으면 대기열에 선다 */
export const sendMessage = async (id: string, draft: OutgoingDraft): Promise<"sent" | "queued" | undefined> =>
{
    const response = await send(paths.messagesApi(id), "POST", draft);
    const body: unknown = response?.ok === true ? await response.json() : undefined;

    return isRecord(body) && (body.result === "sent" || body.result === "queued") ? body.result : undefined;
};

export const answerPermission = async (id: string, requestId: string, decision: Decision): Promise<boolean> =>
    (await send(paths.permissionsApi(id), "POST", { requestId, decision }))?.ok === true;

/** 객관식 물음에 답한다. `answers` 를 주지 않으면 건너뛴 것이다 */
export const answerQuestion = async (id: string, requestId: string, answers: Answers | undefined): Promise<boolean> =>
    (await send(paths.questionsApi(id), "POST", { requestId, ...(answers === undefined ? {} : { answers }) }))?.ok === true;

export const interrupt = async (id: string): Promise<boolean> => (await send(paths.interruptApi(id), "POST"))?.ok === true;

export const sendQueuedNow = async (id: string, queueId: string): Promise<boolean> => (await send(paths.queueApi(id, queueId), "POST"))?.ok === true;

/** 백그라운드 작업 하나를 멈춘다. 이미 끝났거나 모르는 작업이면 `false` 다 */
export const stopTask = async (id: string, taskId: string): Promise<boolean> => (await send(paths.taskStopApi(id, taskId), "POST"))?.ok === true;

export const removeQueued = async (id: string, queueId: string): Promise<boolean> => (await send(paths.queueApi(id, queueId), "DELETE"))?.ok === true;

export const patchSession = async (id: string, patch: { title?: string; archived?: boolean; pinned?: boolean }): Promise<boolean> =>
    (await send(paths.sessionApi(id), "PATCH", patch))?.ok === true;

export const deleteSession = async (id: string): Promise<boolean> => (await send(paths.sessionApi(id), "DELETE"))?.ok === true;

/** 파일을 base64 로 읽는다. 첨부를 JSON 에 싣는다 */
export const readUpload = async (file: File): Promise<Upload> =>
{
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";

    for (let index = 0; index < bytes.length; index += 0x8000)
    {
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }

    return { name: file.name, mediaType: file.type === "" ? "application/octet-stream" : file.type, data: btoa(binary) };
};
