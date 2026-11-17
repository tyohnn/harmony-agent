import { describe, expect, it } from "vitest";

import { admit, normalizeEmail, switchTenant, type Membership } from "./identity";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const ME = "00000000-0000-4000-8000-000000000101";

const memberships: ReadonlyArray<Membership> = [
    { tenantId: A, tenantName: "가", userId: ME, role: "owner", name: "나" },
    { tenantId: B, tenantName: "나", userId: ME, role: "member", name: "나" },
];

describe("관문", () =>
{
    it("세션이 없으면 들이지 않고 로그인으로 보낸다", () =>
    {
        expect(admit(undefined, memberships, A)).toEqual({ kind: "no-session" });
    });

    it("세션은 있지만 어느 조직의 구성원도 아니면 들이지 않는다", () =>
    {
        expect(admit({ userId: ME }, [], undefined)).toEqual({ kind: "no-access" });
    });

    it("선택한 조직의 구성원이면 그 조직에 그 조직의 역할로 들인다", () =>
    {
        expect(admit({ userId: ME }, memberships, B)).toEqual({
            kind: "admitted",
            tenantId: B,
            principal: { kind: "person", userId: ME, role: "member", name: "나" },
            memberships,
        });
    });

    it("선택한 조직이 없거나 소속에 없으면 첫 소속으로 들인다", () =>
    {
        expect(admit({ userId: ME }, memberships, undefined)).toMatchObject({ kind: "admitted", tenantId: A });
        expect(admit({ userId: ME }, memberships, "00000000-0000-4000-8000-0000000000ff")).toMatchObject({ kind: "admitted", tenantId: A });
    });

    it("다른 사람의 소속이 섞여 와도 그 사람의 소속으로 들이지 않는다", () =>
    {
        const other: ReadonlyArray<Membership> = [{ tenantId: B, tenantName: "나", userId: "00000000-0000-4000-8000-000000000102", role: "owner" }];

        expect(admit({ userId: ME }, other, B)).toEqual({ kind: "no-access" });
    });

    it("소속에 이름이 없으면 이메일을, 그것도 없으면 「사람」을 이름으로 쓴다", () =>
    {
        const bare: ReadonlyArray<Membership> = [{ tenantId: A, tenantName: "가", userId: ME, role: "owner" }];

        expect(admit({ userId: ME, email: "me@playground.local" }, bare, A)).toMatchObject({ principal: { name: "me@playground.local" } });
        expect(admit({ userId: ME }, bare, A)).toMatchObject({ principal: { name: "사람" } });
    });
});

describe("조직 바꾸기", () =>
{
    it("구성원인 조직으로 바꾼다", () =>
    {
        expect(switchTenant(memberships, ME, B)).toEqual({ kind: "switched", tenantId: B });
    });

    it("구성원이 아닌 조직으로 바꾸면 거절한다", () =>
    {
        expect(switchTenant(memberships, ME, "00000000-0000-4000-8000-0000000000ff")).toEqual({ kind: "not-member" });
        expect(switchTenant(memberships, "00000000-0000-4000-8000-000000000102", A)).toEqual({ kind: "not-member" });
    });
});

describe("이메일", () =>
{
    it("앞뒤 빈칸을 없애고 소문자로 맞춘다", () =>
    {
        expect(normalizeEmail("  Me@Playground.Local ")).toBe("me@playground.local");
    });
});
