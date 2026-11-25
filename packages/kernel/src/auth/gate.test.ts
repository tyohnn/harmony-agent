import { afterEach, describe, expect, it, vi } from "vitest";

import { emptyLedger, memoryStore, type Store, type UpkeepStore } from "@os-playground/agents";

import { kernelEnv, LOCAL_TENANT, LOCAL_USER, type KernelEnv } from "../config";
import { jarOf, LOCAL_SESSION_COOKIE, ORG_COOKIE } from "./cookies";
import { authenticator, chooseTenant, gate, kernelOf, prepareAuth, signIn, signOut } from "./gate";
import { COLLEAGUE_USER, NEIGHBOR_TENANT, NEIGHBOR_USER, SEED_PASSWORD } from "./seed";

const NOW = new Date("2026-11-05T09:00:00.000Z");
const LOCAL = { AUTH_ADAPTER: "local", AUTH_SECRET: "gate-test-secret-0123456789abcdefghij" };

/** 서버가 뜰 때의 맞추기 재료(`UpkeepStore`)도 드는 메모리 DB 를 그대로 둔다 */
const fresh = (): KernelEnv & { readonly store: Store & UpkeepStore } => ({ ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) });

const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

afterEach(() => errors.mockClear());

/** 시드 계정으로 들어가 받은 세션 쿠키로 요청의 쿠키를 짓는다 */
const signedIn = async (kernel: KernelEnv, email: string, org?: string): Promise<string> =>
{
    const result = await signIn(email, SEED_PASSWORD, kernel, NOW, LOCAL);
    const session = result.kind === "signed-in" ? result.cookies.find((cookie) => cookie.name === LOCAL_SESSION_COOKIE)?.value ?? "" : "";

    return [`${LOCAL_SESSION_COOKIE}=${encodeURIComponent(session)}`, ...(org === undefined ? [] : [`${ORG_COOKIE}=${org}`])].join("; ");
};

describe("어댑터 선택하기", () =>
{
    it("선택하지 않으면 개발은 로컬, 프로덕션은 Supabase 다", () =>
    {
        // ⚠ 뿌리가 `/` 라 비밀을 안 주면 `/.sessions` 에 키 파일을 만들려다 권한이 없어 떨어진다. 비밀만 주고 어댑터는 선택하지 않는다
        expect(authenticator(fresh(), { AUTH_SECRET: LOCAL.AUTH_SECRET }).kind).toBe("local");
        expect(authenticator(fresh(), { NODE_ENV: "production", SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" }).kind).toBe("supabase");
    });

    it("Vercel 에서는 로컬 어댑터를 켜지 않고 관문을 닫는다", () =>
    {
        expect(authenticator(fresh(), { ...LOCAL, VERCEL: "1" }).kind).toBe("closed");
    });

    it("프로덕션 빌드의 로컬 어댑터는 AUTH_SECRET 이 있어야 켜지고, Supabase 어댑터는 프로젝트 주소가 있어야 켜진다", () =>
    {
        expect(authenticator(fresh(), { NODE_ENV: "production", AUTH_ADAPTER: "local" }).kind).toBe("closed");
        expect(authenticator(fresh(), { NODE_ENV: "production", ...LOCAL }).kind).toBe("local");
        expect(authenticator(fresh(), { AUTH_ADAPTER: "supabase" }).kind).toBe("closed");
        expect(authenticator(fresh(), { AUTH_ADAPTER: "gotrue" }).kind).toBe("closed");
    });
});

describe("관문", () =>
{
    it("세션 쿠키가 없거나 틀리면 들이지 않는다", async () =>
    {
        const kernel = fresh();

        await prepareAuth(kernel, kernel.store, LOCAL);

        expect(await gate(jarOf(null), kernel, NOW, LOCAL)).toEqual({ kind: "no-session" });
        expect(await gate(jarOf(`${LOCAL_SESSION_COOKIE}=forged.value`), kernel, NOW, LOCAL)).toEqual({ kind: "no-session" });
    });

    it("시드 계정으로 들어가면 첫 소속(로컬 조직)에 그 조직의 역할로 서고, 조직 쿠키로 선택한 다른 소속에 선다", async () =>
    {
        const kernel = fresh();

        await prepareAuth(kernel, kernel.store, LOCAL);

        const first = await gate(jarOf(await signedIn(kernel, "me@playground.local")), kernel, NOW, LOCAL);
        const chosen = await gate(jarOf(await signedIn(kernel, "me@playground.local", NEIGHBOR_TENANT.id)), kernel, NOW, LOCAL);

        expect(first).toMatchObject({ kind: "admitted", tenantId: LOCAL_TENANT.id, principal: { kind: "person", userId: LOCAL_USER.id, role: "owner" } });
        expect(chosen).toMatchObject({ kind: "admitted", tenantId: NEIGHBOR_TENANT.id, principal: { role: "member" } });
        expect(first.kind === "admitted" ? kernelOf(first, kernel) : undefined).toMatchObject({ tenantId: LOCAL_TENANT.id, principal: { userId: LOCAL_USER.id } });
    });

    it("조직 쿠키가 구성원이 아닌 조직이면 그 조직이 아니라 첫 소속에 선다", async () =>
    {
        const kernel = fresh();

        await prepareAuth(kernel, kernel.store, LOCAL);

        expect(await gate(jarOf(await signedIn(kernel, "neighbor@playground.local", LOCAL_TENANT.id)), kernel, NOW, LOCAL)).toMatchObject({ kind: "admitted", tenantId: NEIGHBOR_TENANT.id });
    });

    it("어느 조직의 구성원도 아닌 계정은 들이지 않는다", async () =>
    {
        const kernel = fresh();

        await prepareAuth(kernel, kernel.store, LOCAL);
        await kernel.store.ensureLocalAccount({ userId: "00000000-0000-4000-8000-000000000199", email: "alone@playground.local", name: "혼자", passwordHash: (await kernel.store.findLocalAccount("me@playground.local"))?.passwordHash ?? "", createdAt: NOW.toISOString() });

        expect(await gate(jarOf(await signedIn(kernel, "alone@playground.local")), kernel, NOW, LOCAL)).toEqual({ kind: "no-access" });
    });
});

describe("조직 바꾸기와 나가기", () =>
{
    it("구성원인 조직으로 바꾸면 조직 쿠키를 주고, 구성원이 아닌 조직으로 바꾸면 거절한다. 세션이 없으면 바꾸지 못한다", async () =>
    {
        const kernel = fresh();

        await prepareAuth(kernel, kernel.store, LOCAL);

        expect(await chooseTenant(jarOf(await signedIn(kernel, "me@playground.local")), NEIGHBOR_TENANT.id, kernel, NOW, LOCAL))
            .toMatchObject({ kind: "switched", tenantId: NEIGHBOR_TENANT.id, cookie: { name: ORG_COOKIE, value: NEIGHBOR_TENANT.id, httpOnly: true } });
        expect(await chooseTenant(jarOf(await signedIn(kernel, "neighbor@playground.local")), LOCAL_TENANT.id, kernel, NOW, LOCAL)).toEqual({ kind: "not-member" });
        expect(await chooseTenant(jarOf(null), LOCAL_TENANT.id, kernel, NOW, LOCAL)).toEqual({ kind: "no-session" });
    });

    it("들어가면 앞 사람이 선택한 조직 쿠키를 삭제하고, 비밀번호가 틀리면 거절하며, 나가면 세션과 조직 쿠키를 삭제한다", async () =>
    {
        const kernel = fresh();

        await prepareAuth(kernel, kernel.store, LOCAL);

        const result = await signIn("neighbor@playground.local", SEED_PASSWORD, kernel, NOW, LOCAL);

        expect(result.kind === "signed-in" ? result.cookies.map((cookie) => [cookie.name, cookie.maxAge]) : []).toEqual([[LOCAL_SESSION_COOKIE, 604800], [ORG_COOKIE, 0]]);
        expect(await signIn("neighbor@playground.local", "wrong", kernel, NOW, LOCAL)).toEqual({ kind: "rejected" });
        expect(signOut(jarOf(null), kernel, LOCAL).map((cookie) => [cookie.name, cookie.maxAge])).toEqual([[LOCAL_SESSION_COOKIE, 0], [ORG_COOKIE, 0]]);
    });

    it("Supabase 어댑터에서는 서버가 비밀번호로 들이지 않는다", async () =>
    {
        expect(await signIn("me@playground.local", SEED_PASSWORD, fresh(), NOW, { AUTH_ADAPTER: "supabase", SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" })).toEqual({ kind: "unsupported", adapter: "supabase" });
    });
});

describe("시드", () =>
{
    it("로컬 어댑터면 조직 둘과 계정 셋을 세우고, 같은 조직에 사람이 둘이며, 다시 세워도 계정을 덮지 않는다", async () =>
    {
        const kernel = fresh();

        expect(await prepareAuth(kernel, kernel.store, LOCAL)).toBe("local");

        const before = await kernel.store.findLocalAccount("me@playground.local");

        await prepareAuth(kernel, kernel.store, LOCAL);

        expect((await kernel.store.listTenants()).map((tenant) => tenant.name)).toEqual([LOCAL_TENANT.name, NEIGHBOR_TENANT.name]);
        expect((await kernel.store.listMemberships(LOCAL_USER.id)).map((membership) => [membership.tenantId, membership.role])).toEqual([[LOCAL_TENANT.id, "owner"], [NEIGHBOR_TENANT.id, "member"]]);
        expect((await kernel.store.listMemberships(NEIGHBOR_USER.id)).map((membership) => [membership.tenantId, membership.role])).toEqual([[NEIGHBOR_TENANT.id, "owner"]]);
        expect((await kernel.store.listMemberships(COLLEAGUE_USER.id)).map((membership) => [membership.tenantId, membership.role])).toEqual([[LOCAL_TENANT.id, "member"]]);
        expect(await kernel.store.findLocalAccount("colleague@playground.local")).toMatchObject({ userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name });
        expect(await kernel.store.findLocalAccount("me@playground.local")).toEqual(before);
    });

    it("옛 이름으로 시드된 DB 는 다시 세울 때 번호가 같은 계정과 구성원의 이름만 새 이름으로 고치고, 비밀번호는 그대로 둔다", async () =>
    {
        const kernel = fresh();
        const hash = "scrypt$16384$8$1$c2FsdA$aGFzaA";

        await kernel.store.ensureTenant(LOCAL_TENANT);
        await kernel.store.ensureMember(LOCAL_TENANT.id, { userId: LOCAL_USER.id, role: "owner", name: "나" });
        await kernel.store.ensureLocalAccount({ userId: LOCAL_USER.id, email: "me@playground.local", name: "나", passwordHash: hash, createdAt: NOW.toISOString() });

        await prepareAuth(kernel, kernel.store, LOCAL);

        expect(await kernel.store.findLocalAccount("me@playground.local")).toMatchObject({ userId: LOCAL_USER.id, name: "김지수", passwordHash: hash });
        expect((await kernel.store.listMemberships(LOCAL_USER.id)).map((membership) => membership.name)).toEqual(["김지수", "김지수"]);
    });

    it("Supabase 어댑터면 시드를 세우지 않는다", async () =>
    {
        const kernel = fresh();

        expect(await prepareAuth(kernel, kernel.store, { AUTH_ADAPTER: "supabase", SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" })).toBe("supabase");
        expect(await kernel.store.listTenants()).toEqual([]);
    });
});
