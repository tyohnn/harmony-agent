import { gate, jarOf, kernelEnv, kernelOf, serializeCookie, whoIs, type KernelConfig, type KernelEnv, type Person, type SetCookie } from "@os-playground/kernel";

/**
 * 셸의 창구가 커널을 호출할 설정을 세운다. 사람이 호출하는 창구는 `asPerson` 으로 감싸고, 커널의 연산마다 받은 설정(`kernel`)을 그대로 넘긴다.
 *
 * ⚠ **설정은 요청마다 경계에서 만들어 인자로 넘긴다.** 모듈 스코프나 커널의 기본값에 조직을 두지 않는다. 넘기지 않으면 타입 검사가 막는다.
 * ⚠ **관문은 세션 → 조직 소속 차례다**(커널의 `gate`). 세션이 없으면 401, 어느 조직의 구성원도 아니면 403 이고, 몸에 `reason` 을 담아
 *    화면이 `/login` · `/welcome` 으로 보낸다. 행은 커널이 그 조직으로 좁혀 읽어 볼 수 없는 행은 404 다(부재).
 * ⚠ 사람의 쿠키 없이 들어오는 창구(웹훅 · 앱 이벤트 · 앱의 키 · 다운로드 · CIMD · 시계)는 이 함수로 감싸지 않는다. 그 경로는 DB 의 줄이나
 *    서명한 키가 조직을 정한다.
 */
export type PersonHandler<C> = (request: Request, context: C, kernel: KernelConfig) => Promise<Response>;

export const NO_SESSION = { error: "로그인해 주세요.", reason: "no-session" } as const;

export const NO_ACCESS = { error: "속한 조직이 없어요.", reason: "no-access" } as const;

export const asPerson = <C>(handler: PersonHandler<C>) => async (request: Request, context: C): Promise<Response> =>
{
    const env = kernelEnv();
    const admitted = await gate(jarOf(request.headers.get("cookie")), env, new Date());

    switch (admitted.kind)
    {
        case "no-session":
            return Response.json(NO_SESSION, { status: 401 });
        case "no-access":
            return Response.json(NO_ACCESS, { status: 403 });
        case "admitted":
            return handler(request, context, kernelOf(admitted, env));
    }
};

export type SignedInHandler<C> = (request: Request, context: C, signedIn: { readonly env: KernelEnv; readonly person: Person }) => Promise<Response>;

/**
 * 세션만 보는 창구(12c). 아직 어느 조직의 구성원도 아닐 수 있는 길(조직 만들기 · 초대 받기)이 쓴다. 세션이 없으면 401 이다.
 *
 * ⚠ 조직을 읽거나 쓰는 창구에는 쓰지 않는다. 그 창구는 `asPerson` 이 소속까지 판정한다.
 */
export const asSignedIn = <C>(handler: SignedInHandler<C>) => async (request: Request, context: C): Promise<Response> =>
{
    const env = kernelEnv();
    const person = await whoIs(jarOf(request.headers.get("cookie")), env, new Date());

    return person === undefined ? Response.json(NO_SESSION, { status: 401 }) : handler(request, context, { env, person });
};

/** 쿠키를 담은 JSON 답. `Set-Cookie` 는 쿠키마다 한 줄이다 */
export const withCookies = (body: unknown, cookies: ReadonlyArray<SetCookie>, status = 200): Response =>
{
    const headers = new Headers({ "content-type": "application/json" });

    for (const cookie of cookies)
    {
        headers.append("set-cookie", serializeCookie(cookie));
    }

    return new Response(JSON.stringify(body), { status, headers });
};
