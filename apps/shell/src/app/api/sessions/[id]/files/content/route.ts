import { readSessionFile } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/** 작업 폴더의 파일 하나를 텍스트로 읽는다. `?path=` 가 작업 폴더 밖이면 403 */
const STATUS = { outside: 403, missing: 404, binary: 415 } as const;

export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const path = new URL(request.url).searchParams.get("path") ?? "";
    const read = await readSessionFile((await params).id, path, kernel);

    return read.ok ? Response.json(read) : Response.json({ error: read.reason }, { status: STATUS[read.reason] });
});
