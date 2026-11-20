import { describe } from "vitest";

import { taskContract } from "./contract-task";
import { emptyLedger } from "./ledger";
import { memoryStore } from "./memory-store";
import { memoryTasks } from "./memory-tasks";

/**
 * 작업의 계약을 메모리 구현으로 잰다. ⚠ Store 에 잇기 전까지만 둔다. 이은 뒤에는 `storeContract` 가 메모리 · 파일 · Postgres 로 함께 잰다.
 */
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

describe("작업의 계약 · 메모리", () =>
{
    taskContract(async () =>
    {
        const state = emptyLedger();
        const store = { ...memoryStore(state), ...memoryTasks(state, () => undefined) };

        await store.ensureTenant({ id: A, name: "가" });
        await store.ensureTenant({ id: B, name: "나" });

        return store;
    }, A, B);
});
