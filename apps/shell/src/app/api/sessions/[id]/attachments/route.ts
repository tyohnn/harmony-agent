import { connection } from "next/server";

import { sessionFileList } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 세션의 파일. 사람이 말에 붙인 파일과 화면이 업로드한 파일이 한 목록에 선다. 화면의 `selectFiles` 가 이 목록에서 선택한다(7b).
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const files = await sessionFileList((await params).id, kernel);

    return files === undefined
        ? Response.json({ error: "세션이 없어요." }, { status: 404 })
        : Response.json({ files: files.map((file) => ({ fileId: file.fileId, fileName: file.name, mimeType: file.mediaType, size: file.size, path: file.path, source: file.source })) });
});
