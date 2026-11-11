import { describe } from "vitest";

import { permissionRuleContract } from "./contract-permission-rules";
import { emptyLedger } from "./ledger";
import { memoryPermissionRules } from "./memory-permission-rules";

// 메모리 구현만 잰다. 포트를 `Store` 에 이으면 `storeContract` 가 메모리 · 파일 · Postgres 를 함께 잰다
describe("메모리 장부의 「항상 허용」 규칙", () =>
{
    permissionRuleContract(async () => memoryPermissionRules(emptyLedger(), () => undefined), crypto.randomUUID(), crypto.randomUUID());
});
