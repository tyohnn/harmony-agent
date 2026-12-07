import { Option, Schema } from "effect";

import { SKILL_FILE_COUNT_LIMIT, SKILL_FOLDER_LIMIT } from "@os-playground/agents";

import type { SkillUpload } from "@os-playground/kernel";

/**
 * 스킬의 버전으로 업로드한 것을 읽는다(2026-11-07). JSON `{ content }` 는 `SKILL.md` 글 하나이고, `multipart/form-data` 는 폴더다.
 * 만들기는 스킬이 들 조직 앱(`appId`)을 함께 받는다. 비우면 스킬 이름으로 조직 앱을 새로 세운다(2026-11-16).
 *
 * ⚠ 폴더는 `path` 와 `file` 을 같은 차례로 거듭 싣는다. 경로를 파일 이름에 싣지 않는 이유는 브라우저와 서버가 파일 이름의 `/` 를 떼어 낼 수 있어서다.
 * ⚠ 경로가 서는지(폴더 밖 · 중복 · 크기)는 도메인(`skillFolderIssue`)이 잰다. 여기서는 모양만 읽는다.
 * ⚠ 본문을 읽기 전에 `Content-Length` 로 크기를, 파일을 읽기 전에 수를 잰다. 넘치는 본문을 다 버퍼에 올리지 않는다.
 */
/** 폴더 한도에 더해 multipart 의 머리가 차지할 몫 */
const ENVELOPE = 256 * 1024;

const Json = Schema.Struct({ name: Schema.optionalKey(Schema.String), appId: Schema.optionalKey(Schema.String), content: Schema.String });

export type ReadUpload =
    | { readonly ok: true; readonly name: string | undefined; readonly appId?: string | undefined; readonly upload: SkillUpload }
    | { readonly ok: false; readonly error: string; readonly status?: 413 };

const multipart = async (request: Request): Promise<ReadUpload> =>
{
    const length = Number(request.headers.get("content-length") ?? Number.NaN);

    if (!Number.isFinite(length) || length > SKILL_FOLDER_LIMIT + ENVELOPE)
    {
        return { ok: false, error: `스킬 폴더는 모두 합쳐 ${Math.floor(SKILL_FOLDER_LIMIT / 1024 / 1024)}MB까지 업로드할 수 있어요.`, status: 413 };
    }

    const form = await request.formData().catch(() => undefined);

    if (form === undefined)
    {
        return { ok: false, error: "업로드한 폴더를 읽지 못했어요. 다시 업로드해 주세요." };
    }

    const paths = form.getAll("path");
    const files = form.getAll("file");

    if (paths.length === 0 || paths.length !== files.length)
    {
        return { ok: false, error: "폴더의 파일과 경로가 맞지 않아요. 다시 업로드해 주세요." };
    }

    if (paths.length > SKILL_FILE_COUNT_LIMIT)
    {
        return { ok: false, error: `스킬 하나에는 파일을 ${SKILL_FILE_COUNT_LIMIT}개까지 넣을 수 있어요.` };
    }

    const upload = await Promise.all(paths.map(async (path, index) =>
    {
        const file = files[index];

        return typeof path === "string" && file instanceof File ? { path, bytes: new Uint8Array(await file.arrayBuffer()) } : undefined;
    }));
    const name = form.get("name");
    const appId = form.get("appId");

    return upload.every((each) => each !== undefined)
        ? { ok: true, name: typeof name === "string" ? name : undefined, appId: typeof appId === "string" && appId !== "" ? appId : undefined, upload: upload.flatMap((each) => (each === undefined ? [] : [each])) }
        : { ok: false, error: "폴더의 파일과 경로가 맞지 않아요. 다시 업로드해 주세요." };
};

export const readUpload = async (request: Request, missing: string): Promise<ReadUpload> =>
{
    if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data"))
    {
        return multipart(request);
    }

    const body = Schema.decodeUnknownOption(Json)(await request.json().catch(() => null));

    return Option.isNone(body) ? { ok: false, error: missing } : { ok: true, name: body.value.name, appId: body.value.appId, upload: body.value.content };
};
