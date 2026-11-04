import { connection } from "next/server";

import { sessionFiles } from "@os-playground/kernel";

/** 작업 폴더의 파일 나무 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    await connection();

    return Response.json(sessionFiles((await params).id));
}
