import { readSessionFile } from "@os-playground/kernel";

/** 작업 폴더의 파일 하나를 글로 읽는다. `?path=` 가 작업 폴더 밖이면 403 */
const STATUS = { outside: 403, missing: 404, binary: 415 } as const;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const path = new URL(request.url).searchParams.get("path") ?? "";
    const read = await readSessionFile((await params).id, path);

    return read.ok ? Response.json(read) : Response.json({ error: read.reason }, { status: STATUS[read.reason] });
}
