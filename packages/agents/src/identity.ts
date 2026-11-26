import type { Member } from "./roster";

/**
 * 호출하는 쪽과 관문(12단계). 커널의 연산은 모두 「어느 조직에서, 누가」 호출하는지를 받는다. 조직은 커널 설정의 `tenantId` 가 들고, 누구인지는
 * `Principal` 이 들고 다닌다.
 *
 * ⚠ **사람은 관문이 세운다.** 창의 요청마다 세션 → 조직 소속 → 행의 차례로 확정한다(`admit`). 세션이 없으면 `/login`, 어느 조직의
 *    구성원도 아니면 `/no-access`, 볼 수 없는 행은 부재다. 역할은 그 조직의 `member` 줄이 정한다.
 * ⚠ **시스템은 사람 없이 실행되는 길이다.** 스케줄러 · 코디네이터의 채널 세션 · 들어오는 웹훅 · 앱 이벤트 · 앱의 키처럼 사람의 쿠키 없이 들어오는 길은
 *    DB 의 줄(고용한 에이전트 · 구독)이나 서명한 키에서 조직을 읽고, 어느 길로 들어왔는지(`via`)만 적는다. 사람이 손으로 실행하는 운영 스크립트(드라이브의
 *    바이트 옮기기)는 `script` 로 조직마다 실행된다.
 * ⚠ 조직을 선택하는 쿠키는 선택할 뿐이다. 쿠키의 조직이 소속에 없으면 첫 소속으로 들어가고, 바꾸는 창구는 구성원이 아닌 조직을 거절한다.
 */
export const SYSTEM_PATHS = ["schedule", "channel", "hook", "app-event", "app-key", "download", "oauth-metadata", "script", "app-store", "memory", "workflow"] as const;

export type SystemPath = (typeof SYSTEM_PATHS)[number];

export type MemberRole = Member["role"];

export type Principal =
    | { readonly kind: "person"; readonly userId: string; readonly role: MemberRole; readonly name: string }
    | { readonly kind: "system"; readonly via: SystemPath };

export const systemPrincipal = (via: SystemPath): Principal => ({ kind: "system", via });

/** 인증 어댑터가 세션 쿠키에서 확인한 사람. 아직 어느 조직인지는 모른다 */
export interface Identity
{
    readonly userId: string;
    readonly email?: string;
}

/** 사람 하나가 속한 조직 하나. 조직 선택하기의 줄 하나다 */
export interface Membership
{
    readonly tenantId: string;
    readonly tenantName: string;
    readonly userId: string;
    readonly role: MemberRole;
    readonly name?: string;
}

/**
 * 로컬 어댑터의 계정. 도커 없이 실행되는 로컬에서만 쓴다. 고용한 에이전트는 Supabase Auth 의 사람을 쓰고 이 줄은 비어 있다.
 *
 * ⚠ 비밀번호는 해시(`scrypt$N$r$p$소금$해시`)로만 둔다. 해시를 짓고 견주는 일은 커널의 로컬 어댑터가 한다.
 * ⚠ 이메일은 `normalizeEmail` 을 지난 값이다. DB 는 받은 글자 그대로 견준다.
 */
export interface LocalAccount
{
    readonly userId: string;
    readonly email: string;
    readonly name: string;
    readonly passwordHash: string;
    readonly createdAt: string;
}

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export type Admission =
    | { readonly kind: "admitted"; readonly tenantId: string; readonly principal: Principal; readonly memberships: ReadonlyArray<Membership> }
    | { readonly kind: "no-session" }
    | { readonly kind: "no-access" };

/**
 * 관문의 판정. 세션 → 조직 소속 차례로 확정한다. 행은 커널이 그 조직으로 좁혀 읽는다.
 *
 * ⚠ 소속은 DB 가 사람의 번호로 찾은 것만 받는다. 다른 사람의 소속이 섞이면 들이지 않는다.
 * ⚠ 선택한 조직(`requested`)이 소속에 없으면 첫 소속으로 들인다. 쿠키는 지난 조직을 들고 있을 수 있다(그 조직에서 빠졌을 때).
 */
export const admit = (identity: Identity | undefined, memberships: ReadonlyArray<Membership>, requested: string | undefined): Admission =>
{
    if (identity === undefined)
    {
        return { kind: "no-session" };
    }

    const own = memberships.filter((membership) => membership.userId === identity.userId);
    const chosen = own.find((membership) => membership.tenantId === requested) ?? own[0];

    if (chosen === undefined)
    {
        return { kind: "no-access" };
    }

    return {
        kind: "admitted",
        tenantId: chosen.tenantId,
        principal: { kind: "person", userId: identity.userId, role: chosen.role, name: chosen.name ?? identity.email ?? "사람" },
        memberships: own,
    };
};

/** 조직을 바꾼다. 그 사람이 구성원인 조직으로만 바꾼다 */
export const switchTenant = (memberships: ReadonlyArray<Membership>, userId: string, target: string): { readonly kind: "switched"; readonly tenantId: string } | { readonly kind: "not-member" } =>
    memberships.some((membership) => membership.userId === userId && membership.tenantId === target) ? { kind: "switched", tenantId: target } : { kind: "not-member" };
