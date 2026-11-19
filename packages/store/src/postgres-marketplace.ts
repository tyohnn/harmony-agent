import { connectorKey, readConnectorAuth, type Connector, type ConnectorScan, type ConnectorStatus, type Publisher, type UrlVariable } from "@os-playground/apps";
import type { MarketplaceStore } from "@os-playground/agents";

import { postgresAppEvals } from "./postgres-app-evals";
import { postgresAppStore } from "./postgres-app-store";
import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 앱 스토어 표(7c). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 전역 표라 tenant_id 로 좁히지 않는다. 누가 고칠 수 있는지는 커널이 판정한다.
 * ⚠ 유일 제약(사람 하나에 프로필 하나 · url_key · slug)에 걸리면 던지지 않고 메모리 DB 와 같은 이유로 답한다. 제약의 이름으로 이유를 선택한다.
 */
interface PublisherRow
{
    id: string;
    user_id: string;
    display_name: string;
    website: string | null;
    support_email: string | null;
    verified: boolean;
    created_at: Date;
    updated_at: Date;
}

interface ConnectorRow
{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    url: string;
    variables: ReadonlyArray<UrlVariable> | null;
    owner_kind: "platform" | "publisher";
    owner_publisher_id: string | null;
    /** 2026-11-18 전의 줄은 API 키 인증을 들 수 있어 읽을 때 `readConnectorAuth` 로 지금 모양으로 옮긴다 */
    auth: unknown;
    category: string | null;
    docs_url: string | null;
    logo: string | null;
    status: ConnectorStatus;
    verified_at: Date | null;
    challenge_base: string | null;
    created_at: Date;
    updated_at: Date;
}

interface ScanRow
{
    connector_id: string;
    at: Date;
    body: Omit<ConnectorScan, "connectorId" | "at">;
}

const toPublisher = (row: PublisherRow): Publisher => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    ...(row.website === null ? {} : { website: row.website }),
    ...(row.support_email === null ? {} : { supportEmail: row.support_email }),
    verified: row.verified,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

const toConnector = (row: ConnectorRow): Connector => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    ...(row.description === null ? {} : { description: row.description }),
    url: row.url,
    ...(row.variables === null ? {} : { variables: row.variables }),
    owner: row.owner_kind === "platform" ? { kind: "platform" } : { kind: "publisher", publisherId: row.owner_publisher_id ?? "" },
    auth: readConnectorAuth(row.auth),
    ...(row.category === null ? {} : { category: row.category }),
    ...(row.docs_url === null ? {} : { docsUrl: row.docs_url }),
    ...(row.logo === null ? {} : { logo: row.logo }),
    status: row.status,
    ...(row.verified_at === null ? {} : { verifiedAt: iso(row.verified_at) }),
    ...(row.challenge_base === null ? {} : { challengeBase: row.challenge_base }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

const toScan = (row: ScanRow): ConnectorScan => ({ connectorId: row.connector_id, at: iso(row.at), ...row.body });

/** 유일 제약에 걸린 오류면 그 제약의 이름, 아니면 `undefined` 다 */
const uniqueViolation = (error: unknown): string | undefined =>
    typeof error === "object" && error !== null && "code" in error && error.code === "23505" && "constraint" in error && typeof error.constraint === "string" ? error.constraint : undefined;

const foreignKeyViolation = (error: unknown): boolean => typeof error === "object" && error !== null && "code" in error && error.code === "23503";

const postgresConnectors = ({ rows }: Database): Omit<MarketplaceStore, keyof ReturnType<typeof postgresAppStore> | keyof ReturnType<typeof postgresAppEvals>> => ({
    savePublisher: async (publisher) =>
    {
        try
        {
            const [row] = await rows<PublisherRow>(
                `insert into os.publisher (id, user_id, display_name, website, support_email, created_at, updated_at)
                 values ($1, $2, $3, $4, $5, $6, $6)
                 on conflict (id) do update set user_id = excluded.user_id, display_name = excluded.display_name, website = excluded.website,
                     support_email = excluded.support_email, updated_at = excluded.updated_at
                 returning *`,
                [publisher.id, publisher.userId, publisher.displayName, publisher.website ?? null, publisher.supportEmail ?? null, publisher.now],
            );

            if (row === undefined)
            {
                throw new Error("개발자 프로필을 적지 못했어요.");
            }

            return { ok: true, publisher: toPublisher(row) };
        }
        catch (error)
        {
            if (uniqueViolation(error) === "publisher_user_id_key")
            {
                return { ok: false, reason: "user-taken" };
            }

            throw error;
        }
    },
    getPublisher: async (id) =>
    {
        const [row] = await rows<PublisherRow>("select * from os.publisher where id = $1", [id]);

        return row === undefined ? undefined : toPublisher(row);
    },
    publisherOfUser: async (userId) =>
    {
        const [row] = await rows<PublisherRow>("select * from os.publisher where user_id = $1", [userId]);

        return row === undefined ? undefined : toPublisher(row);
    },

    saveConnector: async (connector) =>
    {
        const key = connectorKey(connector.url);

        if (key === undefined)
        {
            return { ok: false, reason: "invalid-url" };
        }

        try
        {
            const [row] = await rows<ConnectorRow>(
                `insert into os.connector (id, slug, name, description, url, url_key, variables, owner_kind, owner_publisher_id, auth, category, docs_url, logo, status, verified_at, challenge_base, created_at, updated_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $17, $16, $16)
                 on conflict (id) do update set slug = excluded.slug, name = excluded.name, description = excluded.description, url = excluded.url,
                     url_key = excluded.url_key, variables = excluded.variables, owner_kind = excluded.owner_kind, owner_publisher_id = excluded.owner_publisher_id,
                     auth = excluded.auth, category = excluded.category, docs_url = excluded.docs_url, logo = excluded.logo, status = excluded.status, verified_at = excluded.verified_at,
                     challenge_base = excluded.challenge_base, updated_at = excluded.updated_at
                 returning *`,
                [
                    connector.id,
                    connector.slug,
                    connector.name,
                    connector.description ?? null,
                    connector.url,
                    key,
                    connector.variables === undefined ? null : JSON.stringify(connector.variables),
                    connector.owner.kind,
                    connector.owner.kind === "publisher" ? connector.owner.publisherId : null,
                    JSON.stringify(connector.auth),
                    connector.category ?? null,
                    connector.docsUrl ?? null,
                    connector.logo ?? null,
                    connector.status,
                    connector.verifiedAt ?? null,
                    connector.now,
                    connector.challengeBase ?? null,
                ],
            );

            if (row === undefined)
            {
                throw new Error("커넥터를 적지 못했어요.");
            }

            return { ok: true, connector: toConnector(row) };
        }
        catch (error)
        {
            const constraint = uniqueViolation(error);

            if (constraint === "connector_url_key_key")
            {
                return { ok: false, reason: "url-taken" };
            }

            if (constraint === "connector_slug_key")
            {
                return { ok: false, reason: "slug-taken" };
            }

            throw error;
        }
    },
    getConnector: async (id) =>
    {
        const [row] = await rows<ConnectorRow>("select * from os.connector where id = $1", [id]);

        return row === undefined ? undefined : toConnector(row);
    },
    connectorBySlug: async (slug) =>
    {
        const [row] = await rows<ConnectorRow>("select * from os.connector where slug = $1", [slug]);

        return row === undefined ? undefined : toConnector(row);
    },
    connectorByUrl: async (url) =>
    {
        const key = connectorKey(url);
        const [row] = key === undefined ? [] : await rows<ConnectorRow>("select * from os.connector where url_key = $1", [key]);

        return row === undefined ? undefined : toConnector(row);
    },
    listConnectors: async (filter = {}) =>
    {
        const owner = filter.owner;
        const found = owner === undefined
            ? await rows<ConnectorRow>("select * from os.connector order by slug collate \"C\"")
            : owner.kind === "platform"
                ? await rows<ConnectorRow>("select * from os.connector where owner_kind = 'platform' order by slug collate \"C\"")
                : await rows<ConnectorRow>("select * from os.connector where owner_publisher_id = $1 order by slug collate \"C\"", [owner.publisherId]);

        return found.map(toConnector);
    },
    deleteConnector: async (id) => (await rows<{ id: string }>("delete from os.connector where id = $1 returning id", [id])).length > 0,

    addConnectorScan: async (scan) =>
    {
        const { connectorId, at, ...body } = scan;

        try
        {
            const [row] = await rows<ScanRow>("insert into os.connector_scan (connector_id, at, body) values ($1, $2, $3) returning connector_id, at, body", [connectorId, at, JSON.stringify(body)]);

            return row === undefined ? undefined : toScan(row);
        }
        catch (error)
        {
            if (foreignKeyViolation(error))
            {
                return undefined;
            }

            throw error;
        }
    },
    latestConnectorScan: async (connectorId) =>
    {
        const [row] = await rows<ScanRow>("select connector_id, at, body from os.connector_scan where connector_id = $1 order by at desc, seq desc limit 1", [connectorId]);

        return row === undefined ? undefined : toScan(row);
    },
});

export const postgresMarketplace = (db: Database): MarketplaceStore => ({
    ...postgresConnectors(db),
    ...postgresAppStore(db),
    ...postgresAppEvals(db),
});
