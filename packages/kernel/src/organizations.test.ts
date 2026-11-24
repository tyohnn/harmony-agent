import { afterEach, describe, expect, it, vi } from "vitest";

import { emptyLedger, memoryStore, type Principal, type Store, type UpkeepStore } from "@os-playground/agents";

import { jarOf, LOCAL_SESSION_COOKIE, ORG_COOKIE, type SetCookie } from "./auth/cookies";
import { gate, prepareAuth, signIn, whoIs } from "./auth/gate";
import { signUpForInvitation } from "./auth/invite";
import { NEIGHBOR_TENANT, SEED_PASSWORD } from "./auth/seed";
import { listSessions } from "./catalog";
import { kernelEnv, kernelFor, LOCAL_TENANT, type KernelConfig, type KernelEnv } from "./config";
import { acceptInvitation, changeMember, createOrganization, invitationPreview, inviteMember, inviteTokenHash, membersPage, revokeInvitation } from "./organizations";
import { projectInLedger } from "./testing/fixtures";

/**
 * 조직 만들기 · 초대 · 구성원 제거하기와 역할(12c). 판정은 도메인의 `organization.ts` 가 하고, 여기서는 커널이 DB 와 관문을 거쳐 그 판정대로 실행되는지 잰다.
 */
const NOW = new Date("2026-11-05T09:00:00.000Z");
const LATER = new Date("2026-11-05T10:00:00.000Z");
const LOCAL = { AUTH_ADAPTER: "local", AUTH_SECRET: "organizations-test-secret-0123456789abcdef" };

const OWNER = { userId: "00000000-0000-4000-8000-0000000001a1", name: "주인", email: "owner@playground.local" };
const PEER = { userId: "00000000-0000-4000-8000-0000000001a2", name: "새 동료", email: "peer@playground.local" };
const STRANGER = { userId: "00000000-0000-4000-8000-0000000001a3", name: "남", email: "stranger@playground.local" };

const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

afterEach(() => errors.mockClear());

/** 서버가 뜰 때의 맞추기 재료(`UpkeepStore`)도 드는 메모리 DB 를 그대로 둔다 */
const fresh = (): KernelEnv & { readonly store: Store & UpkeepStore } => ({ ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) });

const as = (env: KernelEnv, tenantId: string, person: { readonly userId: string; readonly name: string }, role: "owner" | "member"): KernelConfig =>
    kernelFor(tenantId, { kind: "person", userId: person.userId, role, name: person.name } satisfies Principal, env);

/** 주인이 조직을 하나 세우고 그 조직의 설정을 돌려준다 */
const founded = async (env: KernelEnv): Promise<KernelConfig> =>
{
    const created = await createOrganization(env, OWNER, "새 조직", NOW);

    return as(env, created.kind === "created" ? created.tenant.id : "", OWNER, "owner");
};

/** 받은 쿠키로 요청의 쿠키 글을 짓는다 */
const cookieOf = (cookies: ReadonlyArray<SetCookie>): string => cookies.map((cookie) => `${cookie.name}=${encodeURIComponent(cookie.value)}`).join("; ");

describe("조직 만들기", () =>
{
    it("로그인한 사람이 조직을 만들면 그 사람이 소유자이고 기본 환경이 함께 서며, 그 사람의 소속에 그 조직이 선다", async () =>
    {
        const env = fresh();
        const created = await createOrganization(env, OWNER, "  새 조직 ", NOW);
        const tenantId = created.kind === "created" ? created.tenant.id : "";

        expect(created).toMatchObject({ kind: "created", tenant: { name: "새 조직" } });
        expect(await env.store.listMembers(tenantId)).toEqual([{ tenantId, userId: OWNER.userId, role: "owner", name: OWNER.name }]);
        expect(await env.store.defaultEnvironment(tenantId, OWNER.userId)).toBeDefined();
        expect(await env.store.listMemberships(OWNER.userId)).toEqual([{ tenantId, tenantName: "새 조직", userId: OWNER.userId, role: "owner", name: OWNER.name }]);
    });

    it("이름이 비었거나 40자를 넘으면 만들지 않고 이유를 해요체로 돌려준다", async () =>
    {
        const env = fresh();

        expect(await createOrganization(env, OWNER, "   ", NOW)).toEqual({ kind: "invalid", error: "조직 이름을 적어 주세요." });
        expect(await createOrganization(env, OWNER, "가".repeat(41), NOW)).toEqual({ kind: "invalid", error: "조직 이름은 40자까지 적을 수 있어요." });
        expect(await env.store.listTenants()).toEqual([]);
    });

    it("시드도 같은 함수로 조직을 세워, 시드의 조직마다 소유자의 기본 환경이 서 있다", async () =>
    {
        const env = fresh();

        await prepareAuth(env, env.store, LOCAL);

        const ownerOf = async (tenantId: string): Promise<string> => (await env.store.listMembers(tenantId)).find((member) => member.role === "owner")?.userId ?? "";

        expect(await env.store.defaultEnvironment(LOCAL_TENANT.id, await ownerOf(LOCAL_TENANT.id))).toBeDefined();
        expect(await env.store.defaultEnvironment(NEIGHBOR_TENANT.id, await ownerOf(NEIGHBOR_TENANT.id))).toBeDefined();
    });
});

describe("초대", () =>
{
    it("소유자가 이메일로 초대하면 토큰은 한 번만 돌려주고 DB 에는 해시만 남으며, 기다리는 초대가 구성원 화면에 선다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: "Peer@Playground.local" }, NOW);
        const token = invited.kind === "invited" ? invited.token : "";
        const [stored] = await env.store.listInvitations(owner.tenantId);

        expect(invited).toMatchObject({ kind: "invited", invitation: { email: PEER.email, role: "member", status: "pending", expiresAt: "2026-11-12T09:00:00.000Z" } });
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(stored?.tokenHash).toBe(inviteTokenHash(token));
        expect(JSON.stringify(stored)).not.toContain(token);
        expect((await membersPage(owner, NOW)).invitations.map((row) => row.email)).toEqual([PEER.email]);
    });

    it("구성원은 초대하지 못하고 기다리는 초대도 보지 못하며, 같은 이메일에 기다리는 초대가 있으면 거절한다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);

        await env.store.ensureMember(owner.tenantId, { userId: PEER.userId, role: "member", name: PEER.name });
        await inviteMember(owner, { email: STRANGER.email }, NOW);

        const peer = as(env, owner.tenantId, PEER, "member");

        expect(await inviteMember(peer, { email: "x@playground.local" }, NOW)).toMatchObject({ kind: "refused", reason: "not-owner" });
        expect(await membersPage(peer, NOW)).toMatchObject({ canManage: false, invitations: [] });
        expect(await inviteMember(owner, { email: STRANGER.email }, NOW)).toMatchObject({ kind: "refused", reason: "already-invited" });
        expect(await inviteMember(owner, { email: "이메일 아님" }, NOW)).toMatchObject({ kind: "refused", reason: "invalid-email" });
    });

    it("링크를 연 사람에게 조직 이름과 초대받은 이메일을 보이고, 틀린 토큰은 없는 것이다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: PEER.email }, NOW);

        expect(await invitationPreview(env, invited.kind === "invited" ? invited.token : "", NOW)).toEqual({ organization: "새 조직", email: PEER.email, status: "pending" });
        expect(await invitationPreview(env, "틀린-토큰", NOW)).toBeUndefined();
    });

    it("초대받은 이메일의 사람이 받으면 초대의 역할로 구성원이 되고, 같은 링크는 다시 쓰지 못한다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: PEER.email, role: "owner" }, NOW);
        const token = invited.kind === "invited" ? invited.token : "";

        expect(await acceptInvitation(env, PEER, token, LATER)).toEqual({ kind: "joined", tenantId: owner.tenantId });
        expect((await env.store.listMemberships(PEER.userId)).map((row) => [row.tenantId, row.role])).toEqual([[owner.tenantId, "owner"]]);
        expect(await acceptInvitation(env, PEER, token, LATER)).toEqual({ kind: "refused", verdict: "used" });
        expect((await membersPage(owner, LATER)).invitations).toEqual([]);
    });

    it("이미 구성원인 사람이 받으면 역할을 바꾸지 않고 그 조직으로만 옮긴다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: OWNER.email }, NOW);

        expect(await acceptInvitation(env, OWNER, invited.kind === "invited" ? invited.token : "", LATER)).toEqual({ kind: "already-member", tenantId: owner.tenantId });
        expect((await env.store.listMembers(owner.tenantId)).map((row) => row.role)).toEqual(["owner"]);
    });

    it("다른 이메일의 사람은 링크를 가져도 들어오지 못한다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: PEER.email }, NOW);

        expect(await acceptInvitation(env, STRANGER, invited.kind === "invited" ? invited.token : "", LATER)).toEqual({ kind: "refused", verdict: "wrong-email" });
        expect(await env.store.listMemberships(STRANGER.userId)).toEqual([]);
    });

    it("취소한 초대와 7일이 지난 초대로는 들어오지 못하고, 구성원 화면의 기다리는 초대에서도 빠진다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const revoked = await inviteMember(owner, { email: PEER.email }, NOW);
        const stale = await inviteMember(owner, { email: STRANGER.email }, NOW);
        const week = new Date("2026-11-12T09:00:00.000Z");

        expect(await revokeInvitation(owner, revoked.kind === "invited" ? revoked.invitation.id : "", LATER)).toBe("revoked");
        expect(await acceptInvitation(env, PEER, revoked.kind === "invited" ? revoked.token : "", LATER)).toEqual({ kind: "refused", verdict: "revoked" });
        expect(await acceptInvitation(env, STRANGER, stale.kind === "invited" ? stale.token : "", week)).toEqual({ kind: "refused", verdict: "expired" });
        expect((await membersPage(owner, week)).invitations).toEqual([]);
        expect(await revokeInvitation(as(env, owner.tenantId, PEER, "member"), stale.kind === "invited" ? stale.invitation.id : "", LATER)).toBe("not-owner");
    });
});

describe("링크에서 계정 만들기(로컬 어댑터)", () =>
{
    it("계정이 없으면 초대받은 이메일로 계정을 세우고 세션 쿠키와 조직 쿠키를 돌려주며, 그 쿠키로 관문이 그 조직에 들인다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: PEER.email }, NOW);
        const joined = await signUpForInvitation(invited.kind === "invited" ? invited.token : "", { name: "새 동료", password: "long-enough" }, env, LATER, LOCAL);
        const cookies = joined.kind === "joined" ? joined.cookies : [];

        expect(joined).toMatchObject({ kind: "joined", tenantId: owner.tenantId });
        expect(cookies.map((cookie) => cookie.name)).toEqual([LOCAL_SESSION_COOKIE, ORG_COOKIE]);
        expect(await gate(jarOf(cookieOf(cookies)), env, LATER, LOCAL)).toMatchObject({ kind: "admitted", tenantId: owner.tenantId, principal: { role: "member", name: "새 동료" } });
        expect(await whoIs(jarOf(cookieOf(cookies)), env, LATER, LOCAL)).toMatchObject({ email: PEER.email, name: "새 동료" });
        expect((await signIn(PEER.email, "long-enough", env, LATER, LOCAL)).kind).toBe("signed-in");
    });

    it("그 이메일의 계정이 이미 있으면 만들지 않고 로그인하게 하며, 짧은 비밀번호와 빈 이름은 받지 않는다", async () =>
    {
        const env = fresh();

        await prepareAuth(env, env.store, LOCAL);

        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: "colleague@playground.local" }, NOW);
        const token = invited.kind === "invited" ? invited.token : "";

        expect(await signUpForInvitation(token, { name: "가짜", password: "long-enough" }, env, LATER, LOCAL)).toEqual({ kind: "exists" });
        expect((await signIn("colleague@playground.local", SEED_PASSWORD, env, LATER, LOCAL)).kind).toBe("signed-in");
        expect(await signUpForInvitation(token, { name: "새 사람", password: "short" }, env, LATER, LOCAL)).toMatchObject({ kind: "invalid" });
        expect(await signUpForInvitation(token, { name: "  ", password: "long-enough" }, env, LATER, LOCAL)).toMatchObject({ kind: "invalid" });
    });

    it("Supabase 어댑터에서는 서버가 계정을 만들지 않는다", async () =>
    {
        const env = fresh();

        expect(await signUpForInvitation("token", { name: "새 사람", password: "long-enough" }, env, LATER, { AUTH_ADAPTER: "supabase", SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" })).toEqual({ kind: "unsupported" });
    });
});

describe("구성원 제거하기와 역할", () =>
{
    it("소유자가 구성원을 빼면 다음 요청부터 관문이 들이지 않고(다른 소속이 없으면 no-access), 초대받은 프로젝트에서도 빠지며, 그 사람의 DM 은 남되 다른 구성원은 보지 못한다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const invited = await inviteMember(owner, { email: PEER.email }, NOW);
        const joined = await signUpForInvitation(invited.kind === "invited" ? invited.token : "", { name: "새 동료", password: "long-enough" }, env, LATER, LOCAL);
        const cookies = cookieOf(joined.kind === "joined" ? joined.cookies : []);
        const admitted = await gate(jarOf(cookies), env, LATER, LOCAL);
        const peerId = admitted.kind === "admitted" && admitted.principal.kind === "person" ? admitted.principal.userId : "";
        const project = await projectInLedger("마케팅", owner, { now: LATER });

        await env.store.inviteToProject(owner.tenantId, project.id, { type: "user", userId: peerId }, LATER.toISOString());
        await env.store.ensureMember(owner.tenantId, { userId: STRANGER.userId, role: "member", name: STRANGER.name });

        const header = { kind: "header", version: 1, prompt: "내 DM", model: "m", recordedAt: LATER.toISOString(), sdkVersion: "0" } as const;
        const dm = await env.store.createSession({ id: crypto.randomUUID(), tenantId: owner.tenantId, header, createdAt: LATER.toISOString(), openedBy: peerId });

        expect(await changeMember(owner, peerId, { kind: "remove" }, LATER)).toEqual({ kind: "changed" });
        expect(await gate(jarOf(cookies), env, LATER, LOCAL)).toEqual({ kind: "no-access" });
        expect((await env.store.getProject(owner.tenantId, project.id))?.invitees.map((invitee) => (invitee.type === "user" ? invitee.userId : invitee.instanceId))).toEqual([OWNER.userId]);
        expect(await env.store.getSession(owner.tenantId, dm.id)).toBeDefined();
        expect((await listSessions(as(env, owner.tenantId, STRANGER, "member"))).map((row) => row.id)).not.toContain(dm.id);
        expect((await membersPage(owner, LATER)).members.map((row) => row.userId)).not.toContain(peerId);
    });

    it("마지막 소유자는 빼거나 내리지 못한다. 다른 사람을 소유자로 올린 뒤에는 자기를 내린다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);

        await env.store.ensureMember(owner.tenantId, { userId: PEER.userId, role: "member", name: PEER.name });

        expect(await changeMember(owner, OWNER.userId, { kind: "remove" }, LATER)).toMatchObject({ kind: "refused", reason: "last-owner" });
        expect(await changeMember(owner, OWNER.userId, { kind: "role", role: "member" }, LATER)).toMatchObject({ kind: "refused", reason: "last-owner" });
        expect(await changeMember(owner, PEER.userId, { kind: "role", role: "owner" }, LATER)).toEqual({ kind: "changed" });
        expect(await changeMember(owner, OWNER.userId, { kind: "role", role: "member" }, LATER)).toEqual({ kind: "changed" });
        expect((await env.store.listMembers(owner.tenantId)).map((row) => [row.userId, row.role])).toEqual([[OWNER.userId, "member"], [PEER.userId, "owner"]]);
    });

    it("남은 프로젝트를 만든 사람은 조직에서 빼지 못하고 스스로 나가지도 못하며, 그 이유를 사람이 읽는 글로 받는다. 역할은 바꾼다 — 빼도 그 프로젝트의 턴은 그 사람의 토큰으로 돈다(보안 리뷰 2026-11-18)", async () =>
    {
        const env = fresh();
        const owner = await founded(env);

        await env.store.ensureMember(owner.tenantId, { userId: PEER.userId, role: "owner", name: PEER.name });
        await projectInLedger("가을 캠페인", as(env, owner.tenantId, PEER, "owner"));
        await projectInLedger("봄 캠페인", owner);

        expect(await changeMember(owner, PEER.userId, { kind: "remove" }, LATER)).toEqual({ kind: "refused", reason: "project-maker", error: "만든 프로젝트가 1개 남아 있어 조직에서 뺄 수 없어요." });
        expect(await changeMember(owner, OWNER.userId, { kind: "remove" }, LATER)).toMatchObject({ kind: "refused", reason: "project-maker", error: "만든 프로젝트가 1개 남아 있어 조직을 떠날 수 없어요." });
        expect(await changeMember(owner, PEER.userId, { kind: "role", role: "member" }, LATER)).toEqual({ kind: "changed" });
        expect((await env.store.listMembers(owner.tenantId)).map((row) => row.userId)).toEqual([OWNER.userId, PEER.userId]);
    });

    it("두 조직: 다른 조직에 만든 프로젝트는 세지 않아, 이 조직에 만든 프로젝트가 없는 사람은 뺀다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const other = await createOrganization(env, PEER, "다른 조직", NOW);
        const otherId = other.kind === "created" ? other.tenant.id : "";

        await projectInLedger("다른 조직의 프로젝트", as(env, otherId, PEER, "owner"));
        await env.store.ensureMember(owner.tenantId, { userId: PEER.userId, role: "member", name: PEER.name });

        expect(await changeMember(owner, PEER.userId, { kind: "remove" }, LATER)).toEqual({ kind: "changed" });
        expect((await env.store.listProjects(otherId)).filter((project) => project.isDefault !== true).map((project) => project.createdBy)).toEqual([PEER.userId]);
    });

    it("구성원은 다른 사람을 빼거나 역할을 바꾸지 못하고, 없는 사람은 없는 것으로 답한다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);

        await env.store.ensureMember(owner.tenantId, { userId: PEER.userId, role: "member", name: PEER.name });

        expect(await changeMember(as(env, owner.tenantId, PEER, "member"), OWNER.userId, { kind: "remove" }, LATER)).toMatchObject({ kind: "refused", reason: "not-owner" });
        expect(await changeMember(owner, STRANGER.userId, { kind: "remove" }, LATER)).toMatchObject({ kind: "refused", reason: "not-member" });
    });
});
