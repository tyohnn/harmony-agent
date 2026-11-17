import { connection } from "next/server";
import { Option, Schema } from "effect";

import { ORG_HOLDER, personHolder } from "@os-playground/apps";
import { appConnection, disconnectApp, getApp, sessionConnection, startAppConnect, type ConnectFailure, type KernelConfig } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 앱의 OAuth 연결(7b-2). 연결 상태 읽기 · 연결하기(사람의 브라우저가 갈 인가 주소를 돌려준다) · 연결 끊기.
 *
 * ⚠ 답에는 토큰도 봉인한 문자열도 담지 않는다. 상태 · 다시 연결해야 하는 이유 · 받은 범위 · 끝나는 때뿐이다.
 * ⚠ 연결하기의 `returnTo` 는 이 셸 안의 경로만 받는다. 커널이 다른 값을 `/apps` 로 바꾼다(열린 넘겨주기를 막는다).
 * ⚠ **연결은 주인(`holder`) 하나의 줄이다.** `me` 는 호출한 사람의 줄(앱 › 내 연결), `org` 는 조직 공개 줄(설치한 앱의 카드), `team:<번호>` ·
 *    `project:<번호>` 는 비공개 채널의 줄이다. 비우면 조직 공개 줄이다. 누가 어느 줄을 맺고 끊는지는 커널이 판정한다(403).
 * ⚠ `GET ?session=<세션>` 은 대화 안의 앱 화면이 보일 연결이다. 그 세션의 턴이 실제로 담는 연결의 상태와 맺는 위치(`manageAt`)를 준다.
 *    볼 수 없는 세션이면 404 다.
 */
type Params = { params: Promise<{ id: string }> };

const missing = (): Response => Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 });

const MISSING_INFO = "앱의 로그인 정보를 찾지 못해 연결하지 못했어요. 앱을 만든 곳에 알려 주세요.";
const UNSAFE = "앱의 로그인이 안전하지 않아 연결을 멈췄어요. 앱을 만든 곳에 알려 주세요.";

const REASON: Readonly<Record<ConnectFailure, string>> = {
    "missing-app": "설치한 앱이 아니에요.",
    forbidden: "이 연결은 맺을 수 없어요.",
    vault: "연결 정보를 저장할 수 없어요. 관리자에게 알려 주세요.",
    unprotected: "이 앱은 연결하지 않아도 써요.",
    unreachable: "앱에 연결할 수 없어요. 잠시 뒤 다시 해 주세요.",
    "no-resource-metadata": MISSING_INFO,
    "resource-mismatch": MISSING_INFO,
    "no-authorization-server": MISSING_INFO,
    "no-metadata": MISSING_INFO,
    invalid: MISSING_INFO,
    "issuer-mismatch": UNSAFE,
    "no-pkce": UNSAFE,
    insecure: UNSAFE,
    "no-registration": "이 앱은 미리 받은 번호로만 연결해요. 앱을 만든 곳에서 받은 번호를 매니페스트에 넣어 주세요.",
    registration: "앱이 OS Playground의 연결을 받지 않았어요. 앱을 만든 곳에 알려 주세요.",
};

const STATUS: Readonly<Partial<Record<ConnectFailure, number>>> = { "missing-app": 404, forbidden: 403, vault: 503, unprotected: 409, unreachable: 502 };

const Body = Schema.Struct({ returnTo: Schema.optionalKey(Schema.String), holder: Schema.optionalKey(Schema.String) });

/** 주는 주인을 DB 의 키로. `me` 는 호출한 사람의 줄이고, 비우면 조직 공개 줄이다 */
const holderOf = (given: string | null | undefined, kernel: KernelConfig): string =>
{
    if (given === "me")
    {
        return kernel.principal.kind === "person" ? personHolder(kernel.principal.userId) : "";
    }

    return given === null || given === undefined || given === "" ? ORG_HOLDER : given;
};

export const GET = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const app = await getApp((await params).id, kernel);
    const query = new URL(request.url).searchParams;
    const session = query.get("session");

    if (app === undefined)
    {
        return missing();
    }

    if (session !== null)
    {
        const seen = await sessionConnection(app, session, kernel);

        return seen === undefined ? Response.json({ error: "세션을 찾을 수 없어요." }, { status: 404 }) : Response.json(seen);
    }

    return Response.json(await appConnection(app, holderOf(query.get("holder"), kernel), kernel));
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const given = Option.isSome(body) ? body.value : {};
    const started = await startAppConnect(id, { holder: holderOf(given.holder, kernel), ...(given.returnTo === undefined ? {} : { returnTo: given.returnTo }) }, kernel);

    return started.ok
        ? Response.json({ authorizationUrl: started.authorizationUrl })
        : Response.json({ error: REASON[started.reason] }, { status: STATUS[started.reason] ?? 502 });
});

export const DELETE = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;

    if ((await getApp(id, kernel)) === undefined)
    {
        return missing();
    }

    const result = await disconnectApp(id, holderOf(new URL(request.url).searchParams.get("holder"), kernel), kernel);

    return result === "forbidden" ? Response.json({ error: REASON.forbidden }, { status: 403 }) : new Response(null, { status: 204 });
});
