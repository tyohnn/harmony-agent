import { describe, expect, it } from "vitest";

import { defaultEnvironmentDraft, type Environment } from "./environment";
import { withOwnedEnvironments } from "./environment-legacy";
import { emptyLedger } from "./ledger";

const row = (id: string, createdBy?: string): Omit<Environment, "createdBy"> & { readonly createdBy?: string } => ({
    ...defaultEnvironmentDraft(),
    id,
    tenantId: "t1",
    hosting: "cloud",
    metadata: {},
    secrets: { env_vars: [], network: [] },
    isDefault: createdBy === undefined,
    createdAt: "2026-11-05T00:00:00.000Z",
    updatedAt: "2026-11-05T00:00:00.000Z",
    ...(createdBy === undefined ? {} : { createdBy }),
});

describe("주인 없는 환경 줄", () =>
{
    it("파일 DB 를 열 때 주인 없는 환경(옛 조직 기본 환경)과 그 비밀을 걷고, 그 환경을 가리키던 고용한 에이전트 · 세션의 환경 칸을 비운다. 두 번 해도 같다", () =>
    {
        const ledger = emptyLedger();
        const instance = { id: "d1", tenantId: "t1", agentId: "a1", name: "비서", home: "/h", memoryStoreId: "m1", hiredAt: "2026-11-05T00:00:00.000Z", status: "active", hookTarget: "new_session" } as const;
        const cleaned = withOwnedEnvironments({
            environments: { old: row("old"), mine: row("mine", "u1") },
            environmentSecrets: { old: { env_vars: [{ name: "K", sealed: "v1.x" }], network: [] }, mine: { env_vars: [], network: [] } },
            agentInstances: { d1: { ...instance, environmentId: "old" }, d2: { ...instance, id: "d2", environmentId: "mine" } },
            sessions: ledger.sessions,
        });

        expect(Object.keys(cleaned.environments)).toEqual(["mine"]);
        expect(Object.keys(cleaned.environmentSecrets)).toEqual(["mine"]);
        expect(cleaned.agentInstances["d1"]?.environmentId).toBeUndefined();
        expect(cleaned.agentInstances["d2"]?.environmentId).toBe("mine");
        expect(withOwnedEnvironments(cleaned)).toEqual(cleaned);
    });
});
