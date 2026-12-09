import { describe, expect, it } from "vitest";

import { changedMembers } from "./orgMembers";
import type { MembersPage } from "./orgApi";

describe("구성원 화면이 먼저 그리는 바꾸기", () =>
{
    const page: MembersPage = {
        members: [
            { userId: "u1", name: "가", role: "owner" },
            { userId: "u2", name: "나", role: "member" },
        ],
        invitations: [{ id: "i1", email: "a@b.c", role: "member", status: "pending", createdAt: "2026-11-12T00:00:00.000Z", expiresAt: "2026-11-19T00:00:00.000Z" }],
        canManage: true,
        me: "u1",
    };

    it("역할을 바꾸면 그 사람의 역할만 바뀌고 나머지 줄과 초대는 그대로다", () =>
    {
        const next = changedMembers(page, { kind: "role", userId: "u2", role: "owner" });

        expect(next.members.map((member) => member.role)).toEqual(["owner", "owner"]);
        expect(next.invitations).toEqual(page.invitations);
    });

    it("빼면 그 사람의 줄만 사라진다", () =>
    {
        expect(changedMembers(page, { kind: "remove", userId: "u2" }).members.map((member) => member.userId)).toEqual(["u1"]);
    });

    it("초대를 취소하면 그 초대만 사라지고 구성원은 그대로다", () =>
    {
        const next = changedMembers(page, { kind: "revoke", invitationId: "i1" });

        expect(next.invitations).toEqual([]);
        expect(next.members).toEqual(page.members);
    });

    it("없는 사람을 바꾸거나 빼도 값이 달라지지 않는다", () =>
    {
        expect(changedMembers(page, { kind: "remove", userId: "nobody" })).toEqual(page);
        expect(changedMembers(page, { kind: "role", userId: "nobody", role: "owner" })).toEqual(page);
    });
});
