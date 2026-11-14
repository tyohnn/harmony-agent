import { createHmac } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { memoryStore, type Principal } from "@os-playground/agents";

import { type KernelConfig } from "./config";
import { completeGithubInstall, forgetGithubTokens, githubApp, githubInstallUrl, githubStatus, listInstalledRepositories, removeGithubInstall } from "./github-app";
import { githubWebhook } from "./github-webhook";
import { fakeGithub, type FakeRepository } from "./testing/fake-github";
import { tempRoot } from "./testing/root";

/**
 * 조직의 깃허브 앱(2026-11-08). 조직이 설치한 깃허브 앱이 닿는 저장소에서만 환경의 저장소를 선택하고, 설치를 붙이는 콜백은 남의 설치를 붙이지 못한다.
 * 깃허브는 가짜(`testing/fake-github.ts`)다.
 */
const temp = tempRoot("kernel-github-");
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const OWNER = "00000000-0000-4000-8000-000000000101";
const PEER = "00000000-0000-4000-8000-000000000102";
const store = memoryStore();
const as = (tenantId: string, principal: Principal): KernelConfig => ({ ...temp.config, store, tenantId, principal });
const owner = (tenantId: string = A): KernelConfig => as(tenantId, { kind: "person", userId: OWNER, role: "owner", name: "주인" });
const member = (tenantId: string = A): KernelConfig => as(tenantId, { kind: "person", userId: PEER, role: "member", name: "구성원" });

const repo = (name: string, patch: Partial<FakeRepository> = {}): FakeRepository =>
    ({ owner: "pax-humana", name, defaultBranch: "main", branches: { main: "a".repeat(40) }, files: { "README.md": `# ${name}\n` }, ...patch });

afterAll(() => temp.cleanup());

beforeEach(async () =>
{
    forgetGithubTokens();
    await store.clearGithubInstallation(A);
    await store.clearGithubInstallation(B);
});

/** 설치 화면을 거쳐 돌아온 콜백의 `state` */
const stateOf = (config: KernelConfig, fake: ReturnType<typeof fakeGithub>, now?: Date): string =>
{
    const started = githubInstallUrl(config, fake.github, now);

    if (started.kind !== "redirect")
    {
        throw new Error("설치 주소를 받지 못했다");
    }

    return new URL(started.url).searchParams.get("state") ?? "";
};

describe("깃허브 앱의 켜짐", () =>
{
    it("운영 변수가 없으면 깃허브 앱은 꺼져 있다", async () =>
    {
        expect(githubApp({})).toEqual({ kind: "off" });
        expect(githubApp({ KERNEL_GITHUB_APP_ID: "1", KERNEL_GITHUB_APP_PRIVATE_KEY: "k", KERNEL_GITHUB_APP_SLUG: "s", KERNEL_GITHUB_APP_CLIENT_ID: "c" })).toEqual({ kind: "off" });

        const on = githubApp({
            KERNEL_GITHUB_APP_ID: "1", KERNEL_GITHUB_APP_PRIVATE_KEY: "-----BEGIN-----\\nabc\\n-----END-----", KERNEL_GITHUB_APP_SLUG: "s",
            KERNEL_GITHUB_APP_CLIENT_ID: "c", KERNEL_GITHUB_APP_CLIENT_SECRET: "cs", KERNEL_GITHUB_APP_WEBHOOK_SECRET: "w",
        });

        expect(on.kind === "on" ? [on.app.privateKey, on.app.api, on.app.web] : []).toEqual(["-----BEGIN-----\nabc\n-----END-----", "https://api.github.com", "https://github.com"]);
        expect(await listInstalledRepositories(owner(), { kind: "off" })).toEqual({ kind: "off" });
        expect(githubInstallUrl(owner(), { kind: "off" })).toEqual({ kind: "off" });
    });
});

describe("설치를 붙이는 콜백", () =>
{
    it("설치 콜백은 state 의 조직에만 설치를 붙이고 깃허브에 되물어 확인한다", async () =>
    {
        const fake = fakeGithub();

        fake.installations.set(7001, { account: "pax-humana", type: "Organization", repositories: [repo("web")] });
        fake.people.set("code-owner", [7001]);

        const started = githubInstallUrl(owner(), fake.github, fake.deps.now());

        expect(started.kind === "redirect" ? started.url : "").toMatch(/^https:\/\/github\.test\/apps\/os-playground-test\/installations\/new\?state=/);

        const installed = await completeGithubInstall({ installationId: "7001", code: "code-owner", state: stateOf(owner(), fake, fake.deps.now()) }, owner(), fake.github, fake.deps);

        expect(installed).toEqual({ kind: "installed", installation: { tenantId: A, installationId: 7001, account: "pax-humana", accountType: "Organization", installedBy: OWNER, installedAt: "2026-11-08T10:00:00.000Z" } });
        expect(fake.calls.some((call) => call.url === "https://api.github.test/user/installations?per_page=100&page=1" && call.headers.authorization === "Bearer ghu_code-owner")).toBe(true);
        expect(await store.getGithubInstallation(B)).toBeUndefined();
    });

    it("설치한 사람이 그 설치에 닿지 않으면 붙이지 않는다(남의 설치 번호를 주소에 넣은 경우)", async () =>
    {
        const fake = fakeGithub();

        fake.installations.set(7002, { account: "someone-else", type: "Organization", repositories: [repo("secret")] });
        fake.people.set("code-mine", []);

        expect(await completeGithubInstall({ installationId: "7002", code: "code-mine", state: stateOf(owner(), fake, fake.deps.now()) }, owner(), fake.github, fake.deps)).toEqual({ kind: "not_yours" });
        expect(await completeGithubInstall({ installationId: "7002", code: null, state: stateOf(owner(), fake, fake.deps.now()) }, owner(), fake.github, fake.deps)).toEqual({ kind: "not_yours" });
        expect(await store.getGithubInstallation(A)).toBeUndefined();
    });

    it("설치에 닿기만 하고 그 깃허브 계정을 관리하지 못하는 사람은 붙이지 않는다(저장소 하나만 읽는 구성원)", async () =>
    {
        const fake = fakeGithub();

        fake.installations.set(7006, { account: "other-org", type: "Organization", repositories: [repo("secret")] });
        fake.installations.set(7007, { account: "someone", type: "User", repositories: [repo("diary")] });
        fake.people.set("code-reader", [7006, 7007]);
        fake.readers.add("code-reader");

        expect(await completeGithubInstall({ installationId: "7006", code: "code-reader", state: stateOf(owner(), fake, fake.deps.now()) }, owner(), fake.github, fake.deps)).toEqual({ kind: "not_yours" });
        expect(await completeGithubInstall({ installationId: "7007", code: "code-reader", state: stateOf(owner(), fake, fake.deps.now()) }, owner(), fake.github, fake.deps)).toEqual({ kind: "not_yours" });
        expect(await store.getGithubInstallation(A)).toBeUndefined();

        fake.readers.delete("code-reader");

        expect(await completeGithubInstall({ installationId: "7007", code: "code-reader", state: stateOf(owner(), fake, fake.deps.now()) }, owner(), fake.github, fake.deps)).toMatchObject({ kind: "installed", installation: { account: "someone", accountType: "User" } });
        await store.clearGithubInstallation(A);
    });

    it("다른 조직 · 다른 사람 · 끝난 state 나 서명이 틀린 state 로는 붙이지 않는다", async () =>
    {
        const fake = fakeGithub();

        fake.installations.set(7003, { account: "pax-humana", type: "Organization", repositories: [] });
        fake.people.set("code", [7003]);

        const callback = (state: string): { installationId: string; code: string; state: string } => ({ installationId: "7003", code: "code", state });
        const otherOwner = as(A, { kind: "person", userId: "00000000-0000-4000-8000-000000000199", role: "owner", name: "다른 주인" });
        const old = new Date(fake.deps.now().getTime() - 11 * 60 * 1000);
        const tampered = `${stateOf(owner(), fake, fake.deps.now()).split(".")[0] ?? ""}.AAAA`;

        expect(await completeGithubInstall(callback(stateOf(owner(B), fake, fake.deps.now())), owner(), fake.github, fake.deps)).toEqual({ kind: "bad_state" });
        expect(await completeGithubInstall(callback(stateOf(owner(), fake, fake.deps.now())), otherOwner, fake.github, fake.deps)).toEqual({ kind: "bad_state" });
        expect(await completeGithubInstall(callback(stateOf(owner(), fake, old)), owner(), fake.github, fake.deps)).toEqual({ kind: "bad_state" });
        expect(await completeGithubInstall(callback(tampered), owner(), fake.github, fake.deps)).toEqual({ kind: "bad_state" });
        expect(await completeGithubInstall({ ...callback(""), state: null }, owner(), fake.github, fake.deps)).toEqual({ kind: "bad_state" });
        expect(await store.getGithubInstallation(A)).toBeUndefined();
    });

    it("소유자가 아니면 설치 화면을 열지도 붙이지도 풀지도 못하고, 깃허브 화면은 고칠 수 없다고만 안다", async () =>
    {
        const fake = fakeGithub();

        fake.installations.set(7004, { account: "pax-humana", type: "Organization", repositories: [] });
        fake.people.set("code", [7004]);

        expect(githubInstallUrl(member(), fake.github)).toEqual({ kind: "forbidden" });
        expect(githubInstallUrl(as(A, { kind: "system", via: "schedule" }), fake.github)).toEqual({ kind: "forbidden" });
        expect(await completeGithubInstall({ installationId: "7004", code: "code", state: stateOf(owner(), fake, fake.deps.now()) }, member(), fake.github, fake.deps)).toEqual({ kind: "forbidden" });

        await store.saveGithubInstallation({ tenantId: A, installationId: 7004, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

        expect(await githubStatus(member(), fake.github)).toEqual({ enabled: true, canManage: false, installation: { account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" } });
        expect(await githubStatus(owner(), { kind: "off" })).toMatchObject({ enabled: false, canManage: true });
        expect(await removeGithubInstall(member())).toBe("forbidden");
        expect(await removeGithubInstall(owner())).toBe("removed");
        expect(await removeGithubInstall(owner())).toBe("none");
    });

    it("다른 조직에 이미 붙은 설치 번호는 붙이지 않는다", async () =>
    {
        const fake = fakeGithub();

        fake.installations.set(7005, { account: "pax-humana", type: "Organization", repositories: [] });
        fake.people.set("code", [7005]);
        await store.saveGithubInstallation({ tenantId: B, installationId: 7005, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

        expect(await completeGithubInstall({ installationId: "7005", code: "code", state: stateOf(owner(), fake, fake.deps.now()) }, owner(), fake.github, fake.deps)).toEqual({ kind: "taken" });
        expect(await store.getGithubInstallation(A)).toBeUndefined();
    });
});

describe("설치한 저장소 목록", () =>
{
    it("조직의 설치 토큰으로 설치한 저장소 목록을 준다", async () =>
    {
        const fake = fakeGithub();
        const many = Array.from({ length: 130 }, (_, index) => repo(`repo-${String(index).padStart(3, "0")}`, { private: index % 2 === 0 }));

        fake.installations.set(7101, { account: "pax-humana", type: "Organization", repositories: [repo("web", { defaultBranch: "trunk", branches: { trunk: "b".repeat(40) } }), ...many] });
        await store.saveGithubInstallation({ tenantId: A, installationId: 7101, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

        const listed = await listInstalledRepositories(owner(), fake.github, fake.deps);

        expect(listed.kind).toBe("listed");
        expect(listed.kind === "listed" ? listed.repositories.length : 0).toBe(131);
        expect(listed.kind === "listed" ? listed.repositories.at(-1) : undefined).toEqual({ owner: "pax-humana", name: "web", defaultBranch: "trunk", private: false });
        expect(await listInstalledRepositories(member(), fake.github, fake.deps)).toMatchObject({ kind: "listed" });
        expect(fake.tokens).toHaveLength(1);
    });

    it("설치가 없으면 목록 대신 not_installed 를 주고, 다른 조직의 설치는 보이지 않는다", async () =>
    {
        const fake = fakeGithub();

        fake.installations.set(7102, { account: "pax-humana", type: "Organization", repositories: [repo("web")] });
        await store.saveGithubInstallation({ tenantId: B, installationId: 7102, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

        expect(await listInstalledRepositories(owner(), fake.github, fake.deps)).toEqual({ kind: "not_installed" });
        expect(fake.calls).toEqual([]);
    });

    it("깃허브가 설치를 모른다고 하면 설치를 풀고 uninstalled 를 준다", async () =>
    {
        const fake = fakeGithub();

        await store.saveGithubInstallation({ tenantId: A, installationId: 7103, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

        expect(await listInstalledRepositories(owner(), fake.github, fake.deps)).toEqual({ kind: "uninstalled" });
        expect(await store.getGithubInstallation(A)).toBeUndefined();
    });
});

describe("깃허브의 웹훅", () =>
{
    const signed = (body: string, secret = "webhook-secret"): string => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

    it("설치 해제 웹훅이 오면 그 조직의 설치를 푼다", async () =>
    {
        const fake = fakeGithub();
        const body = JSON.stringify({ action: "deleted", installation: { id: 7201, account: { login: "pax-humana" } } });

        await store.saveGithubInstallation({ tenantId: A, installationId: 7201, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });
        await store.saveGithubInstallation({ tenantId: B, installationId: 7202, account: "other", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

        expect(await githubWebhook({ event: "installation", signature: signed(body), body }, store, fake.github)).toEqual({ kind: "removed", tenantId: A });
        expect(await store.getGithubInstallation(A)).toBeUndefined();
        expect(await store.getGithubInstallation(B)).toMatchObject({ installationId: 7202 });
    });

    it("서명이 틀리거나 다른 이벤트이면 아무것도 바꾸지 않는다", async () =>
    {
        const fake = fakeGithub();
        const body = JSON.stringify({ action: "deleted", installation: { id: 7203 } });
        const created = JSON.stringify({ action: "created", installation: { id: 7203 } });

        await store.saveGithubInstallation({ tenantId: A, installationId: 7203, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

        expect(await githubWebhook({ event: "installation", signature: signed(body, "wrong"), body }, store, fake.github)).toEqual({ kind: "bad_signature" });
        expect(await githubWebhook({ event: "installation", signature: null, body }, store, fake.github)).toEqual({ kind: "bad_signature" });
        expect(await githubWebhook({ event: "installation", signature: signed(created), body: created }, store, fake.github)).toEqual({ kind: "ignored" });
        expect(await githubWebhook({ event: "push", signature: signed(body), body }, store, fake.github)).toEqual({ kind: "ignored" });
        expect(await store.getGithubInstallation(A)).toMatchObject({ installationId: 7203 });
    });
});
