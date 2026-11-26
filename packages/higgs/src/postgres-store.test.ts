import { afterAll, describe } from "vitest";

import { higgsStoreContract } from "./contract";
import { postgresHiggsStore, type PostgresHiggsStore } from "./postgres-store";

/** 통합 층. `DATABASE_URL` 이 있을 때만 돈다(`scripts/db-local.sh`). 장면마다 드라이브 이름이 새로워 표를 비우지 않는다 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresHiggsStore> = [];

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

describe.skipIf(url === undefined)("Postgres", () =>
{
    higgsStoreContract("Postgres", () =>
    {
        const store = postgresHiggsStore(url ?? "");

        opened.push(store);

        return store;
    });
});
