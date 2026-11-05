import type pg from "pg";

/**
 * Postgres 장부의 질의 도구. 표의 묶음마다 나눈 파일(`postgres-*.ts`)이 같은 풀을 함께 쓴다.
 *
 * ⚠ 여러 표를 함께 바꾸는 연산은 `transaction` 안에서 하고, 지금 행을 `for update` 로 잡는다.
 * ⚠ 시각은 ISO 문자열로 받아 timestamptz 로 쓰고, 읽을 때 다시 ISO 문자열로 돌린다(`iso`).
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
