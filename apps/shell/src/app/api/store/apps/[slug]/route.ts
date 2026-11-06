import { connection } from "next/server";
import { Option, Schema } from "effect";

import { installListing, storeApp } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 스토어의 앱 하나(`GET`)와 이 조직에 설치하거나 새 판으로 올리기(`POST`, 7c-4). `granted` 는 동의한 권한이다.
 */
type Params = { params: Promise<{ slug: string }> };

const Body = Schema.Struct({ granted: Schema.optionalKey(Schema.Array(Schema.String)) });

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const row = await storeApp((await params).slug, kernel);

    return row === undefined ? Response.json({ error: "스토어에서 앱을 찾지 못했어요." }, { status: 404 }) : Response.json(row);
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const installed = await installListing((await params).slug, Option.isSome(body) ? body.value.granted : undefined, kernel);

    return installed.ok ? Response.json({ appId: installed.appId }, { status: 201 }) : Response.json({ error: installed.reason }, { status: installed.status });
});
