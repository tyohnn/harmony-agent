import { normalizeEmail, type MemberRole, type Principal } from "./identity";
import type { Member } from "./roster";

/**
 * 조직 만들기 · 초대 · 구성원 제거하기와 역할(12c). 12단계는 시드의 조직과 구성원뿐이었고, 이 파일이 사람이 조직을 세우고 사람을 들이고 내보내는
 * 판정을 모은다(`docs/decisions/2026-11-05-조직은-사람이-세우고-초대는-이메일에-묶인-링크로-하며-뺀-사람은-다음-요청부터-막는다.md`).
 *
 * ⚠ **다루는 사람은 소유자다.** 관리 역할이 생기면 `canManageMembers` 한 곳만 고친다.
 * ⚠ **마지막 소유자는 빼거나 내리지 못한다.** 조직의 데이터를 책임지는 사람이 없는 조직이 서지 않게 한다.
 * ⚠ **초대는 이메일에 묶인다.** 링크(추측할 수 없는 토큰)를 가져도 초대받은 이메일로 들어온 사람만 받는다. 토큰은 DB 에 해시로만 두고,
 *    만든 사람에게 한 번 보인다. 만료는 7일이고 한 번만 받는다.
 * ⚠ 초대를 받을 때 이미 구성원이면 역할을 바꾸지 않는다. 소유자가 구성원 초대를 받아 강등되지 않게 한다.
 */
export const ORGANIZATION_NAME_LIMIT = 40;

export const INVITATION_TTL_DAYS = 7;

/** 초대 하나. 토큰은 해시(`tokenHash`, SHA-256 의 16진수)로만 둔다 */
export interface Invitation
{
    readonly id: string;
    readonly tenantId: string;
    /** `normalizeEmail` 을 지난 값이다 */
    readonly email: string;
    readonly role: MemberRole;
    readonly tokenHash: string;
    readonly invitedBy: string;
    readonly createdAt: string;
    readonly expiresAt: string;
    readonly acceptedAt?: string;
    readonly acceptedBy?: string;
    readonly revokedAt?: string;
}

export type NewInvitation = Omit<Invitation, "tenantId" | "acceptedAt" | "acceptedBy" | "revokedAt">;

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export type OrganizationName = { readonly kind: "ok"; readonly name: string } | { readonly kind: "empty" } | { readonly kind: "too-long"; readonly limit: number };

/** 조직 이름. 앞뒤 빈칸을 걷고 1자에서 40자까지다 */
export const organizationName = (given: string): OrganizationName =>
{
    const name = given.trim();

    if (name === "")
    {
        return { kind: "empty" };
    }

    return Array.from(name).length > ORGANIZATION_NAME_LIMIT ? { kind: "too-long", limit: ORGANIZATION_NAME_LIMIT } : { kind: "ok", name };
};

/** 조직의 구성원을 초대하고 빼고 역할을 바꿀 수 있는가. 소유자만이다 */
export const canManageMembers = (principal: Principal): boolean => principal.kind === "person" && principal.role === "owner";

/** 커넥터의 도구 권한(조직의 위 한계)을 고치는 사람. 소유자다(2026-11-08). 관리 역할이 생기면 이 한 곳만 고친다 */
export const canManageToolPermissions = (principal: Principal): boolean => principal.kind === "person" && principal.role === "owner";

/** 조직에 깃허브 앱 설치를 붙이거나 푸는 사람. 소유자다(2026-11-08). 설치한 저장소는 조직 모두가 에이전트를 통해 보게 되어서다 */
export const canManageGithub = (principal: Principal): boolean => principal.kind === "person" && principal.role === "owner";

/** 초대가 끝나는 때. 만든 때로부터 7일 뒤다 */
export const invitationExpiry = (createdAt: string): string => new Date(new Date(createdAt).getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();

/** 초대의 상태. 받음 · 취소 · 만료 · 기다림 차례로 정한다. 끝나는 그 순간부터 만료다 */
export const invitationStatus = (invitation: Invitation, now: string): InvitationStatus =>
{
    if (invitation.acceptedAt !== undefined)
    {
        return "accepted";
    }

    if (invitation.revokedAt !== undefined)
    {
        return "revoked";
    }

    return new Date(now).getTime() >= new Date(invitation.expiresAt).getTime() ? "expired" : "pending";
};

// ⚠ 메일을 보내지 않으므로 꼴만 본다. 골뱅이 앞뒤가 있고 도메인에 점이 있으며 빈칸이 없다
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type InviteVerdict =
    | { readonly kind: "ok"; readonly email: string; readonly role: MemberRole }
    | { readonly kind: "not-owner" }
    | { readonly kind: "invalid-email" }
    | { readonly kind: "already-invited" };

/**
 * 초대를 만들어도 되는가. 소유자만 만들고, 같은 이메일에 기다리는 초대가 있으면 다시 만들지 않는다.
 *
 * ⚠ 이미 구성원인 이메일인지는 보지 않는다. 명부는 이메일을 들지 않고, 받을 때 이미 구성원이면 역할을 바꾸지 않고 옮기기만 한다.
 */
export const inviteVerdict = (
    principal: Principal,
    request: { readonly email: string; readonly role?: MemberRole },
    invitations: ReadonlyArray<Invitation>,
    now: string,
): InviteVerdict =>
{
    if (!canManageMembers(principal))
    {
        return { kind: "not-owner" };
    }

    const email = normalizeEmail(request.email);

    if (!EMAIL.test(email))
    {
        return { kind: "invalid-email" };
    }

    if (invitations.some((invitation) => invitation.email === email && invitationStatus(invitation, now) === "pending"))
    {
        return { kind: "already-invited" };
    }

    return { kind: "ok", email, role: request.role ?? "member" };
};

export type AcceptVerdict =
    | { readonly kind: "join"; readonly tenantId: string; readonly role: MemberRole }
    | { readonly kind: "already-member"; readonly tenantId: string }
    | { readonly kind: "not-found" }
    | { readonly kind: "revoked" }
    | { readonly kind: "expired" }
    | { readonly kind: "used" }
    | { readonly kind: "wrong-email" };

/**
 * 초대를 받아도 되는가. 기다리는 초대를 그 이메일의 사람이 받을 때만 들인다. `members` 는 초대한 조직의 명부다.
 *
 * ⚠ 이메일을 모르는 사람(어댑터가 이메일을 주지 않은 세션)은 받지 못한다. 링크만으로 들어오는 길을 열지 않는다.
 */
export const acceptVerdict = (
    invitation: Invitation | undefined,
    identity: { readonly userId: string; readonly email?: string },
    members: ReadonlyArray<Pick<Member, "userId">>,
    now: string,
): AcceptVerdict =>
{
    if (invitation === undefined)
    {
        return { kind: "not-found" };
    }

    switch (invitationStatus(invitation, now))
    {
        case "accepted":
            return { kind: "used" };
        case "revoked":
            return { kind: "revoked" };
        case "expired":
            return { kind: "expired" };
        case "pending":
            break;
    }

    if (identity.email === undefined || normalizeEmail(identity.email) !== invitation.email)
    {
        return { kind: "wrong-email" };
    }

    return members.some((member) => member.userId === identity.userId)
        ? { kind: "already-member", tenantId: invitation.tenantId }
        : { kind: "join", tenantId: invitation.tenantId, role: invitation.role };
};

export type MemberChange = { readonly kind: "remove" } | { readonly kind: "role"; readonly role: MemberRole };

export type MemberChangeVerdict =
    | { readonly kind: "ok" }
    | { readonly kind: "unchanged" }
    | { readonly kind: "not-owner" }
    | { readonly kind: "not-member" }
    | { readonly kind: "last-owner" }
    /** 남은 프로젝트를 만든 사람이라 빼지 못한다(`projects` 는 그 수). 만든 사람은 조직을 떠나지 못한다(2026-11-18) */
    | { readonly kind: "project-maker"; readonly projects: number };

/**
 * 구성원을 빼거나 역할을 바꿔도 되는가. 소유자만 하고, 마지막 소유자는 빼거나 내리지 못한다. 소유자가 둘 이상이면 자기 자신도 빼거나 내린다.
 *
 * ⚠ 마지막 소유자는 판정할 때의 명부로 센다. 두 소유자가 동시에 서로를 내리는 경합은 막지 않는다(결정 노트의 열린 질문).
 * ⚠ **그 조직에 남은 프로젝트를 만든 사람은 빼지 못한다**(`projectsMade`, 2026-11-18). 스스로 나가는 것도 같다. 만든 사람은 그 프로젝트를 다루는 하나뿐인
 *    사람이고 그 프로젝트의 턴은 그 사람의 연결로 돈다. 빼도 턴은 그 사람의 토큰으로 돌고, 주인 없는 프로젝트와 넘겨주기는 없다. 역할은 바꾼다.
 */
export const memberChangeVerdict = (principal: Principal, members: ReadonlyArray<Pick<Member, "userId" | "role">>, target: string, change: MemberChange, projectsMade: number): MemberChangeVerdict =>
{
    if (!canManageMembers(principal))
    {
        return { kind: "not-owner" };
    }

    const found = members.find((member) => member.userId === target);

    if (found === undefined)
    {
        return { kind: "not-member" };
    }

    if (change.kind === "role" && change.role === found.role)
    {
        return { kind: "unchanged" };
    }

    if (change.kind === "remove" && projectsMade > 0)
    {
        return { kind: "project-maker", projects: projectsMade };
    }

    const owners = members.filter((member) => member.role === "owner").length;

    return found.role === "owner" && owners <= 1 ? { kind: "last-owner" } : { kind: "ok" };
};
