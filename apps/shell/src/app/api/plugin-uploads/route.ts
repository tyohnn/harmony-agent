import { uploadPlugin, ZIP_LIMIT } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 플러그인 업로드(zip, 2026-11-18). 「추가 ▾」의 「플러그인 업로드」가 부른다. 본문은 `multipart/form-data` 이고 `file`(ZIP 하나)과 `granted`(켠 권한, 거듭 싣는다)다.
 *
 * ⚠ `granted` 칸이 하나도 없으면 추가하지 않고 무엇이 들었는지(`preview`)만 돌려준다. 동의 화면을 거친 두 번째 부름이 추가한다. 아무 권한도 켜지 않았으면
 *    빈 글 하나(`granted=""`)를 싣는다.
 * ⚠ 본문을 읽기 전에 `Content-Length` 로 크기를 잰다(ZIP 은 5MB 까지).
 */
const ENVELOPE = 64 * 1024;

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const length = Number(request.headers.get("content-length") ?? Number.NaN);

    if (!Number.isFinite(length) || length > ZIP_LIMIT + ENVELOPE)
    {
        return Response.json({ error: "ZIP이 너무 커요. 5MB 이하로 업로드해 주세요." }, { status: 413 });
    }

    const form = await request.formData().catch(() => undefined);
    const file = form?.get("file");

    if (form === undefined || !(file instanceof File))
    {
        return Response.json({ error: "올릴 ZIP 파일을 선택해 주세요." }, { status: 400 });
    }

    const granted = form.getAll("granted").flatMap((value) => (typeof value === "string" && value !== "" ? [value] : []));
    const asked = form.has("granted");
    const uploaded = await uploadPlugin(new Uint8Array(await file.arrayBuffer()), asked ? granted : undefined, kernel);

    if (!uploaded.ok)
    {
        return Response.json({ error: [uploaded.reason, ...(uploaded.issues ?? [])].join(" "), ...(uploaded.issues === undefined ? {} : { issues: uploaded.issues }) }, { status: uploaded.status });
    }

    return Response.json({ preview: uploaded.preview, installed: uploaded.installed }, { status: uploaded.installed ? 201 : 200 });
});
