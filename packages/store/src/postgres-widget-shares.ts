import { readSnapshot } from "@os-playground/apps";
import { WIDGET_SHARE_LIST_MAX, type WidgetShare, type WidgetShareStore } from "@os-playground/agents";

import type pg from "pg";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 화면 공유(`os.widget_share`, `20261110001000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 공개 링크의 해시로 찾는 길(`findWidgetShareByPublicHash`)만 조직을 묻지 않고, 찾은 행의 조직을 함께 돌려준다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기와 커널이 정한다.
 * ⚠ 세션에 외래 키가 없어서 두기 전에 그 조직의 세션인지 묻는다. 세션을 삭제해도 공유는 남는다.
 * ⚠ 조직의 공유 설정(`os.widget_share_policy`, `20261111002000`)은 줄이 없으면 공개 링크를 허용한다. 막을 때는 같은 트랜잭션에서 그 조직의 공개 해시를 모두 없앤다.
 *    켜기와 막기는 조직마다의 트랜잭션 자문 잠금(`lockPolicy`)으로 줄을 세운다. 켜기는 잠금을 잡은 뒤 설정을 다시 읽어 막는 사이에 켠 링크가 남지 않는다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다. 복사본의 모양이 틀린 행은 돌려주지 않는다.
 */
interface ShareRow
{
    id: string;
    session_id: string;
    tool_use_id: string;
    created_by: string;
    created_at: Date;
    updated_at: Date;
    public_since: Date | null;
    snapshot: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 같은 해시를 두 요청이 함께 쓰면 고유 제약(`widget_share_public_hash`)이 던진다. 두지 않은 것으로 답한다 */
const hashTaken = (error: unknown): boolean => typeof error === "object" && error !== null && "code" in error && error.code === "23505";

interface PolicyRow
{
    public_links: boolean;
    updated_by: string;
    updated_at: Date;
}

const toPolicy = (row: PolicyRow) => ({ publicLinks: row.public_links, updatedBy: row.updated_by, updatedAt: iso(row.updated_at) });

/** 조직 하나의 공개 링크 켜기 · 막기를 줄 세우는 트랜잭션 자문 잠금. 트랜잭션이 끝나면 풀린다 */
const lockPolicy = async (client: pg.PoolClient, tenantId: string): Promise<void> =>
{
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`widget_share_policy:${tenantId}`]);
};

const uuids = (...values: ReadonlyArray<string>): boolean => values.every((value) => UUID.test(value));

/** DB 의 jsonb 는 도메인의 Schema 로 다시 읽는다(`readSnapshot`). 모양이 틀린 행은 돌려주지 않는다 */
const toShare = (row: ShareRow): WidgetShare | undefined =>
{
    const snapshot = readSnapshot(row.snapshot);

    return snapshot === undefined
        ? undefined
        : {
            id: row.id,
            sessionId: row.session_id,
            toolUseId: row.tool_use_id,
            createdBy: row.created_by,
            createdAt: iso(row.created_at),
            updatedAt: iso(row.updated_at),
            ...(row.public_since === null ? {} : { publicSince: iso(row.public_since) }),
            snapshot,
        };
};

export const postgresWidgetShares = ({ rows, transaction }: Database): WidgetShareStore => ({
    saveWidgetShare: async (tenantId, input) =>
    {
        if (!uuids(input.id, input.sessionId, input.createdBy))
        {
            return undefined;
        }

        const [saved] = await rows<ShareRow>(
            `insert into os.widget_share (id, tenant_id, session_id, tool_use_id, app_id, created_by, created_at, updated_at, snapshot)
             select $1, $2, $3, $4, $5, $6, $7, $7, $8
             where exists (select 1 from os.session where id = $3 and tenant_id = $2)
             on conflict (tenant_id, session_id, tool_use_id, created_by) do update set snapshot = excluded.snapshot, updated_at = excluded.updated_at, app_id = excluded.app_id
             returning *`,
            [input.id, tenantId, input.sessionId, input.toolUseId, input.snapshot.appId, input.createdBy, input.now, JSON.stringify(input.snapshot)],
        );

        return saved === undefined ? undefined : toShare(saved);
    },
    getWidgetShare: async (tenantId, shareId) =>
    {
        if (!uuids(shareId))
        {
            return undefined;
        }

        const [found] = await rows<ShareRow>("select * from os.widget_share where tenant_id = $1 and id = $2", [tenantId, shareId]);

        return found === undefined ? undefined : toShare(found);
    },
    findWidgetShare: async (tenantId, key) =>
    {
        if (!uuids(key.sessionId, key.createdBy))
        {
            return undefined;
        }

        const [found] = await rows<ShareRow>(
            "select * from os.widget_share where tenant_id = $1 and session_id = $2 and tool_use_id = $3 and created_by = $4",
            [tenantId, key.sessionId, key.toolUseId, key.createdBy],
        );

        return found === undefined ? undefined : toShare(found);
    },
    listWidgetShares: async (tenantId) =>
    {
        const found = await rows<ShareRow>("select * from os.widget_share where tenant_id = $1 order by updated_at desc, id limit $2", [tenantId, WIDGET_SHARE_LIST_MAX]);

        return found.map(toShare).filter((share): share is WidgetShare => share !== undefined);
    },
    deleteWidgetShare: async (tenantId, shareId) =>
    {
        if (!uuids(shareId))
        {
            return false;
        }

        return (await rows<{ id: string }>("delete from os.widget_share where tenant_id = $1 and id = $2 returning id", [tenantId, shareId])).length > 0;
    },
    setWidgetSharePublic: async (tenantId, shareId, tokenHash, now) =>
    {
        if (!uuids(shareId) || tokenHash === "")
        {
            return undefined;
        }

        // ⚠ 이미 다른 공유가 쓰는 해시면 그 행을 건드리지 않고 undefined 로 답한다. 동시에 같은 해시를 쓰면 고유 제약이 막고 같은 답이다
        // ⚠ 켤 때는 조직의 잠금을 잡고 설정을 같은 문장에서 다시 본다. 막혔으면 켜지 않고 undefined 다
        const saved = await transaction(async (client) =>
        {
            if (tokenHash !== null)
            {
                await lockPolicy(client, tenantId);
            }

            const { rows: [row] } = await client.query<ShareRow>(
                `update os.widget_share set public_token_hash = $3, public_since = case when $3::text is null then null else $4::timestamptz end
                 where tenant_id = $1 and id = $2
                   and ($3::text is null or not exists (select 1 from os.widget_share other where other.public_token_hash = $3 and other.id <> $2))
                   and ($3::text is null or not exists (select 1 from os.widget_share_policy policy where policy.tenant_id = $1 and not policy.public_links))
                 returning *`,
                [tenantId, shareId, tokenHash, now],
            );

            return row;
        }).catch((error: unknown) =>
        {
            if (hashTaken(error))
            {
                return undefined;
            }

            throw error;
        });

        return saved === undefined ? undefined : toShare(saved);
    },
    findWidgetShareByPublicHash: async (tokenHash) =>
    {
        if (tokenHash === "")
        {
            return undefined;
        }

        const [found] = await rows<ShareRow & { tenant_id: string }>("select * from os.widget_share where public_token_hash = $1", [tokenHash]);
        const share = found === undefined ? undefined : toShare(found);

        return found === undefined || share === undefined ? undefined : { tenantId: found.tenant_id, share };
    },
    getSharePolicy: async (tenantId) =>
    {
        const [found] = await rows<PolicyRow>("select public_links, updated_by, updated_at from os.widget_share_policy where tenant_id = $1", [tenantId]);

        return found === undefined ? { publicLinks: true } : toPolicy(found);
    },
    setSharePolicy: async (tenantId, { publicLinks, updatedBy, now }) =>
        transaction(async (client) =>
        {
            await lockPolicy(client, tenantId);

            const { rows: [saved] } = await client.query<PolicyRow>(
                `insert into os.widget_share_policy (tenant_id, public_links, updated_by, updated_at) values ($1, $2, $3, $4)
                 on conflict (tenant_id) do update set public_links = excluded.public_links, updated_by = excluded.updated_by, updated_at = excluded.updated_at
                 returning public_links, updated_by, updated_at`,
                [tenantId, publicLinks, updatedBy, now],
            );

            if (!publicLinks)
            {
                await client.query("update os.widget_share set public_token_hash = null, public_since = null where tenant_id = $1 and public_token_hash is not null", [tenantId]);
            }

            return saved === undefined ? { publicLinks } : toPolicy(saved);
        }),
});
