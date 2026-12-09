import { Option, Schema } from "effect";

import { saveWidgetFile } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";

/**
 * 화면이 업로드한 파일(`window.openai.uploadFile`). 바이트는 그 세션의 첨부(`.attachments/`)가 되고, 번호는 서버가 짓는다(7b).
 *
 * ⚠ 어느 앱의 화면인지는 DB 의 `app.widget` · `app.call` 이 정한다. 몸에 앱 번호를 받지 않는다.
 * ⚠ 답은 ChatGPT 의 모양(`{ fileId }`)에 이름과 종류를 더한 것이다.
 */
const Body = Schema.Struct({
    name: Schema.String,
    mimeType: Schema.String,
    data: Schema.String,
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string; toolUseId: string }> }, kernel): Promise<Response> =>
{
    const { id, toolUseId } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "업로드한 파일의 형식이 맞지 않아요." }, { status: 400 });
    }

    const saved = await saveWidgetFile(id, toolUseId, { name: body.value.name, mediaType: body.value.mimeType, data: body.value.data }, kernel);

    if (!saved.ok)
    {
        return saved.reason === "too-large"
            ? Response.json({ error: "파일이 너무 커요. 20MB까지 업로드할 수 있어요." }, { status: 413 })
            : Response.json({ error: "세션이나 화면이 없어요." }, { status: 404 });
    }

    return Response.json({ fileId: saved.file.fileId, fileName: saved.file.name, mimeType: saved.file.mediaType }, { status: 201 });
});
