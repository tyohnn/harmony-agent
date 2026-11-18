import type { LocalAccount, Membership, Store, Tenant } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

export type IdentityLedger = Pick<Store, "listTenants" | "listMemberships" | "locateTenant" | "ensureLocalAccount" | "findLocalAccount" | "renameLocalAccount" | "findLocalAccountByUser">;

/**
 * Postgres DB 의 조직을 가리지 않는 읽기(12단계): 조직 모두 · 사람의 소속 · 줄의 조직 · 로컬 계정(`os.local_account`).
 *
 * ⚠ 이 파일의 질의만 `tenant_id` 로 좁히지 않는다. 관문과 사람 없이 실행되는 길이 조직을 찾을 때만 쓴다.
 * ⚠ 목록은 조직 번호 차례다. 메모리 DB 와 같다.
 */
interface MembershipRow
{
    tenant_id: string;
    tenant_name: string;
    user_id: string;
    role: Membership["role"];
    name: string | null;
}

interface AccountRow
{
    user_id: string;
    email: string;
    name: string;
    password_hash: string;
    created_at: Date;
}

const toMembership = (row: MembershipRow): Membership =>
    ({ tenantId: row.tenant_id, tenantName: row.tenant_name, userId: row.user_id, role: row.role, ...(row.name === null ? {} : { name: row.name }) });

const toAccount = (row: AccountRow): LocalAccount => ({ userId: row.user_id, email: row.email, name: row.name, passwordHash: row.password_hash, createdAt: iso(row.created_at) });

const LOCATE: Readonly<Record<"deployment" | "app_subscription" | "project_trigger", string>> = {
    deployment: "select tenant_id from os.agent_instance where id = $1",
    app_subscription: "select tenant_id from os.app_subscription where id = $1",
    project_trigger: "select tenant_id from os.project_trigger where id = $1",
};

// ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 사람의 쿠키 없이 들어온 주소의 번호이므로 묻기 전에 걸러 없는 것으로 답한다
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const postgresIdentity = ({ rows }: Database): IdentityLedger => ({
    listTenants: async () => (await rows<Tenant>("select id, name from os.tenant order by id")).map((row) => ({ id: row.id, name: row.name })),
    listMemberships: async (userId) =>
        UUID.test(userId)
            ? (await rows<MembershipRow>(
                `select m.tenant_id, t.name as tenant_name, m.user_id, m.role, m.name
                 from os.member m join os.tenant t on t.id = m.tenant_id where m.user_id = $1 and m.removed_at is null order by m.tenant_id`,
                [userId],
            )).map(toMembership)
            : [],
    locateTenant: async (row) =>
    {
        if (!UUID.test(row.id))
        {
            return undefined;
        }

        const [found] = await rows<{ tenant_id: string }>(LOCATE[row.kind], [row.id]);

        return found?.tenant_id;
    },
    // ⚠ 충돌 대상을 적지 않는다. 서버 둘이 같은 시드를 동시에 세우면 이메일이 아니라 기본 키(user_id)에서 먼저 부딪혀 오류가 난다
    ensureLocalAccount: async (account) =>
    {
        await rows(
            `insert into os.local_account (user_id, email, name, password_hash, created_at) values ($1, $2, $3, $4, $5)
             on conflict do nothing`,
            [account.userId, account.email, account.name, account.passwordHash, account.createdAt],
        );

        const [row] = await rows<AccountRow>("select * from os.local_account where email = $1", [account.email]);

        return row === undefined ? account : toAccount(row);
    },
    findLocalAccount: async (email) =>
    {
        const [row] = await rows<AccountRow>("select * from os.local_account where email = $1", [email]);

        return row === undefined ? undefined : toAccount(row);
    },
    renameLocalAccount: async (email, name) =>
    {
        const [row] = await rows<AccountRow>("update os.local_account set name = $2 where email = $1 returning *", [email, name]);

        return row === undefined ? undefined : toAccount(row);
    },
    findLocalAccountByUser: async (userId) =>
    {
        if (!UUID.test(userId))
        {
            return undefined;
        }

        const [row] = await rows<AccountRow>("select * from os.local_account where user_id = $1", [userId]);

        return row === undefined ? undefined : toAccount(row);
    },
});
