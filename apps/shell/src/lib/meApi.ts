import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 들어온 사람과 조직(12단계). 셸의 조직 고르기와 계정 메뉴, 로그인 화면이 부른다.
 *
 * ⚠ 401 은 세션이 없는 것, 403 은 어느 조직의 구성원도 아닌 것이다. 셸은 앞의 것이면 로그인으로, 뒤의 것이면 온보딩(`/welcome`)으로 보낸다.
 */
const Organization = Schema.Struct({ id: Schema.String, name: Schema.String, role: Schema.Literals(["owner", "member"]) });

export const Me = Schema.Struct({
    user: Schema.Struct({ id: Schema.String, name: Schema.String }),
    current: Organization,
    organizations: Schema.Array(Organization),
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

export const switchOrg = async (tenantId: string): Promise<Sent<{ readonly id: string }>> => send(Schema.Struct({ id: Schema.String }), paths.meOrgApi(), json("PUT", { tenantId }));

/**
 * 다른 조직으로 옮겨 그 조직의 처음 화면을 새로 연다. 화면의 상태(대화 · 목록)가 앞 조직의 것으로 남지 않게 문서를 통째로 다시 읽는다.
 * 쿠키를 바꾸지 못하면 `false` 이고 그 자리에 머문다. 조직 고르기(`OrgMenu`)가 쓴다.
 */
export const moveToOrg = async (tenantId: string): Promise<boolean> =>
{
    const sent = await switchOrg(tenantId);

    if (sent.ok)
    {
        window.location.assign(paths.home());
    }

    return sent.ok;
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

/** 조직 이름의 첫 글자. 조직 이름 앞의 네모와 조직 고르기의 칸에 선다 */
export const initialOf = (name: string): string => Array.from(name.trim())[0] ?? "·";

