import { createHash, randomBytes, randomUUID } from "node:crypto";

import {
    acceptVerdict,
    canManageMembers,
    invitationExpiry,
    invitationStatus,
    inviteVerdict,
    memberChangeVerdict,
    normalizeEmail,
    organizationName,
    projectsMadeBy,
    type AcceptVerdict,
    type Invitation,
    type InvitationStatus,
    type Member,
    type MemberChange,
    type MemberRole,
    type Tenant,
} from "@os-playground/agents";

import { kernelFor, personOf, systemKernel, type KernelConfig, type KernelEnv } from "./config";
import { ensureDefaultProject } from "./default-projects";
import { personalDefaultEnvironment } from "./environments";

/**
 * 조직 만들기 · 초대 · 구성원 제거하기와 역할(12c). 판정은 도메인의 `organization.ts` 가 하고, 이 파일은 DB 를 읽어 판정에 넘기고 그 답대로 적는다
 * (`docs/decisions/2026-11-05-조직은-사람이-세우고-초대는-이메일에-묶인-링크로-하며-뺀-사람은-다음-요청부터-막는다.md`).
 *
 * ⚠ **조직이 처음 설 때 필요한 것은 `foundTenant` 하나가 세운다.** 조직 행 · 소유자 · 기본 환경 · 하모니다. 시드와 「조직 만들기」가 함께 쓴다.
 * ⚠ **초대의 토큰은 한 번만 보인다.** DB 에는 SHA-256 해시만 두고, 만든 사람에게 돌려준 토큰으로만 링크를 짓는다. 메일은 보내지 않는다.
 * ⚠ **뺀 사람은 다음 요청부터 막힌다.** 관문이 요청마다 DB 의 소속을 다시 읽기 때문이다. 세션 쿠키를 삭제하지 않아도 그 조직에는 들지 못한다.
 * ⚠ 조직을 만드는 사람과 초대를 받는 사람은 아직 그 조직의 구성원이 아니다. 그래서 그 둘은 설정(`KernelConfig`) 대신 프로세스의 설정과 관문이
 *    확인한 사람(`Person`)을 받는다.
 * ⚠ 거절은 이유(`reason`)와 사람이 볼 말로 돌려준다. HTTP 상태 번호는 창구가 이유에서 선택한다.
 */
export interface Person
{
    readonly userId: string;
    readonly name: string;
    readonly email?: string;
}

/**
 * 조직이 처음 설 때 필요한 것을 세운다: 조직 행 · 소유자 · 기본 환경 · 하모니(2026-11-08) · 소유자의 기본 프로젝트(2026-11-20). 다시 호출해도 덮지 않고
 * 이름과 소유자의 역할만 맞춘다. 하모니와 기본 프로젝트도 하나만 선다(`ensureDefaultProject`).
 */
export const foundTenant = async (env: KernelEnv, tenant: Tenant, owner: Pick<Person, "userId" | "name">, now: Date): Promise<void> =>
{
    const config = kernelFor(tenant.id, { kind: "person", userId: owner.userId, role: "owner", name: owner.name }, env);

    await env.store.ensureTenant(tenant, now.toISOString());
    await env.store.ensureMember(tenant.id, { userId: owner.userId, role: "owner", name: owner.name }, now.toISOString());
    await personalDefaultEnvironment(owner.userId, config, now);
    // ⚠ 기본 프로젝트를 세우며 하모니도 고용한다(`ensureDefaultProject` 가 `ensureHarmony` 를 부른다, 2026-11-20)
    await ensureDefaultProject(config, owner.userId, now);
};

export type CreatedOrganization = { readonly kind: "created"; readonly tenant: Tenant } | { readonly kind: "invalid"; readonly error: string };

/** 새 조직을 세운다. 만든 사람이 소유자다. 조직으로 옮기는 쿠키는 창구가 싣는다 */
export const createOrganization = async (env: KernelEnv, person: Person, name: string, now: Date = new Date()): Promise<CreatedOrganization> =>
{
    const verdict = organizationName(name);

    switch (verdict.kind)
    {
        case "empty":
            return { kind: "invalid", error: "조직 이름을 적어 주세요." };
        case "too-long":
            return { kind: "invalid", error: `조직 이름은 ${verdict.limit}자까지 적을 수 있어요.` };
        case "ok":
            break;
    }

    const tenant: Tenant = { id: randomUUID(), name: verdict.name };

    await foundTenant(env, tenant, person, now);

    return { kind: "created", tenant };
};

/** 초대 링크의 토큰. 32바이트를 base64url 로 적는다 */
export const newInviteToken = (): string => randomBytes(32).toString("base64url");

/** DB 에 두는 토큰의 해시 */
export const inviteTokenHash = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

export interface MemberView
{
    readonly userId: string;
    readonly name: string;
    readonly role: MemberRole;
}

export interface InvitationView
{
    readonly id: string;
    readonly email: string;
    readonly role: MemberRole;
    readonly status: InvitationStatus;
    readonly createdAt: string;
    readonly expiresAt: string;
}

export interface MembersPage
{
    readonly members: ReadonlyArray<MemberView>;
    /** 기다리는 초대. 소유자에게만 준다 */
    readonly invitations: ReadonlyArray<InvitationView>;
    readonly canManage: boolean;
}

const viewOf = (invitation: Invitation, now: string): InvitationView => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitationStatus(invitation, now),
    createdAt: invitation.createdAt,
    expiresAt: invitation.expiresAt,
});

const memberView = (member: Member): MemberView => ({ userId: member.userId, name: member.name ?? "이름 없음", role: member.role });

/** 조직의 구성원과 기다리는 초대. 소유자가 먼저이고 같은 역할 안에서는 이름 차례다 */
export const membersPage = async (config: KernelConfig, now: Date = new Date()): Promise<MembersPage> =>
{
    const canManage = canManageMembers(config.principal);
    const members = [...await config.store.listMembers(config.tenantId)]
        .sort((left, right) => (left.role === right.role ? (left.name ?? "").localeCompare(right.name ?? "") : left.role === "owner" ? -1 : 1))
        .map(memberView);
    const at = now.toISOString();
    const invitations = canManage
        ? (await config.store.listInvitations(config.tenantId)).filter((invitation) => invitationStatus(invitation, at) === "pending").map((invitation) => viewOf(invitation, at))
        : [];

    return { members, invitations, canManage };
};

export type InviteResult =
    | { readonly kind: "invited"; readonly invitation: InvitationView; readonly token: string }
    | { readonly kind: "refused"; readonly reason: "not-owner" | "invalid-email" | "already-invited"; readonly error: string };

/** 이메일로 초대를 만든다. 토큰은 이때 한 번만 돌려준다 */
export const inviteMember = async (config: KernelConfig, request: { readonly email: string; readonly role?: MemberRole }, now: Date = new Date()): Promise<InviteResult> =>
{
    const at = now.toISOString();
    const verdict = inviteVerdict(config.principal, request, await config.store.listInvitations(config.tenantId), at);
    const person = personOf(config);

    switch (verdict.kind)
    {
        case "not-owner":
            return { kind: "refused", reason: "not-owner", error: "조직의 소유자만 초대할 수 있어요." };
        case "invalid-email":
            return { kind: "refused", reason: "invalid-email", error: "이메일 주소를 확인해 주세요." };
        case "already-invited":
            return { kind: "refused", reason: "already-invited", error: "이미 초대한 이메일이에요. 다시 초대하려면 지난 초대를 취소해 주세요." };
        case "ok":
            break;
    }

    const token = newInviteToken();
    const created = person === undefined
        ? undefined
        : await config.store.createInvitation(config.tenantId, {
            id: randomUUID(),
            email: verdict.email,
            role: verdict.role,
            tokenHash: inviteTokenHash(token),
            invitedBy: person.userId,
            createdAt: at,
            expiresAt: invitationExpiry(at),
        });

    return created === undefined ? { kind: "refused", reason: "not-owner", error: "조직의 소유자만 초대할 수 있어요." } : { kind: "invited", invitation: viewOf(created, at), token };
};

/** 받지 않은 초대를 취소한다. 소유자만 하고, 없거나 이미 받은 초대는 `not-found` 다 */
export const revokeInvitation = async (config: KernelConfig, id: string, now: Date = new Date()): Promise<"revoked" | "not-owner" | "not-found"> =>
{
    if (!canManageMembers(config.principal))
    {
        return "not-owner";
    }

    return (await config.store.revokeInvitation(config.tenantId, id, now.toISOString())) === undefined ? "not-found" : "revoked";
};

export type MemberChangeResult = { readonly kind: "changed" } | { readonly kind: "refused"; readonly reason: "not-owner" | "not-member" | "last-owner" | "project-maker"; readonly error: string };

/**
 * 구성원을 빼거나 역할을 바꾼다. 마지막 소유자는 빼거나 내리지 못한다.
 *
 * ⚠ 그 조직에 남은 프로젝트를 만든 사람은 빼지 못하고 스스로 나가지도 못한다(`project-maker`, 2026-11-18). 프로젝트의 턴은 만든 사람의 연결로 돌아,
 *    빼도 그 사람의 토큰이 계속 쓰인다. 세는 프로젝트는 이 조직의 것뿐이고, 사람마다 늘 있는 기본 프로젝트는 세지 않는다(`projectsMadeBy`, 2026-11-20).
 */
export const changeMember = async (config: KernelConfig, userId: string, change: MemberChange, now: Date = new Date()): Promise<MemberChangeResult> =>
{
    const [members, projects] = await Promise.all([config.store.listMembers(config.tenantId), config.store.listProjects(config.tenantId)]);
    const verdict = memberChangeVerdict(config.principal, members, userId, change, projectsMadeBy(projects, userId));

    switch (verdict.kind)
    {
        case "not-owner":
            return { kind: "refused", reason: "not-owner", error: "조직의 소유자만 멤버를 바꿀 수 있어요." };
        case "not-member":
            return { kind: "refused", reason: "not-member", error: "그 멤버를 찾지 못했어요." };
        case "last-owner":
            return { kind: "refused", reason: "last-owner", error: change.kind === "remove" ? "마지막 소유자는 제거할 수 없어요. 다른 사람을 먼저 소유자로 정해 주세요." : "마지막 소유자는 멤버로 바꿀 수 없어요. 다른 사람을 먼저 소유자로 정해 주세요." };
        case "project-maker":
            return {
                kind: "refused",
                reason: "project-maker",
                error: personOf(config)?.userId === userId
                    ? `만든 프로젝트가 ${verdict.projects}개 남아 있어 조직을 떠날 수 없어요.`
                    : `만든 프로젝트가 ${verdict.projects}개 남아 있어 조직에서 뺄 수 없어요.`,
            };
        case "unchanged":
            return { kind: "changed" };
        case "ok":
            break;
    }

    const done = change.kind === "remove"
        ? await config.store.removeMember(config.tenantId, userId, now.toISOString())
        : (await config.store.setMemberRole(config.tenantId, userId, change.role)) !== undefined;

    // ⚠ 뺀 사람이 「항상 허용」한 규칙은 이 조직에서 모두 삭제한다. 다시 초대받아 들어와도 예전 규칙이 턴에 실리지 않게 한다(2026-11-11)
    if (done && change.kind === "remove")
    {
        await config.store.forgetPersonPermissionRules(config.tenantId, userId);
        // ⚠ 뺀 사람의 조직 공유 게시본은 내려간다(새 고용 불가). 이미 고용한 에이전트는 그 버전으로 돈다(2026-11-23, `agent-listings.ts`)
        await config.store.withdrawAgentListingsBy(config.tenantId, userId, now.toISOString());
        // ⚠ 그 사람이 이 조직에서 마켓에 올린 게시본도 거둔다. 다른 조직이 이미 고용한 에이전트는 그 버전으로 돈다(2026-11-23, `agent-market.ts`)
        await config.store.withdrawMarketListingsBy(config.tenantId, userId, now.toISOString());
    }

    return done ? { kind: "changed" } : { kind: "refused", reason: "not-member", error: "그 멤버를 찾지 못했어요." };
};

export interface InvitationPreview
{
    readonly organization: string;
    readonly email: string;
    readonly status: InvitationStatus;
}

/** 링크를 연 사람에게 보이는 초대. 토큰이 맞지 않으면 `undefined` 다. 로그인하지 않아도 읽는다(링크가 곧 키다) */
export const invitationPreview = async (env: KernelEnv, token: string, now: Date = new Date()): Promise<InvitationPreview | undefined> =>
{
    const invitation = await env.store.findInvitation(inviteTokenHash(token));

    if (invitation === undefined)
    {
        return undefined;
    }

    const tenant = (await env.store.listTenants()).find((row) => row.id === invitation.tenantId);

    return { organization: tenant?.name ?? "", email: invitation.email, status: invitationStatus(invitation, now.toISOString()) };
};

export type AcceptResult = { readonly kind: "joined" | "already-member"; readonly tenantId: string } | { readonly kind: "refused"; readonly verdict: Exclude<AcceptVerdict["kind"], "join" | "already-member"> };

/**
 * 초대를 받는다. 초대받은 이메일로 들어온 사람이면 그 조직의 구성원이 되고, 이미 구성원이면 역할을 두고 그 조직으로만 옮긴다.
 *
 * ⚠ 받았다고 먼저 적고(한 번만 받는다) 그다음 구성원을 세운다. 둘이 함께 받아도 하나만 들어온다.
 */
export const acceptInvitation = async (env: KernelEnv, person: Person, token: string, now: Date = new Date()): Promise<AcceptResult> =>
{
    const at = now.toISOString();
    const invitation = await env.store.findInvitation(inviteTokenHash(token));
    const members = invitation === undefined ? [] : await env.store.listMembers(invitation.tenantId);
    const verdict = acceptVerdict(invitation, person, members, at);

    if (invitation === undefined || (verdict.kind !== "join" && verdict.kind !== "already-member"))
    {
        return { kind: "refused", verdict: verdict.kind === "join" || verdict.kind === "already-member" ? "not-found" : verdict.kind };
    }

    if ((await env.store.acceptInvitation(invitation.tenantId, invitation.id, { userId: person.userId, now: at })) === undefined)
    {
        return { kind: "refused", verdict: "used" };
    }

    if (verdict.kind === "join")
    {
        await env.store.ensureMember(invitation.tenantId, { userId: person.userId, role: verdict.role, name: person.name }, at);
    }

    // ⚠ 조직에 들어온 사람에게 기본 프로젝트가 선다(2026-11-20). 이미 있으면 그대로다
    await ensureDefaultProject(systemKernel(invitation.tenantId, "script", env), person.userId, now);

    return { kind: verdict.kind === "join" ? "joined" : "already-member", tenantId: invitation.tenantId };
};

/** 초대를 받지 못한 이유의 글 */
export const acceptRefusal = (verdict: Extract<AcceptResult, { kind: "refused" }>["verdict"]): string =>
{
    switch (verdict)
    {
        case "not-found":
            return "초대를 찾지 못했어요. 링크를 다시 확인해 주세요.";
        case "revoked":
            return "취소된 초대예요. 초대한 사람에게 다시 부탁해 주세요.";
        case "expired":
            return "기한이 지난 초대예요. 초대한 사람에게 다시 부탁해 주세요.";
        case "used":
            return "이미 쓴 초대예요.";
        case "wrong-email":
            return "초대받은 이메일로 들어와야 참여할 수 있어요.";
    }
};

/** 이메일의 앞부분. 이름을 모르는 사람(Supabase 의 세션)에게 붙인다 */
export const nameFromEmail = (email: string): string => normalizeEmail(email).split("@")[0] ?? "사람";
