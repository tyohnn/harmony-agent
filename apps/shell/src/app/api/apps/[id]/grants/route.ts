import { connection } from "next/server";
import { Option, Schema } from "effect";

import { appConsent, setAppGrant } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 설치한 앱의 동의(9단계). `GET` 은 동의 화면의 줄(청한 권한마다 이름 · 설명 · 켜져 있는지)과 지금 가진 권한, `PUT { permissions }` 은
 * 켠 권한으로 동의를 고친다.
 *
 * ⚠ 거둔 권한은 이미 나간 열쇠로 부른 다음 요청부터 막힌다. 열쇠에 권한을 싣지 않고 부를 때마다 동의를 읽기 때문이다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ permissions: Schema.Array(Schema.String) });

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const consent = await appConsent((await params).id, kernel);

    return consent === undefined ? Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 }) : Response.json(consent);
});

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "켠 권한을 목록으로 보내 주세요." }, { status: 400 });
    }

    const grant = await setAppGrant((await params).id, body.value.permissions, kernel);

    return grant === undefined ? Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 }) : Response.json(grant);
});
