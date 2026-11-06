import { expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import type { NewInvitation } from "@os-playground/org";
import type { Store } from "./store";

/**
 * 장부 계약 가운데 구성원 빼기 · 역할과 초대(12c). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 받은 것을 적고 참조를 지킨다. 누가 초대하고 빼는지, 마지막 소유자인지, 초대가 만료됐는지는 도메인(`organization.ts`)이 판정한다.
 * ⚠ 초대 받기와 취소는 한 번만 된다. 둘이 함께 받아도 하나만 받는 것이 장부의 몫이다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-05T02:${String(minute).padStart(2, "0")}:00.000Z`;

const hash = (): string => id().replaceAll("-", "").padEnd(64, "0");

const draft = (invitedBy: string, patch: Partial<NewInvitation> = {}): NewInvitation => ({
    id: id(),
    email: `${id()}@playground.local`,
    role: "member",
    tokenHash: hash(),
    invitedBy,
    createdAt: at(0),
    expiresAt: "2026-11-12T02:00:00.000Z",
    ...patch,
});

export const membershipContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("초대는 그 조직에서만 만든 차례로 읽히고, 토큰의 해시로는 조직을 가리지 않고 찾으며, 없는 해시는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const owner = id();

        await store.ensureMember(A, { userId: owner, role: "owner", name: "주인" });

        const first = await store.createInvitation(A, draft(owner, { createdAt: at(1), role: "owner" }));
        const second = await store.createInvitation(A, draft(owner, { createdAt: at(2) }));

        expect(first).toMatchObject({ tenantId: A, role: "owner", invitedBy: owner, createdAt: at(1) });
        expect(Object.keys(first ?? {})).not.toContain("acceptedAt");
        expect((await store.listInvitations(A)).filter((row) => row.invitedBy === owner).map((row) => row.id)).toEqual([first?.id, second?.id]);
        expect((await store.listInvitations(B)).map((row) => row.id)).not.toContain(first?.id);
        expect(await store.findInvitation(first?.tokenHash ?? "")).toEqual(first);
        expect(await store.findInvitation(hash())).toBeUndefined();
    });

    it("초대한 이가 그 조직의 구성원이 아니면 초대를 적지 않는다", async () =>
    {
        const store = await ready();
        const outsider = id();

        await store.ensureMember(B, { userId: outsider, role: "owner", name: "남" });

        expect(await store.createInvitation(A, draft(outsider))).toBeUndefined();
    });

    it("초대 받기는 한 번만 된다: 받은 초대와 취소한 초대는 다시 받지 못하고, 다른 조직의 초대는 없는 것이다", async () =>
    {
        const store = await ready();
        const owner = id();
        const guest = id();

        await store.ensureMember(A, { userId: owner, role: "owner", name: "주인" });

        const invitation = await store.createInvitation(A, draft(owner));
        const revoked = await store.createInvitation(A, draft(owner));

        expect(await store.acceptInvitation(B, invitation?.id ?? "", { userId: guest, now: at(3) })).toBeUndefined();

        const [one, two] = await Promise.all([
            store.acceptInvitation(A, invitation?.id ?? "", { userId: guest, now: at(3) }),
            store.acceptInvitation(A, invitation?.id ?? "", { userId: id(), now: at(3) }),
        ]);

        expect([one, two].filter((row) => row !== undefined)).toHaveLength(1);
        expect(await store.findInvitation(invitation?.tokenHash ?? "")).toMatchObject({ acceptedAt: at(3) });

        await store.revokeInvitation(A, revoked?.id ?? "", at(4));

        expect(await store.acceptInvitation(A, revoked?.id ?? "", { userId: guest, now: at(5) })).toBeUndefined();
    });

    it("초대 취소는 받지 않은 초대만 하고, 다시 취소해도 처음 취소한 때를 두며, 다른 조직의 초대는 없는 것이다", async () =>
    {
        const store = await ready();
        const owner = id();

        await store.ensureMember(A, { userId: owner, role: "owner", name: "주인" });

        const pending = await store.createInvitation(A, draft(owner));
        const accepted = await store.createInvitation(A, draft(owner));

        await store.acceptInvitation(A, accepted?.id ?? "", { userId: id(), now: at(1) });

        expect(await store.revokeInvitation(B, pending?.id ?? "", at(2))).toBeUndefined();
        expect(await store.revokeInvitation(A, pending?.id ?? "", at(2))).toMatchObject({ revokedAt: at(2) });
        expect(await store.revokeInvitation(A, pending?.id ?? "", at(3))).toMatchObject({ revokedAt: at(2) });
        expect(await store.revokeInvitation(A, accepted?.id ?? "", at(3))).toBeUndefined();
        expect(await store.revokeInvitation(A, id(), at(3))).toBeUndefined();
    });

    it("구성원의 역할은 그 조직의 구성원에게만 바꾸고, 뺀 사람이나 다른 조직의 사람은 없는 것이다", async () =>
    {
        const store = await ready();
        const peer = id();
        const removed = id();

        await store.ensureMember(A, { userId: peer, role: "member", name: "동료" });
        await store.ensureMember(A, { userId: removed, role: "member", name: "나간 이" });
        await store.removeMember(A, removed, at(1));

        expect(await store.setMemberRole(A, peer, "owner")).toEqual({ tenantId: A, userId: peer, role: "owner", name: "동료" });
        expect((await store.listMemberships(peer)).find((row) => row.tenantId === A)?.role).toBe("owner");
        expect(await store.setMemberRole(B, peer, "owner")).toBeUndefined();
        expect(await store.setMemberRole(A, removed, "owner")).toBeUndefined();
    });

    it("구성원을 빼면 명부와 소속에서 빠지고 팀원 · 프로젝트의 초대 · 진행 담당에서도 빠지며, 그 사람이 남긴 메시지 · 끝낸 스레드 · 연 세션은 남는다", async () =>
    {
        const store = await ready();
        const peer = id();

        await store.ensureMember(A, { userId: peer, role: "member", name: "동료" });
        await store.ensureMember(B, { userId: peer, role: "member", name: "동료" });

        const team = await store.createTeam(A, { id: id(), name: "마케팅", createdAt: at(0) });
        const project = await store.createProject(A, { id: id(), name: "캠페인", createdAt: at(0), pinned: false });

        await store.addTeamMember(A, team.id, { type: "user", userId: peer }, at(1));
        await store.inviteToProject(A, project?.id ?? "", { type: "user", userId: peer }, at(1));
        await store.setProjectCoordinator(A, project?.id ?? "", { type: "user", userId: peer });

        const message = await store.addChannelMessage(A, { id: id(), channel: { kind: "team", teamId: team.id }, author: { type: "user", userId: peer }, text: "남긴 말", at: at(2) });
        const closure = await store.closeThread(A, { messageId: message?.id ?? "", at: at(3), by: { type: "user", userId: peer }, result: "끝" });
        const header = { kind: "header", version: 1, prompt: "내 DM", model: "m", recordedAt: at(0), sdkVersion: "0" } as const;
        const session = await store.createSession({ id: id(), tenantId: A, header, createdAt: at(0), openedBy: peer });

        expect(closure).toBeDefined();
        expect(await store.removeMember(A, peer, at(4))).toBe(true);
        expect(await store.removeMember(A, peer, at(5))).toBe(false);

        expect((await store.listMembers(A)).map((member) => member.userId)).not.toContain(peer);
        expect((await store.listMemberships(peer)).map((row) => row.tenantId)).toEqual([B]);
        expect((await store.getTeam(A, team.id))?.members).toEqual([]);
        expect(await store.getProject(A, project?.id ?? "")).toMatchObject({ invitees: [] });
        expect(Object.keys(await store.getProject(A, project?.id ?? "") ?? {})).not.toContain("coordinator");
        expect((await store.listChannelMessages(A, { kind: "team", teamId: team.id })).map((row) => row.id)).toEqual([message?.id]);
        expect(await store.listThreadClosures(A, [message?.id ?? ""])).toHaveLength(1);
        expect(await store.getSession(A, session.id)).toMatchObject({ openedBy: peer });
        expect((await store.listMembers(B)).map((member) => member.userId)).toContain(peer);
    });

    it("뺀 사람은 팀원 · 초대 · 진행 담당 · 메시지의 쓴 이로 다시 적히지 않고, 다시 세우면(초대를 받으면) 구성원으로 돌아온다", async () =>
    {
        const store = await ready();
        const peer = id();
        const agent = await store.createAgent(A, { id: id(), config: blankConfig("비서"), now: at(0) });

        await store.ensureMember(A, { userId: peer, role: "member", name: "동료" });
        await store.removeMember(A, peer, at(1));

        const team = await store.createTeam(A, { id: id(), name: "디자인", createdAt: at(1) });
        const project = await store.createProject(A, { id: id(), name: "개편", createdAt: at(1), pinned: false });

        expect(agent).toBeDefined();
        expect(await store.addTeamMember(A, team.id, { type: "user", userId: peer }, at(2))).toBeUndefined();
        expect(await store.inviteToProject(A, project?.id ?? "", { type: "user", userId: peer }, at(2))).toBeUndefined();
        expect(await store.setProjectCoordinator(A, project?.id ?? "", { type: "user", userId: peer })).toBeUndefined();
        expect(await store.addChannelMessage(A, { id: id(), channel: { kind: "team", teamId: team.id }, author: { type: "user", userId: peer }, text: "말", at: at(2) })).toBeUndefined();

        await store.ensureMember(A, { userId: peer, role: "member", name: "동료" });

        expect((await store.listMemberships(peer)).map((row) => row.tenantId)).toContain(A);
        expect(await store.addTeamMember(A, team.id, { type: "user", userId: peer }, at(3))).toBeDefined();
    });

    it("로컬 계정은 사람 번호로도 찾고, 없는 번호는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const userId = id();
        const account = await store.ensureLocalAccount({ userId, email: `${id()}@playground.local`, name: "새 사람", passwordHash: "scrypt$16384$8$1$c2FsdA$aGFzaA", createdAt: at(0) });

        expect(await store.findLocalAccountByUser(userId)).toEqual(account);
        expect(await store.findLocalAccountByUser(id())).toBeUndefined();
    });
};
