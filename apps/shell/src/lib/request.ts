import { Option, Schema } from "effect";

/**
 * 창구를 호출하고 답을 Schema 로 읽는다. 실패하면 상태 번호와 창구가 적은 이유(`error`)를 함께 돌려준다.
 *
 * ⚠ 화면은 상태 번호로 종류를 선택한다(404 는 없는 것, 409 는 그사이 바뀐 것). 이유의 문구는 창구가 사람에게 보일 말로 적어 보낸다.
 * ⚠ 연결이 끊긴 것은 상태 번호 0 이다.
 */
export type Sent<A> = { readonly ok: true; readonly value: A } | { readonly ok: false; readonly status: number; readonly error: string };

const ErrorBody = Schema.Struct({ error: Schema.String });

export const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/**
 * 창구의 답을 `Sent` 로 읽는다. 브라우저의 `send` 와 서버의 읽기 · 액션(`(app)/_lib/route.ts`)이 함께 쓴다.
 * 성공이면 몸을 Schema 로 읽고, 실패면 몸의 `error` 를 이유로 담는다.
 */
export const readSent = async <A, I>(schema: Schema.Codec<A, I>, response: Response): Promise<Sent<A>> =>
{
    const body: unknown = await response.json().catch(() => null);

    if (!response.ok)
    {
        const reason = Schema.decodeUnknownOption(ErrorBody)(body);

        return { ok: false, status: response.status, error: Option.isSome(reason) ? reason.value.error : "다시 해 주세요." };
    }

    const decoded = Schema.decodeUnknownOption(schema)(body);

    return Option.isSome(decoded) ? { ok: true, value: decoded.value } : { ok: false, status: response.status, error: "답을 읽지 못했어요. 다시 해 주세요." };
};

export const send = async <A, I>(schema: Schema.Codec<A, I>, url: string, init?: RequestInit): Promise<Sent<A>> =>
{
    try
    {
        return await readSent(schema, await fetch(url, init));
    }
    catch
    {
        return { ok: false, status: 0, error: "연결이 끊겼어요. 잠시 뒤 다시 해 주세요." };
    }
};

/** 읽기만 하는 함수. 실패하면 `undefined` 다 */
export const read = async <A, I>(schema: Schema.Codec<A, I>, url: string): Promise<A | undefined> =>
{
    const sent = await send(schema, url);

    return sent.ok ? sent.value : undefined;
};
