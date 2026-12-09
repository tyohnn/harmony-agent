import { admit, switchTenant, type Admission, type Identity, type Store, type UpkeepStore } from "@os-playground/agents";

import { kernelFor, type KernelConfig, type KernelEnv } from "../config";
import { nameFromEmail, type Person } from "../organizations";
import { ORG_COOKIE, type CookieJar, type SetCookie } from "./cookies";
import { authSecret, localAuth, type LocalAuth } from "./local";
import { seedAccounts, seedLocalAuth } from "./seed";
import { supabaseAuth, type SupabaseAuth } from "./supabase";

/**
 * 인증 포트와 관문(12단계). 어댑터는 둘이고 환경 변수로 선택한다. 관문은 창의 요청마다 세션 → 조직 소속 차례로 행위자를 확정한다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `AUTH_ADAPTER` | `local` 이면 로컬 어댑터(`local.ts`), `supabase` 면 Supabase 어댑터(`supabase.ts`). 비우면 개발은 `local`, 프로덕션은 `supabase` |
 * | `VERCEL` | Vercel 이 넣는다. 있으면 로컬 어댑터를 켜지 않는다 |
 *
 * ⚠ **로컬 어댑터는 Vercel 에서 켜지지 않는다.** 시드 계정의 비밀번호가 저장소에 있기 때문이다. `next start` 로 실행되는 프로덕션 빌드(e2e)는
 *    `AUTH_ADAPTER=local` 과 `AUTH_SECRET` 을 함께 넘길 때만 켠다. 선택하지 못하면 관문이 닫히고 아무도 들이지 않는다.
 * ⚠ 조직 쿠키(`os-org`)는 선택할 뿐이다. 관문이 그 사람의 소속과 견주고, 바꾸는 창구는 구성원이 아닌 조직을 거절한다.
 * ⚠ 어댑터는 프로세스에 하나 담아 둔다(Supabase 의 JWKS 를 담아 두려고). 요청별 상태는 담지 않는다.
 */
export interface ClosedAuth
{
    readonly kind: "closed";
    readonly reason: string;
}

export type Authenticator = LocalAuth | SupabaseAuth | ClosedAuth;

const ORG_MAX_AGE_S = 365 * 24 * 60 * 60;

const secureOf = (env: NodeJS.ProcessEnv): boolean => (env.OS_PUBLIC_URL ?? "").startsWith("https://");

const choose = (kernel: KernelEnv, env: NodeJS.ProcessEnv): Authenticator =>
{
    const requested = (env.AUTH_ADAPTER ?? "") === "" ? (env.NODE_ENV === "production" ? "supabase" : "local") : env.AUTH_ADAPTER;

    if (requested === "local")
    {
        if ((env.VERCEL ?? "") !== "")
        {
            return { kind: "closed", reason: "Vercel 에서는 로컬 어댑터를 켜지 않아요. AUTH_ADAPTER=supabase 로 두세요." };
        }

        const secret = authSecret(kernel.root, env);

        return secret.ok ? localAuth(kernel.store, secret.secret, { secure: secureOf(env) }) : { kind: "closed", reason: secret.reason === "short" ? "AUTH_SECRET 이 32바이트보다 짧아요." : "프로덕션 빌드의 로컬 어댑터는 AUTH_SECRET 이 있어야 켜져요." };
    }

    if (requested === "supabase")
    {
        const url = (env.SUPABASE_URL ?? "") === "" ? (env.NEXT_PUBLIC_SUPABASE_URL ?? "") : (env.SUPABASE_URL ?? "");

        return url === "" ? { kind: "closed", reason: "SUPABASE_URL 이 없어요." } : supabaseAuth(url, { secure: secureOf(env) });
    }

    return { kind: "closed", reason: `모르는 인증 어댑터예요: ${requested ?? ""}` };
};

const holder = globalThis as typeof globalThis & { osPlaygroundAuth?: { readonly key: string; readonly store: Store; readonly auth: Authenticator } };

/**
 * 지금 쓸 인증 어댑터. 선택하는 데 쓰는 값과 DB 가 같으면 담아 둔 것을 쓴다.
 *
 * ⚠ DB 가 바뀌면(테스트가 DB 를 새로 넣으면) 새로 선택한다. 로컬 어댑터가 옛 DB 의 계정을 읽지 않게 한다.
 */
export const authenticator = (kernel: KernelEnv, env: NodeJS.ProcessEnv = process.env): Authenticator =>
{
    const key = [env.AUTH_ADAPTER, env.NODE_ENV, env.VERCEL, env.AUTH_SECRET, env.SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_URL, env.OS_PUBLIC_URL, kernel.root].join("\u0000");
    const held = holder.osPlaygroundAuth;

    if (held !== undefined && held.key === key && held.store === kernel.store)
    {
        return held.auth;
    }

    const auth = choose(kernel, env);

    if (auth.kind === "closed")
    {
        console.error(`[kernel] 인증을 닫았어요: ${auth.reason}`);
    }

    holder.osPlaygroundAuth = { key, store: kernel.store, auth };

    return auth;
};

const identify = async (auth: Authenticator, jar: CookieJar, now: Date): Promise<Identity | undefined> => (auth.kind === "closed" ? undefined : auth.identify(jar, now));

/** 관문. 세션 → 조직 소속 차례로 판정한다. 행은 커널이 그 조직으로 좁혀 읽는다 */
export const gate = async (jar: CookieJar, kernel: KernelEnv, now: Date, env: NodeJS.ProcessEnv = process.env): Promise<Admission> =>
{
    const identity = await identify(authenticator(kernel, env), jar, now);
    const memberships = identity === undefined ? [] : await kernel.store.listMemberships(identity.userId);

    return admit(identity, memberships, jar.get(ORG_COOKIE));
};

/** 관문이 들인 사람으로 호출하는 설정 */
export const kernelOf = (admitted: Extract<Admission, { kind: "admitted" }>, kernel: KernelEnv): KernelConfig => kernelFor(admitted.tenantId, admitted.principal, kernel);

export type TenantChoice =
    | { readonly kind: "switched"; readonly tenantId: string; readonly cookie: SetCookie }
    | { readonly kind: "not-member" }
    | { readonly kind: "no-session" };

/** 조직을 바꾼다. 그 사람이 구성원인 조직이면 조직 쿠키를 돌려주고, 아니면 거절한다 */
export const chooseTenant = async (jar: CookieJar, target: string, kernel: KernelEnv, now: Date, env: NodeJS.ProcessEnv = process.env): Promise<TenantChoice> =>
{
    const identity = await identify(authenticator(kernel, env), jar, now);

    if (identity === undefined)
    {
        return { kind: "no-session" };
    }

    const chosen = switchTenant(await kernel.store.listMemberships(identity.userId), identity.userId, target);

    return chosen.kind === "not-member" ? chosen : { kind: "switched", tenantId: chosen.tenantId, cookie: orgCookie(chosen.tenantId, env) };
};

/** 조직을 선택하는 쿠키. 조직을 바꾸거나 · 만들거나 · 초대를 받아 그 조직으로 옮길 때 싣는다 */
export const orgCookie = (tenantId: string, env: NodeJS.ProcessEnv = process.env): SetCookie => ({ name: ORG_COOKIE, value: tenantId, maxAge: ORG_MAX_AGE_S, httpOnly: true, secure: secureOf(env) });

/**
 * 세션 쿠키가 가리키는 사람과 그 이메일 · 이름(12c). 아직 어느 조직의 구성원도 아닐 수 있는 길(조직 만들기 · 초대 받기)이 쓴다. 세션이 없으면 `undefined` 다.
 *
 * ⚠ 로컬 어댑터의 쿠키에는 이메일이 없어서 DB 의 계정에서 읽는다. Supabase 어댑터는 접근 토큰의 `email` 이고, 이름은 그 앞부분이다.
 */
export const whoIs = async (jar: CookieJar, kernel: KernelEnv, now: Date, env: NodeJS.ProcessEnv = process.env): Promise<Person | undefined> =>
{
    const identity = await identify(authenticator(kernel, env), jar, now);

    if (identity === undefined)
    {
        return undefined;
    }

    const account = await kernel.store.findLocalAccountByUser(identity.userId);
    const email = identity.email ?? account?.email;
    const name = account?.name ?? (await kernel.store.listMemberships(identity.userId))[0]?.name ?? (email === undefined ? "사람" : nameFromEmail(email));

    return { userId: identity.userId, name, ...(email === undefined ? {} : { email }) };
};

export type SignIn = { readonly kind: "signed-in"; readonly cookies: ReadonlyArray<SetCookie> } | { readonly kind: "rejected" } | { readonly kind: "unsupported"; readonly adapter: Authenticator["kind"] };

/**
 * 이메일과 비밀번호로 들어간다. 로컬 어댑터만 받는다. Supabase 의 로그인은 브라우저의 Supabase 클라이언트가 하고 쿠키를 남긴다.
 *
 * ⚠ 들어가면 조직 쿠키를 삭제한다. 앞 사람이 선택한 조직이 남아 있어도 관문이 새 사람의 첫 소속으로 들인다.
 */
export const signIn = async (email: string, password: string, kernel: KernelEnv, now: Date, env: NodeJS.ProcessEnv = process.env): Promise<SignIn> =>
{
    const auth = authenticator(kernel, env);

    if (auth.kind !== "local")
    {
        return { kind: "unsupported", adapter: auth.kind };
    }

    const result = await auth.signIn(email, password, now);

    return result.ok ? { kind: "signed-in", cookies: [result.cookie, { name: ORG_COOKIE, value: "", maxAge: 0, httpOnly: true, secure: secureOf(env) }] } : { kind: "rejected" };
};

/** 나간다. 세션 쿠키와 조직 쿠키를 삭제한다 */
export const signOut = (jar: CookieJar, kernel: KernelEnv, env: NodeJS.ProcessEnv = process.env): ReadonlyArray<SetCookie> =>
{
    const auth = authenticator(kernel, env);
    const session = auth.kind === "local" ? auth.signOut() : auth.kind === "supabase" ? auth.signOut(jar) : [];

    return [...session, { name: ORG_COOKIE, value: "", maxAge: 0, httpOnly: true, secure: secureOf(env) }];
};

/** 서버가 뜰 때 한 번 호출한다. 로컬 어댑터면 시드의 조직 · 계정을 세우고(`LOCAL_SEED=solo` 면 김지수 하나), 맞추기 재료의 포트(`upkeep`)로 보아 이미 선 시드는 건너뛴다(`seed.ts`) */
export const prepareAuth = async (kernel: KernelEnv, upkeep: UpkeepStore, env: NodeJS.ProcessEnv = process.env): Promise<Authenticator["kind"]> =>
{
    const auth = authenticator(kernel, env);

    if (auth.kind === "local")
    {
        await seedLocalAuth(kernel, upkeep, new Date(), seedAccounts(env));
    }

    return auth.kind;
};

/** 지금 쓰는 어댑터의 종류. 로그인 화면이 시드 계정을 보일지 선택한다 */
export const authKind = (kernel: KernelEnv, env: NodeJS.ProcessEnv = process.env): Authenticator["kind"] => authenticator(kernel, env).kind;
