import { describe } from "vitest";

import { toggleContract } from "./contract-toggles";
import { emptyLedger } from "./ledger";
import { memoryToggles } from "./memory-toggles";

// 메모리 구현만 잰다. 포트를 `Store` 에 이으면 `storeContract` 가 메모리 · 파일 · Postgres 를 함께 잰다
describe("메모리 장부의 끈 커넥터 · 스킬", () =>
{
    toggleContract(async () => memoryToggles(emptyLedger(), () => undefined), crypto.randomUUID(), crypto.randomUUID());
});
