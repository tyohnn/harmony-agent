import type { LocalAccount, Membership } from "./identity";
import type { Invitation, NewInvitation } from "./organization";
import type { Member } from "./team";

export interface Tenant
{
    readonly id: string;
    readonly name: string;
}

/** 사람의 쿠키 없이 들어오는 길이 조직을 찾는 줄. 번호는 조직을 가리지 않고 하나뿐이다 */
export interface TenantRow
{
    readonly kind: "deployment" | "app_subscription" | "project_trigger";
    readonly id: string;
}

/**
 * Store 포트 가운데 조직 · 사람 · 초대(12단계 · 12c). 조직을 가리지 않는 읽기는 관문과 사람 없이 실행되는 길만 쓴다. `Store` 가 이 포트를 함께 든다.
 */
export interface OrganizationStore
{
    /**
     * 조직을 가리지 않는 읽기(12단계). 관문과 사람 없이 실행되는 길만 쓴다. 조직 모두(일정 · 채널의 하루가 조직마다 실행한다), 사람 하나의
     * 소속(조직 선택하기), 줄 하나의 조직(웹훅 · 앱 이벤트), 로컬 어댑터의 계정이다. 목록은 모두 조직 번호 차례다
     */
    listTenants(): Promise<ReadonlyArray<Tenant>>;
    listMemberships(userId: string): Promise<ReadonlyArray<Membership>>;
    /** 없는 줄이면 `undefined` 다 */
    locateTenant(row: TenantRow): Promise<string | undefined>;
    /** 로컬 계정을 세운다. 같은 이메일의 계정이 있으면 덮지 않고 있던 것을 돌려준다 */
    ensureLocalAccount(account: LocalAccount): Promise<LocalAccount>;
    findLocalAccount(email: string): Promise<LocalAccount | undefined>;
    /** 로컬 계정의 이름을 바꾼다. 이메일 · 번호 · 비밀번호는 그대로다. 없는 이메일이면 `undefined` 다 */
    renameLocalAccount(email: string, name: string): Promise<LocalAccount | undefined>;
    /** 사람 번호로 로컬 계정을 찾는다. 초대를 받는 사람의 이메일을 알아낼 때 쓴다(12c) */
    findLocalAccountByUser(userId: string): Promise<LocalAccount | undefined>;
    /** 토큰의 해시로 초대를 찾는다(12c). 링크를 연 사람은 아직 어느 조직인지 모르므로 조직을 가리지 않는다 */
    findInvitation(tokenHash: string): Promise<Invitation | undefined>;

    /**
     * 조직을 세운다. 조직의 「전체」 팀이 없으면 함께 세우고 조직의 사람을 모두 넣는다(`team.ts` 의 `EVERYONE_TEAM_NAME`).
     * `now` 는 그 팀을 세운 때와 팀원이 된 때다. 주지 않으면 메모리 DB 는 `LEDGER_EPOCH` 를, Postgres 는 DB 의 시각을 적는다
     */
    ensureTenant(tenant: Tenant, now?: string): Promise<void>;

    /** 조직의 사람을 세운다. 이미 있으면 역할과 이름을 바꾼다. 조직에서 뺀 사람이면 다시 구성원이 된다. 그 사람은 조직의 「전체」 팀에 든다(`now` 는 `ensureTenant` 와 같다) */
    ensureMember(tenantId: string, member: Omit<Member, "tenantId">, now?: string): Promise<Member>;
    /** 조직의 사람. 뺀 사람은 없다 */
    listMembers(tenantId: string): Promise<ReadonlyArray<Member>>;
    /** 구성원의 역할을 바꾼다(12c). 구성원이 아니면(뺀 사람 · 다른 조직의 사람) `undefined` 다 */
    setMemberRole(tenantId: string, userId: string, role: Member["role"]): Promise<Member | undefined>;
    /**
     * 구성원을 뺀다(12c). 명부와 소속에서 빠지고 팀원 · 프로젝트의 초대에서도 빠진다. 그 사람이 남긴 메시지 · 끝낸 스레드 · 연 세션은
     * 남는다. 구성원이 아니었으면 `false` 다
     */
    removeMember(tenantId: string, userId: string, now: string): Promise<boolean>;

    /** 초대를 적는다(12c). 초대한 이가 그 조직의 구성원이 아니면 `undefined` 다 */
    createInvitation(tenantId: string, invitation: NewInvitation): Promise<Invitation | undefined>;
    /** 그 조직의 초대 모두. 만든 차례다 */
    listInvitations(tenantId: string): Promise<ReadonlyArray<Invitation>>;
    /** 받지 않은 초대를 취소한다. 이미 취소했으면 처음 취소한 때를 둔다. 받은 초대나 없는 초대는 `undefined` 다 */
    revokeInvitation(tenantId: string, id: string, now: string): Promise<Invitation | undefined>;
    /** 받지도 취소하지도 않은 초대를 받았다고 적는다. 둘이 함께 받아도 하나만 받는다. 아니면 `undefined` 다. 만료는 도메인이 판정한다 */
    acceptInvitation(tenantId: string, id: string, accepted: { readonly userId: string; readonly now: string }): Promise<Invitation | undefined>;
}
