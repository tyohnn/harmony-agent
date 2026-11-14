import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 들어온 사람(콘솔). 계정 자리 · 메뉴 · 로그인 화면이 호출한다. 401 은 세션이 없는 것, 403 은 어느 조직의 구성원도 아닌 것이다.
 */
export const Me = Schema.Struct({
    user: Schema.Struct({ id: Schema.String, name: Schema.String }),
    publisher: Schema.NullOr(Schema.Struct({ id: Schema.String, displayName: Schema.String })),
    reviewer: Schema.Boolean,
});

export type Me = typeof Me.Type;

export type MeAnswer = { readonly kind: "ready"; readonly me: Me } | { readonly kind: "no-session" } | { readonly kind: "no-access" } | { readonly kind: "failed" };

export const fetchMe = async (): Promise<MeAnswer> =>
{
    const sent = await send(Me, paths.meApi());

    if (sent.ok)
    {
        return { kind: "ready", me: sent.value };
    }

    return sent.status === 401 ? { kind: "no-session" } : sent.status === 403 ? { kind: "no-access" } : { kind: "failed" };
};

const Ok = Schema.Struct({ ok: Schema.Boolean });

export const login = async (email: string, password: string): Promise<Sent<{ readonly ok: boolean }>> => send(Ok, paths.loginApi(), json("POST", { email, password }));

export const logout = async (): Promise<Sent<{ readonly ok: boolean }>> => send(Ok, paths.logoutApi(), json("POST", {}));

export const AuthInfo = Schema.Struct({
    adapter: Schema.Literals(["local", "supabase", "closed"]),
    seeds: Schema.Array(Schema.Struct({ email: Schema.String, name: Schema.String })),
    seedPassword: Schema.optionalKey(Schema.String),
});

export type AuthInfo = typeof AuthInfo.Type;

export const fetchAuthInfo = async (): Promise<AuthInfo | undefined> =>
{
    const sent = await send(AuthInfo, paths.authApi());

    return sent.ok ? sent.value : undefined;
};
