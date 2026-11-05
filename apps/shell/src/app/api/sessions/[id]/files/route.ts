import { connection } from "next/server";

import { sessionFiles } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/** 작업 폴더의 파일 나무 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await sessionFiles((await params).id, kernel));
});
