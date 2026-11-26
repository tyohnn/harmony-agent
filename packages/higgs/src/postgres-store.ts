import pg from "pg";

import type { HiggsCommit, HiggsEntry, HiggsStore } from "./store";

/**
 * Postgres 의 저장 포트(`higgs` 스키마, `20261126001000_higgs_schema.sql`).
 *
 * ⚠ 조각과 commit 은 `on conflict do nothing` 으로 넣는다. 이름이 곧 내용이라 이미 있으면 같은 것이다.
 * ⚠ 세션 하나에 commit 하나는 `commit.session` 의 고유 제약이 지킨다. 같은 이름의 다시 넣기와 가르려고 이름이 아닌 세션의 충돌만 `session_used` 로 본다.
 * ⚠ head 는 한 문장의 비교 후 교체로만 옮긴다.
 */
interface CommitRow
{
    id: string;
    drive: string;
    parents: Array<string>;
    files: Record<string, HiggsEntry>;
    author: string;
    on_behalf_of: string | null;
    message: string;
    session: string | null;
    created_at: Date;
}

const toCommit = (row: CommitRow): HiggsCommit => ({
    id: row.id,
    drive: row.drive,
    parents: row.parents,
    files: row.files,
    author: row.author,
    ...(row.on_behalf_of === null ? {} : { onBehalfOf: row.on_behalf_of }),
    message: row.message,
    ...(row.session === null ? {} : { session: row.session }),
    createdAt: row.created_at.toISOString(),
});

export interface PostgresHiggsStore extends HiggsStore
{
    close(): Promise<void>;
}

/** 이미 있는 풀을 함께 쓰거나(`pool`) 주소로 새 풀을 연다 */
export const postgresHiggsStore = (source: string | pg.Pool): PostgresHiggsStore =>
{
    const owned = typeof source === "string";
    const pool = typeof source === "string" ? new pg.Pool({ connectionString: source, max: 4 }) : source;

    return {
        putChunks: async (chunks) =>
        {
            if (chunks.length === 0)
            {
                return;
            }

            await pool.query(
                `insert into higgs.chunk (hash, bytes) select * from unnest($1::text[], $2::bytea[]) on conflict (hash) do nothing`,
                [chunks.map((chunk) => chunk.hash), chunks.map((chunk) => Buffer.from(chunk.bytes))],
            );
        },
        chunk: async (hash) =>
        {
            const rows = (await pool.query<{ bytes: Buffer }>(`select bytes from higgs.chunk where hash = $1`, [hash])).rows;

            return rows[0] === undefined ? undefined : new Uint8Array(rows[0].bytes);
        },
        putCommit: async (commit) =>
        {
            const inserted = await pool.query(
                `insert into higgs.commit (id, drive, parents, files, author, on_behalf_of, message, session, created_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                 on conflict (id) do nothing`,
                [commit.id, commit.drive, commit.parents, JSON.stringify(commit.files), commit.author, commit.onBehalfOf ?? null, commit.message, commit.session ?? null, commit.createdAt],
            ).then(() => true, (error: { code?: string; constraint?: string }) =>
            {
                if (error.code === "23505" && error.constraint === "commit_session_key")
                {
                    return false;
                }

                throw error;
            });

            return inserted ? "stored" : "session_used";
        },
        commit: async (id) =>
        {
            const rows = (await pool.query<CommitRow>(`select * from higgs.commit where id = $1`, [id])).rows;

            return rows[0] === undefined ? undefined : toCommit(rows[0]);
        },
        head: async (drive) =>
            (await pool.query<{ commit: string }>(`select commit from higgs.head where drive = $1`, [drive])).rows[0]?.commit,
        moveHead: async (drive, expected, next, at) =>
        {
            const result = expected === undefined
                ? await pool.query(`insert into higgs.head (drive, commit, updated_at) values ($1, $2, $3) on conflict (drive) do nothing`, [drive, next, at])
                : await pool.query(`update higgs.head set commit = $3, updated_at = $4 where drive = $1 and commit = $2`, [drive, expected, next, at]);

            return result.rowCount === 1;
        },
        reaches: async (of, ancestor) =>
        {
            const rows = (await pool.query<{ found: boolean }>(
                `with recursive up (id) as (
                     select $1::text
                     union
                     select unnest(c.parents) from higgs.commit c join up on c.id = up.id
                 )
                 select exists (select 1 from up where id = $2) as found`,
                [of, ancestor],
            )).rows;

            return rows[0]?.found === true;
        },
        close: async () =>
        {
            if (owned)
            {
                await pool.end();
            }
        },
    };
};
