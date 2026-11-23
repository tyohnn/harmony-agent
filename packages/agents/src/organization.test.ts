import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import { acceptVerdict, canManageGithub, canManageMembers, canManageToolPermissions, invitationExpiry, invitationStatus, inviteVerdict, memberChangeVerdict, organizationName, type Invitation } from "./organization";
import type { Member } from "./roster";

const A = "00000000-0000-4000-8000-00000000000a";
const OWNER = "00000000-0000-4000-8000-000000000101";
const SECOND = "00000000-0000-4000-8000-000000000102";
const PEER = "00000000-0000-4000-8000-000000000103";
const STRANGER = "00000000-0000-4000-8000-000000000104";

const NOW = "2026-11-05T01:00:00.000Z";

const person = (userId: string, role: Member["role"]): Principal => ({ kind: "person", userId, role, name: "사람" });

const members = (...rows: ReadonlyArray<readonly [string, Member["role"]]>): ReadonlyArray<Member> => rows.map(([userId, role]) => ({ tenantId: A, userId, role }));

const invitation = (patch: Partial<Invitation> = {}): Invitation => ({
    id: "00000000-0000-4000-8000-0000000000e1",
    tenantId: A,
    email: "new@playground.local",
    role: "member",
    tokenHash: "a".repeat(64),
    invitedBy: OWNER,
    createdAt: NOW,
    expiresAt: invitationExpiry(NOW),
    ...patch,
});

describe("조직 만들기", () =>
{
    it("조직 이름은 앞뒤 빈칸을 걷고 1자에서 40자까지 받는다", () =>
    {
        expect(organizationName("  새 조직 ")).toEqual({ kind: "ok", name: "새 조직" });
        expect(organizationName("   ")).toEqual({ kind: "empty" });
        expect(organizationName("가".repeat(41))).toEqual({ kind: "too-long", limit: 40 });
        expect(organizationName("가".repeat(40))).toMatchObject({ kind: "ok" });
    });
});

describe("구성원을 다루는 사람", () =>
{
    it("소유자만 구성원을 초대하고 빼고 역할을 바꾼다. 구성원과 시스템은 다루지 못한다", () =>
    {
        expect(canManageMembers(person(OWNER, "owner"))).toBe(true);
        expect(canManageMembers(person(PEER, "member"))).toBe(false);
        expect(canManageMembers({ kind: "system", via: "schedule" })).toBe(false);
    });

    it("커넥터의 도구 권한도 소유자만 고친다. 구성원과 시스템은 읽기만 한다", () =>
    {
        expect(canManageToolPermissions(person(OWNER, "owner"))).toBe(true);
        expect(canManageToolPermissions(person(PEER, "member"))).toBe(false);
        expect(canManageToolPermissions({ kind: "system", via: "schedule" })).toBe(false);
    });

    it("조직의 깃허브 앱 설치는 소유자만 붙이고 푼다. 구성원과 시스템은 설치한 저장소를 선택하기만 한다", () =>
    {
        expect(canManageGithub(person(OWNER, "owner"))).toBe(true);
        expect(canManageGithub(person(PEER, "member"))).toBe(false);
        expect(canManageGithub({ kind: "system", via: "schedule" })).toBe(false);
    });
});

describe("초대", () =>
{
    it("초대는 만든 때로부터 7일 뒤에 끝난다", () =>
    {
        expect(invitationExpiry(NOW)).toBe("2026-11-12T01:00:00.000Z");
    });

    it("초대의 상태는 받음 · 취소 · 만료 · 기다림 차례로 정하고, 끝나는 그 순간부터 만료다", () =>
    {
        expect(invitationStatus(invitation(), NOW)).toBe("pending");
        expect(invitationStatus(invitation(), "2026-11-12T00:59:59.999Z")).toBe("pending");
        expect(invitationStatus(invitation(), "2026-11-12T01:00:00.000Z")).toBe("expired");
        expect(invitationStatus(invitation({ revokedAt: NOW }), NOW)).toBe("revoked");
        expect(invitationStatus(invitation({ acceptedAt: NOW, acceptedBy: PEER }), "2026-12-01T00:00:00.000Z")).toBe("accepted");
    });

    it("소유자는 이메일로 초대하고, 이메일은 소문자로 맞추며, 역할을 선택하지 않으면 구성원이다", () =>
    {
        expect(inviteVerdict(person(OWNER, "owner"), { email: " New@Playground.Local " }, [], NOW)).toEqual({ kind: "ok", email: "new@playground.local", role: "member" });
        expect(inviteVerdict(person(OWNER, "owner"), { email: "a@b.co", role: "owner" }, [], NOW)).toEqual({ kind: "ok", email: "a@b.co", role: "owner" });
    });

    it("구성원은 초대하지 못하고, 이메일 꼴이 아니면 받지 않는다", () =>
    {
        expect(inviteVerdict(person(PEER, "member"), { email: "a@b.co" }, [], NOW)).toEqual({ kind: "not-owner" });
        expect(inviteVerdict(person(OWNER, "owner"), { email: "이메일 아님" }, [], NOW)).toEqual({ kind: "invalid-email" });
        expect(inviteVerdict(person(OWNER, "owner"), { email: "a@b" }, [], NOW)).toEqual({ kind: "invalid-email" });
    });

    it("같은 이메일에 기다리는 초대가 있으면 다시 만들지 않고, 받았거나 취소했거나 만료된 초대는 막지 않는다", () =>
    {
        const owner = person(OWNER, "owner");

        expect(inviteVerdict(owner, { email: "NEW@playground.local" }, [invitation()], NOW)).toEqual({ kind: "already-invited" });
        expect(inviteVerdict(owner, { email: "new@playground.local" }, [invitation({ revokedAt: NOW })], NOW)).toMatchObject({ kind: "ok" });
        expect(inviteVerdict(owner, { email: "new@playground.local" }, [invitation({ acceptedAt: NOW, acceptedBy: PEER })], NOW)).toMatchObject({ kind: "ok" });
        expect(inviteVerdict(owner, { email: "new@playground.local" }, [invitation()], "2026-11-13T00:00:00.000Z")).toMatchObject({ kind: "ok" });
    });
});

describe("초대 받기", () =>
{
    const invitee = { userId: PEER, email: "new@playground.local" };

    it("기다리는 초대를 그 이메일의 사람이 받으면 초대의 역할로 그 조직의 구성원이 된다. 이메일은 대소문자를 가리지 않는다", () =>
    {
        expect(acceptVerdict(invitation({ role: "owner" }), { userId: PEER, email: "New@Playground.local" }, [], NOW)).toEqual({ kind: "join", tenantId: A, role: "owner" });
    });

    it("없는 초대 · 취소한 초대 · 만료된 초대 · 이미 받은 초대로는 들어오지 못한다", () =>
    {
        expect(acceptVerdict(undefined, invitee, [], NOW)).toEqual({ kind: "not-found" });
        expect(acceptVerdict(invitation({ revokedAt: NOW }), invitee, [], NOW)).toEqual({ kind: "revoked" });
        expect(acceptVerdict(invitation(), invitee, [], "2026-11-12T01:00:00.000Z")).toEqual({ kind: "expired" });
        expect(acceptVerdict(invitation({ acceptedAt: NOW, acceptedBy: STRANGER }), invitee, [], NOW)).toEqual({ kind: "used" });
    });

    it("초대받은 이메일이 아닌 사람이나 이메일을 모르는 사람은 링크를 가져도 들어오지 못한다", () =>
    {
        expect(acceptVerdict(invitation(), { userId: STRANGER, email: "other@playground.local" }, [], NOW)).toEqual({ kind: "wrong-email" });
        expect(acceptVerdict(invitation(), { userId: STRANGER }, [], NOW)).toEqual({ kind: "wrong-email" });
    });

    it("이미 그 조직의 구성원이면 역할을 바꾸지 않고 그 조직으로만 옮긴다(소유자가 구성원 초대를 받아 강등되지 않는다)", () =>
    {
        expect(acceptVerdict(invitation(), invitee, members([PEER, "owner"]), NOW)).toEqual({ kind: "already-member", tenantId: A });
    });
});

describe("구성원 제거하기와 역할", () =>
{
    const roster = members([OWNER, "owner"], [SECOND, "owner"], [PEER, "member"]);
    const owner = person(OWNER, "owner");

    it("소유자는 구성원을 빼고, 구성원을 소유자로 올리거나 소유자를 구성원으로 내린다", () =>
    {
        expect(memberChangeVerdict(owner, roster, PEER, { kind: "remove" }, 0)).toEqual({ kind: "ok" });
        expect(memberChangeVerdict(owner, roster, PEER, { kind: "role", role: "owner" }, 0)).toEqual({ kind: "ok" });
        expect(memberChangeVerdict(owner, roster, SECOND, { kind: "role", role: "member" }, 0)).toEqual({ kind: "ok" });
    });

    it("구성원은 다른 사람을 빼거나 역할을 바꾸지 못한다", () =>
    {
        expect(memberChangeVerdict(person(PEER, "member"), roster, SECOND, { kind: "remove" }, 0)).toEqual({ kind: "not-owner" });
        expect(memberChangeVerdict(person(PEER, "member"), roster, PEER, { kind: "role", role: "owner" }, 0)).toEqual({ kind: "not-owner" });
    });

    it("명부에 없는 사람은 없는 것으로 답하고, 같은 역할로 바꾸면 바뀐 것이 없다", () =>
    {
        expect(memberChangeVerdict(owner, roster, STRANGER, { kind: "remove" }, 0)).toEqual({ kind: "not-member" });
        expect(memberChangeVerdict(owner, roster, PEER, { kind: "role", role: "member" }, 0)).toEqual({ kind: "unchanged" });
    });

    it("마지막 소유자는 빼거나 강등하지 못하고, 소유자가 둘이면 자기 자신도 빼거나 내릴 수 있다", () =>
    {
        const alone = members([OWNER, "owner"], [PEER, "member"]);

        expect(memberChangeVerdict(owner, alone, OWNER, { kind: "remove" }, 0)).toEqual({ kind: "last-owner" });
        expect(memberChangeVerdict(owner, alone, OWNER, { kind: "role", role: "member" }, 0)).toEqual({ kind: "last-owner" });
        expect(memberChangeVerdict(owner, roster, OWNER, { kind: "remove" }, 0)).toEqual({ kind: "ok" });
        expect(memberChangeVerdict(owner, roster, OWNER, { kind: "role", role: "member" }, 0)).toEqual({ kind: "ok" });
    });

    it("남은 프로젝트를 만든 사람은 조직에서 빼지 못하고 스스로 나가지도 못한다. 역할은 바꾼다 — 만든 사람은 그 프로젝트의 하나뿐인 실행 주체다(2026-11-18)", () =>
    {
        expect(memberChangeVerdict(owner, roster, PEER, { kind: "remove" }, 2)).toEqual({ kind: "project-maker", projects: 2 });
        expect(memberChangeVerdict(owner, roster, OWNER, { kind: "remove" }, 1)).toEqual({ kind: "project-maker", projects: 1 });
        expect(memberChangeVerdict(owner, roster, PEER, { kind: "role", role: "owner" }, 2)).toEqual({ kind: "ok" });
    });
});
