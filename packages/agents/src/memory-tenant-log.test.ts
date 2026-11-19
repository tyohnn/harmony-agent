import { describe } from "vitest";

import { tenantLogContract } from "./contract-tenant-log";
import { emptyLedger } from "./ledger";
import { memoryTenantLog } from "./memory-tenant-log";

// 메모리 구현만 잰다. 포트를 `Store` 에 이으면 `storeContract` 가 메모리 · 파일 · Postgres 를 함께 잰다
describe("메모리 DB 의 이벤트 로그", () =>
{
    tenantLogContract(async () => memoryTenantLog(emptyLedger(), () => undefined), crypto.randomUUID(), crypto.randomUUID());
});
