import { harmonyConfig, upkeepDue, type MemberRole, type Tenant, type UpkeepStore } from "@os-playground/agents";

import { LOCAL_TENANT, LOCAL_USER, systemKernel, type KernelEnv } from "../config";
import { ensureDefaultProject } from "../default-projects";
import { foundTenant } from "../organizations";
import { hashPassword } from "./password";

/**
 * 로컬 어댑터의 시드: 조직 둘과 계정 셋(12 · 12b). `npm run dev` 와 e2e 가 이 계정으로 바로 들어간다.
 *
 * | 계정 | 이메일 | 조직 |
 * |---|---|---|
 * | 김지수 | `me@playground.local` | Playground(소유자) · 이웃 조직(구성원) |
 * | 이서연(동료) | `colleague@playground.local` | Playground(구성원) |
 * | 박민준(이웃) | `neighbor@playground.local` | 이웃 조직(소유자) |
 *
 * ⚠ 이름은 사람 이름처럼 짓는다(2026-11-06). 화면은 사람을 「{이름} 님」으로 호출하는데, 「나 님」 · 「동료 님」은 어색했다.
 *    이메일 · 사람 번호는 그대로라 이미 쌓인 DB 와 녹화는 번호로 같은 사람을 가리킨다.
 * ⚠ 동료는 12b 에 더했다. 같은 조직의 사람 둘이 있어야 비공개 채널 · 남의 DM · 남이 시작한 턴의 승인을 잴 수 있다. 소유자가 아니라서
 *    소유자가 모두 보는 규칙에 가리지 않는다.
 *
 * ⚠ **비밀번호는 로컬 개발용이고 모두 같다(`SEED_PASSWORD`).** 로컬 어댑터는 Vercel 에서 켜지지 않으므로(`auth.ts`) 이 계정으로 배포한
 *    창에 들어가는 길은 없다. 로그인 화면이 시드 계정을 단추로 보이는 것도 로컬 어댑터일 때뿐이다.
 * ⚠ 다시 세워도 있던 계정과 구성원을 덮지 않는다. 다만 조직의 이름, 시드 구성원의 역할과 이름, 시드 계정의 이름은 시드대로 맞춘다.
 *    옛 이름(「나」 · 「동료」 · 「이웃」)으로 시드된 로컬 DB 도 다음에 서버가 뜰 때 새 이름이 된다. 비밀번호는 덮지 않는다.
 * ⚠ 조직은 소유자의 턴에 「조직 만들기」와 같은 함수(`foundTenant`: 조직 · 소유자 · 기본 환경)로 세운다(12c).
 */
export const NEIGHBOR_TENANT: Tenant = { id: "00000000-0000-4000-8000-000000000002", name: "이웃 조직" };

export const NEIGHBOR_USER: { readonly id: string; readonly name: string } = { id: "00000000-0000-4000-8000-000000000102", name: "박민준" };

export const COLLEAGUE_USER: { readonly id: string; readonly name: string } = { id: "00000000-0000-4000-8000-000000000103", name: "이서연" };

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

/**
 * 혼자 시험하는 로컬 개발의 시드(2026-12-09): 김지수 하나와 Playground 하나. 개발 서버가 `LOCAL_SEED=solo` 로 뜨면 이것만 세운다.
 *
 * ⚠ 동료 · 이웃 계정과 이웃 조직은 세우지 않는다. 두 사람 · 두 조직 장면은 e2e 가 잰다(`LOCAL_SEED` 없이 뜨므로 계정 셋이 선다).
 * ⚠ 이미 선 계정 · 조직을 지우지 않는다. 계정 셋으로 시드된 로컬 DB 를 하나로 줄이려면 DB 를 다시 세운다(`scripts/db-docker.sh`).
 */
export const SOLO_SEED_ACCOUNTS: ReadonlyArray<SeedAccount> = [
    { userId: LOCAL_USER.id, email: "me@playground.local", name: LOCAL_USER.name, memberships: [{ tenant: LOCAL_TENANT, role: "owner" }] },
];

/** 혼자 쓰는 시드인가(`LOCAL_SEED=solo`). 창은 이것으로 데모 조직도 건너뛴다 */
export const soloSeed = (env: NodeJS.ProcessEnv = process.env): boolean => env.LOCAL_SEED === "solo";

/** 이 프로세스가 세울 시드 계정. 로그인 화면의 「{이름} 님으로 들어가기」도 이 목록이다 */
export const seedAccounts = (env: NodeJS.ProcessEnv = process.env): ReadonlyArray<SeedAccount> => soloSeed(env) ? SOLO_SEED_ACCOUNTS : SEED_ACCOUNTS;

/**
 * 시드가 이미 서 있는가(2026-11-24). 계정마다 이름이 시드대로이고, 소속마다 조직 이름 · 역할 · 구성원 이름이 시드대로이며, 시드의 조직에 맞출 것(하모니 ·
 * 기본 프로젝트)이 남지 않았으면 서 있다. 계정 · 소속은 사람마다 한 번, 맞출 것은 조직 모두 한 번 읽는다.
 *
 * ⚠ 서 있으면 서버가 뜰 때 다시 세우지 않는다. 다시 세우면 늦은 DB(1.2초 지연)에서 65번 오가며 첫 요청이 1분 넘게 밀렸다(`docs/findings.md` 2026-11-24).
 *    기본 환경은 처음 필요할 때 서므로(`personalDefaultEnvironment`) 여기서 보지 않는다.
 * ⚠ **이 판정은 `SEED_ACCOUNTS` · `seedLocalAuth` 가 세우는 것과 짝이다.** 시드에 칸(계정 · 소속 · 조직의 값)이나 세우는 것(새 표의 줄)을 더하면 여기서도
 *    그것이 서 있는지 본다. 보지 않으면 이미 시드가 선 DB 에서는 더한 것이 다시 서지 않는다.
 */
const seedInPlace = async (kernel: KernelEnv, upkeepStore: UpkeepStore, seeds: ReadonlyArray<SeedAccount>): Promise<boolean> =>
{
    const store = kernel.store;
    const system = harmonyConfig().system ?? "";
    const accounts = await Promise.all(seeds.map(async (account) =>
    {
        const [found, memberships] = await Promise.all([store.findLocalAccount(account.email), store.listMemberships(account.userId)]);

        return found?.userId === account.userId
            && found.name === account.name
            && account.memberships.every(({ tenant, role }) =>
                memberships.some((each) => each.tenantId === tenant.id && each.tenantName === tenant.name && each.role === role && each.name === account.name));
    }));
    const seedTenants = new Set(seeds.flatMap((account) => account.memberships.map(({ tenant }) => tenant.id)));
    const upkeep = (await upkeepStore.listTenantUpkeep()).filter((row) => seedTenants.has(row.tenantId));

    return accounts.every(Boolean) && upkeep.length === seedTenants.size && upkeep.every((row) => !upkeepDue(row, system));
};

/**
 * 시드의 조직 · 구성원 · 계정을 DB 에 세운다. 서버가 뜰 때 로컬 어댑터면 한 번 호출한다. 맞추기 재료의 포트(`upkeep`)로 보아 이미 서 있으면 아무것도 쓰지 않는다.
 * 세울 계정은 부르는 쪽이 고른다(`seedAccounts`, 기본은 계정 셋)
 */
export const seedLocalAuth = async (kernel: KernelEnv, upkeep: UpkeepStore, now: Date = new Date(), seeds: ReadonlyArray<SeedAccount> = SEED_ACCOUNTS): Promise<void> =>
{
    const store = kernel.store;

    if (await seedInPlace(kernel, upkeep, seeds))
    {
        return;
    }

    for (const account of seeds)
    {
        for (const { tenant, role } of account.memberships)
        {
            if (role === "owner")
            {
                await foundTenant(kernel, tenant, { userId: account.userId, name: account.name }, now);
                continue;
            }

            await store.ensureTenant(tenant, now.toISOString());
            await store.ensureMember(tenant.id, { userId: account.userId, role, name: account.name }, now.toISOString());
            await ensureDefaultProject(systemKernel(tenant.id, "script", kernel), account.userId, now);
        }

        const found = await store.findLocalAccount(account.email);

        if (found === undefined)
        {
            await store.ensureLocalAccount({ userId: account.userId, email: account.email, name: account.name, passwordHash: await hashPassword(SEED_PASSWORD), createdAt: now.toISOString() });
        }
        else if (found.userId === account.userId && found.name !== account.name)
        {
            await store.renameLocalAccount(account.email, account.name);
        }
    }
};
