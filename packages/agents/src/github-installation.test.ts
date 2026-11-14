import { describe, expect, it } from "vitest";

import { githubAccountType, installStateHolds, managesGithubAccount } from "./github-installation";

/**
 * 조직에 깃허브 설치를 붙이는 판정(2026-11-08). 커널이 깃허브에 되물은 답을 넘기고, 붙일지는 여기서 정한다.
 */
describe("깃허브 설치를 붙이는 판정", () =>
{
    const caller = { tenantId: "org-a", userId: "person-1" };

    it("돌아온 state 는 호출한 조직 · 호출한 사람의 것이고 끝나지 않았을 때만 맞다", () =>
    {
        const state = { ...caller, expiresAt: 1_000 };

        expect(installStateHolds(state, caller, 999)).toBe(true);
        expect(installStateHolds(state, caller, 1_000)).toBe(false);
        expect(installStateHolds({ ...state, tenantId: "org-b" }, caller, 0)).toBe(false);
        expect(installStateHolds({ ...state, userId: "person-2" }, caller, 0)).toBe(false);
        expect(installStateHolds(undefined, caller, 0)).toBe(false);
    });

    it("깃허브 조직의 설치는 그 조직의 활성 관리자만, 사람의 설치는 그 사람만 붙인다", () =>
    {
        const org = { login: "Pax-Humana", type: "Organization" } as const;
        const user = { login: "Tyohnn", type: "User" } as const;

        expect(managesGithubAccount(org, { kind: "membership", state: "active", role: "admin" })).toBe(true);
        expect(managesGithubAccount(org, { kind: "membership", state: "active", role: "member" })).toBe(false);
        expect(managesGithubAccount(org, { kind: "membership", state: "pending", role: "admin" })).toBe(false);
        expect(managesGithubAccount(org, { kind: "none" })).toBe(false);
        expect(managesGithubAccount(org, { kind: "user", login: "pax-humana" })).toBe(false);
        expect(managesGithubAccount(user, { kind: "user", login: "tyohnn" })).toBe(true);
        expect(managesGithubAccount(user, { kind: "user", login: "someone" })).toBe(false);
        expect(managesGithubAccount(user, { kind: "membership", state: "active", role: "admin" })).toBe(false);
    });

    it("깃허브의 계정 종류는 조직이 아니면 사람이다", () =>
    {
        expect(["Organization", "User", "Bot"].map(githubAccountType)).toEqual(["Organization", "User", "User"]);
    });
});
