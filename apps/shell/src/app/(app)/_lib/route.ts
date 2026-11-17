import { cookies, headers as requestHeaders } from "next/headers";
import type { Schema } from "effect";

import { readSent, type Sent } from "@/lib/request";

/**
 * 창구(`app/api/…/route.ts`)의 처리기를 서버 안에서 그대로 호출한다. 서버 컴포넌트의 첫 읽기와 Server Action 이 이 경로를 지난다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **창구를 다시 짜지 않고 그대로 호출한다.** 들어온 사람의 쿠키를 요청 헤더에 담아 넘기므로 관문(`asPerson`) · 몸의 검증 · 커널의 판정 ·
 *    부재(404) · 오류 문구가 브라우저에서 호출할 때와 같은 경로다. 액션이 커널을 바로 호출하면 관문과 검증이 두 곳으로 갈라진다.
 * ⚠ 주소는 처리기에 넘길 `Request` 의 주소일 뿐 밖으로 나가지 않는다. 쿼리(`?space=`)를 읽는 창구가 있어 실제 주소의 모양을 그대로 쓴다.
 * ⚠ 샌드박스 프록시 주소에 서명해 넣는 부모를 창구가 `Referer` 의 출처로 정한다(`pageOrigin`). 그 주소를 담는 창구(공유한 화면)를 호출하는 읽기는 사람이 연 창의 출처를
 *    `Call.origin` 으로 넘긴다(`requestOrigin`). 넘기지 않으면 부모가 가짜 주소(`shell.internal`)로 서명되어 화면이 서지 못한다.
 */
export type RouteHandler<P> = (request: Request, context: { readonly params: Promise<P> }) => Promise<Response>;

export interface Call<P>
{
    readonly method?: string;
    readonly params: P;
    /** JSON 으로 보낼 몸. 없으면 몸 없이 호출한다 */
    readonly body?: unknown;
    /** 사람이 연 창의 출처. 있으면 `Referer` 로 넣는다 */
    readonly origin?: string;
}

/**
 * 들어온 사람의 쿠키를 요청 헤더 한 줄로 짓는다.
 *
 * ⚠ **`try` 밖에서 기다린다.** 정적 껍데기를 구울 때 `cookies()` 는 거절하는데, 그 거절은 React 가 「여기서부터 요청 시점」으로 받아야 한다.
 *    잡아서 실패로 바꾸면 껍데기에 「값 없음」이 구워진다.
 */
export const cookieHeader = async (): Promise<string> =>
{
    const jar = await cookies();

    return jar.getAll().map((entry) => `${entry.name}=${encodeURIComponent(entry.value)}`).join("; ");
};

/**
 * 사람이 이 창을 연 출처(`https://창의-주소`). 프록시 뒤에서는 전달한 호스트와 프로토콜을 먼저 쓴다. 알 수 없으면 `undefined` 다.
 *
 * ⚠ **요청한 사람이 바꿀 수 있는 값이다.** 헤더를 비교하지 않으므로 그 사람 자신에게만 돌아가는 응답(샌드박스 프록시 주소의 부모 서명)에만
 *    쓴다. 캐시하는 응답 · 메일과 알림의 링크 · 리다이렉트 대상에는 쓰지 않는다. 원래 창구가 브라우저의 `Referer` 를 믿던 것과 같은 수준이다.
 *
 * ⚠ `try` 밖에서 기다린다(`cookieHeader` 와 같은 이유).
 */
export const requestOrigin = async (): Promise<string | undefined> =>
{
    const list = await requestHeaders();
    const host = list.get("x-forwarded-host") ?? list.get("host");

    if (host === null)
    {
        return undefined;
    }

    return `${list.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? "http"}://${host}`;
};

/** 지은 쿠키 헤더로 처리기를 호출한다 */
export const invokeRoute = <P>(cookie: string, handler: RouteHandler<P>, path: string, call: Call<P>): Promise<Response> =>
{
    const headers = new Headers({ cookie });

    if (call.body !== undefined)
    {
        headers.set("content-type", "application/json");
    }

    if (call.origin !== undefined)
    {
        headers.set("referer", `${call.origin}/`);
    }

    const request = new Request(new URL(path, "http://shell.internal"), {
        method: call.method ?? "GET",
        headers,
        ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
    });

    return handler(request, { params: Promise.resolve(call.params) });
};

export const callRoute = async <P>(handler: RouteHandler<P>, path: string, call: Call<P>): Promise<Response> => invokeRoute(await cookieHeader(), handler, path, call);

/**
 * 창구를 호출해 답을 `Sent` 로 읽는다. 처리기가 던지면 서버 기록에 남기고 500 으로 돌려준다(화면은 실패 한 줄을 그린다).
 */
export const readRoute = async <A, I, P>(schema: Schema.Codec<A, I>, handler: RouteHandler<P>, path: string, call: Call<P>): Promise<Sent<A>> =>
{
    const cookie = await cookieHeader();

    try
    {
        return await readSent(schema, await invokeRoute(cookie, handler, path, call));
    }
    catch (error)
    {
        console.error(`[shell] 창구를 서버에서 호출하다가 멈췄어요(${call.method ?? "GET"} ${path})`, error);

        return { ok: false, status: 500, error: "잠시 뒤 다시 해 주세요." };
    }
};
