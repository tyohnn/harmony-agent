"use client";

import type { Answers, Decision, Mention, TurnOptions } from "@os-playground/session";

import { paths } from "@/lib/paths";

/**
 * 첨부가 담긴 말의 모양과 브라우저가 창구를 바로 호출하는 경로.
 *
 * ⚠ **세션의 바꾸기는 Server Action 이다**(`(app)/_lib/sessionActions.ts`, 2026-11-12). 이 파일에 남은 `startSession` · `sendMessage` 는 첨부가 있는 말의 길뿐이다.
 *    첨부는 base64 로 JSON 몸에 담기고 파일 하나가 20MB(`MAX_UPLOAD_BYTES`)까지라 액션의 몸 한도(1MB)와 Vercel 의 4.5MB 를 넘는다.
 *    ⚠ 큰 몸 예외 — 서명한 업로드 주소로 옮길 몫. 어느 경로로 보낼지는 `components/session/sendDraft.ts` 가 선택한다.
 * ⚠ 실패는 던지지 않고 `undefined` 로 돌려준다. 호출하는 쪽이 사람에게 보일 말을 선택한다.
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

/** 첨부가 있는 첫 메시지로 새 세션을 연다. 세션 번호를 돌려준다 */
export const startSession = async (draft: OutgoingDraft): Promise<string | undefined> =>
{
    const response = await send(paths.sessionsApi(), "POST", draft);
    const body: unknown = response?.ok === true ? await response.json() : undefined;

    return isRecord(body) && typeof body.id === "string" ? body.id : undefined;
};

/** 첨부가 있는 말로 이어 말한다. 실행되는 턴이 있으면 대기열에 선다 */
export const sendMessage = async (id: string, draft: OutgoingDraft): Promise<"sent" | "queued" | undefined> =>
{
    const response = await send(paths.messagesApi(id), "POST", draft);
    const body: unknown = response?.ok === true ? await response.json() : undefined;

    return isRecord(body) && (body.result === "sent" || body.result === "queued") ? body.result : undefined;
};

/** 파일을 base64 로 읽는다. 첨부를 JSON 에 담는다 */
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
