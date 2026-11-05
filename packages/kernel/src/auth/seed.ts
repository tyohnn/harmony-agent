import type { MemberRole, Tenant } from "@os-playground/agents";

import { LOCAL_TENANT, LOCAL_USER, type KernelEnv } from "../config";
import { foundTenant } from "../organizations";
import { hashPassword } from "./password";

/**
 * 로컬 어댑터의 시드: 조직 둘과 계정 셋(12 · 12b). `npm run dev` 와 e2e 가 이 계정으로 바로 들어간다.
 *
 * | 계정 | 이메일 | 조직 |
 * |---|---|---|
 * | 나 | `me@playground.local` | Playground(소유자) · 이웃 조직(구성원) |
 * | 동료 | `colleague@playground.local` | Playground(구성원) |
 * | 이웃 | `neighbor@playground.local` | 이웃 조직(소유자) |
 *
 * ⚠ 동료는 12b 에 더했다. 같은 조직의 사람 둘이 있어야 비공개 채널 · 남의 DM · 남이 시작한 차례의 승인을 잴 수 있다. 소유자가 아니라서
 *    소유자가 모두 보는 규칙에 가리지 않는다.
 *
 * ⚠ **비밀번호는 로컬 개발용이고 모두 같다(`SEED_PASSWORD`).** 로컬 어댑터는 Vercel 에서 켜지지 않으므로(`auth.ts`) 이 계정으로 배포한
 *    창에 들어가는 길은 없다. 로그인 화면이 시드 계정을 단추로 보이는 것도 로컬 어댑터일 때뿐이다.
 * ⚠ 다시 세워도 있던 계정과 구성원을 덮지 않는다. 다만 조직의 이름과 시드 구성원의 역할은 시드대로 맞춘다.
 * ⚠ 조직은 소유자의 차례에 「조직 만들기」와 같은 함수(`foundTenant`: 조직 · 소유자 · 기본 환경)로 세운다(12c).
 */
export const NEIGHBOR_TENANT: Tenant = { id: "00000000-0000-4000-8000-000000000002", name: "이웃 조직" };

export const NEIGHBOR_USER: { readonly id: string; readonly name: string } = { id: "00000000-0000-4000-8000-000000000102", name: "이웃" };

export const COLLEAGUE_USER: { readonly id: string; readonly name: string } = { id: "00000000-0000-4000-8000-000000000103", name: "동료" };

export const SEED_PASSWORD = "playground";

export interface SeedAccount
{
    readonly userId: string;
    readonly email: string;
    readonly name: string;
    readonly memberships: ReadonlyArray<{ readonly tenant: Tenant; readonly role: MemberRole }>;
}

export const SEED_ACCOUNTS: ReadonlyArray<SeedAccount> = [
    { userId: LOCAL_USER.id, email: "me@playground.local", name: LOCAL_USER.name, memberships: [{ tenant: LOCAL_TENANT, role: "owner" }, { tenant: NEIGHBOR_TENANT, role: "member" }] },
    { userId: COLLEAGUE_USER.id, email: "colleague@playground.local", name: COLLEAGUE_USER.name, memberships: [{ tenant: LOCAL_TENANT, role: "member" }] },
    { userId: NEIGHBOR_USER.id, email: "neighbor@playground.local", name: NEIGHBOR_USER.name, memberships: [{ tenant: NEIGHBOR_TENANT, role: "owner" }] },
];

/** 시드의 조직 · 구성원 · 계정을 장부에 세운다. 서버가 뜰 때 로컬 어댑터면 한 번 부른다 */
export const seedLocalAuth = async (kernel: KernelEnv, now: Date = new Date()): Promise<void> =>
{
    const store = kernel.store;

    for (const account of SEED_ACCOUNTS)
    {
        for (const { tenant, role } of account.memberships)
        {
            if (role === "owner")
            {
                await foundTenant(kernel, tenant, { userId: account.userId, name: account.name }, now);
                continue;
            }

            await store.ensureTenant(tenant);
            await store.ensureMember(tenant.id, { userId: account.userId, role, name: account.name });
        }

        if (await store.findLocalAccount(account.email) === undefined)
        {
            await store.ensureLocalAccount({ userId: account.userId, email: account.email, name: account.name, passwordHash: await hashPassword(SEED_PASSWORD), createdAt: now.toISOString() });
        }
    }
};
