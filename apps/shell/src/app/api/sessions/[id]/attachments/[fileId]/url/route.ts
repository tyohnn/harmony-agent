import { fileDownloadUrl } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";

/**
 * 세션의 파일 하나를 다운로드하는 주소(`window.openai.getFileDownloadUrl`). 서버가 서명하고 5분 뒤에 끝난다(7b).
 *
 * ⚠ 주소는 모델이 짓지 않는다. 그 세션의 파일이 아니면 404 다.
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string; fileId: string }> }, kernel): Promise<Response> =>
{
    const { id, fileId } = await params;
    const downloadUrl = await fileDownloadUrl(id, fileId, kernel);

    return downloadUrl === undefined ? Response.json({ error: "이 대화에 그 파일이 없어요." }, { status: 404 }) : Response.json({ downloadUrl });
});
