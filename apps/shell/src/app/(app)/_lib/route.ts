import { cookies } from "next/headers";
import type { Schema } from "effect";

import { readSent, type Sent } from "@/lib/request";

/**
 * 창구(`app/api/…/route.ts`)의 처리기를 서버 안에서 그대로 부른다. 서버 컴포넌트의 첫 읽기와 Server Action 이 이 길을 지난다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **창구를 다시 짜지 않고 그대로 부른다.** 들어온 사람의 쿠키를 요청 머리에 실어 넘기므로 관문(`asPerson`) · 몸의 검증 · 커널의 판정 ·
 *    부재(404) · 오류 문구가 브라우저에서 부를 때와 한 길이다. 액션이 커널을 바로 부르면 관문과 검증이 두 벌로 갈라진다.
 * ⚠ 주소는 처리기에 넘길 `Request` 의 주소일 뿐 밖으로 나가지 않는다. 쿼리(`?space=`)를 읽는 창구가 있어 실제 주소의 모양을 그대로 쓴다.
 */
export type RouteHandler<P> = (request: Request, context: { readonly params: Promise<P> }) => Promise<Response>;

export interface Call<P>
{
    readonly method?: string;
    readonly params: P;
    /** JSON 으로 실을 몸. 없으면 몸 없이 부른다 */
    readonly body?: unknown;
}

/**
 * 들어온 사람의 쿠키를 요청 머리 한 줄로 짓는다.
 *
 * ⚠ **`try` 밖에서 기다린다.** 정적 껍데기를 구울 때 `cookies()` 는 거절하는데, 그 거절은 React 가 「여기서부터 요청 시점」으로 받아야 한다.
 *    잡아서 실패로 바꾸면 껍데기에 「값 없음」이 구워진다.
 */
export const cookieHeader = async (): Promise<string> =>
{
    const jar = await cookies();

    return jar.getAll().map((entry) => `${entry.name}=${encodeURIComponent(entry.value)}`).join("; ");
};

/** 지은 쿠키 머리로 처리기를 부른다 */
export const invokeRoute = <P>(cookie: string, handler: RouteHandler<P>, path: string, call: Call<P>): Promise<Response> =>
{
    const headers = new Headers({ cookie });

    if (call.body !== undefined)
    {
        headers.set("content-type", "application/json");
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
 * 창구를 불러 답을 `Sent` 로 읽는다. 처리기가 던지면 서버 기록에 남기고 500 으로 돌려준다(화면은 실패 한 줄을 그린다).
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
        console.error(`[shell] 창구를 서버에서 부르다가 멈췄어요(${call.method ?? "GET"} ${path})`, error);

        return { ok: false, status: 500, error: "잠시 뒤 다시 해 주세요." };
    }
};
