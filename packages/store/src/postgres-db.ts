import type pg from "pg";

import type { Actor } from "@os-playground/agents";

/**
 * Postgres DB 의 질의 도구. 표의 묶음마다 나눈 파일(`postgres-*.ts`)이 같은 풀을 함께 쓴다.
 *
 * ⚠ 여러 표를 함께 바꾸는 연산은 `transaction` 안에서 하고, 지금 행을 `for update` 로 잡는다.
 * ⚠ 시각은 ISO 문자열로 받아 timestamptz 로 쓰고, 읽을 때 다시 ISO 문자열로 실행한다(`iso`).
 */
export interface Database
{
    readonly rows: <R extends pg.QueryResultRow>(text: string, values?: ReadonlyArray<unknown>) => Promise<Array<R>>;
    readonly transaction: <T>(work: (client: pg.PoolClient) => Promise<T>) => Promise<T>;
}

export const iso = (date: Date): string => date.toISOString();

export const database = (pool: pg.Pool): Database => ({
    rows: async <R extends pg.QueryResultRow>(text: string, values: ReadonlyArray<unknown> = []): Promise<Array<R>> =>
        (await pool.query<R>(text, [...values])).rows,
    transaction: async <T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> =>
    {
        const client = await pool.connect();

        try
        {
            await client.query("begin");

            const result = await work(client);

            await client.query("commit");

            return result;
        }
        catch (error)
        {
            await client.query("rollback");
            throw error;
        }
        finally
        {
            client.release();
        }
    },
});

/** 사람이나 에이전트를 가리키는 두 칸(`user_id` · `agent_instance_id`). 둘 가운데 하나만 채운다 */
export interface ActorColumns
{
    user_id: string | null;
    agent_instance_id: string | null;
}

export const toActor = (row: ActorColumns): Actor =>
    row.user_id === null ? { type: "instance", instanceId: row.agent_instance_id ?? "" } : { type: "user", userId: row.user_id };

/** 질의에 넘길 두 칸의 값. `[user_id, agent_instance_id]` 턴이다 */
export const actorValues = (actor: Actor | null | undefined): readonly [string | null, string | null] =>
    actor === null || actor === undefined ? [null, null] : actor.type === "user" ? [actor.userId, null] : [null, actor.instanceId];

/** 그 테넌트의 사람이거나 그 테넌트가 고용한 에이전트인지 묻는 조건. `$1` 이 테넌트, 뒤의 둘이 사람 · 에이전트 번호다. 조직에서 뺀 사람(`removed_at`)은 조직 밖이다 */
export const IN_TENANT = (user: string, instance: string): string =>
    `((${user}::uuid is not null and exists (select 1 from os.member where tenant_id = $1 and user_id = ${user} and removed_at is null))
      or (${instance}::uuid is not null and exists (select 1 from os.agent_instance where tenant_id = $1 and id = ${instance})))`;

/** `json_build_object` 가 낸 시각 글(`2026-11-05T01:02:00+00:00`)을 ISO 문자열로 실행한다 */
export const isoText = (text: string): string => new Date(text).toISOString();
