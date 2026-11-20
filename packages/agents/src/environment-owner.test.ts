import { describe, expect, it } from "vitest";

import { defaultEnvironmentDraft } from "./environment";
import { newDefaultEnvironment, ownsEnvironment } from "./environment-owner";
import { memoryStore } from "./memory-store";

/**
 * 환경은 사람의 것이다(2026-11-19, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md` 「환경도 사람의 것」).
 */
describe("환경의 주인", () =>
{
    it("환경은 만든 사람의 것이라 그 사람만 설정 · 컴퓨터 · 비밀을 바꾸고 보관하고 지운다. 조직 소유자도 남의 환경은 바꾸지 못한다", () =>
    {
        const mine = { createdBy: "u1" };
        const orgOwner = { userId: "u2", role: "owner" };
        const colleague = { userId: "u3", role: "member" };

        expect(ownsEnvironment({ userId: "u1" }, mine)).toBe(true);
        expect(ownsEnvironment(orgOwner, mine)).toBe(false);
        expect(ownsEnvironment(colleague, mine)).toBe(false);
        expect(ownsEnvironment(undefined, mine)).toBe(false);
    });

    it("기본 환경은 사람마다 하나이고, 처음 필요할 때 그 사람의 것으로 선다", async () =>
    {
        const store = memoryStore();
        const tenant = "t1";
        const now = "2026-11-19T00:00:00.000Z";

        expect(newDefaultEnvironment("u1", "e1", now)).toEqual({ ...defaultEnvironmentDraft(), id: "e1", now, createdBy: "u1" });
        expect(await store.defaultEnvironment(tenant, "u1")).toBeUndefined();

        const first = await store.ensureDefaultEnvironment(tenant, newDefaultEnvironment("u1", "e1", now));
        const again = await store.ensureDefaultEnvironment(tenant, newDefaultEnvironment("u1", "e2", now));
        const other = await store.ensureDefaultEnvironment(tenant, newDefaultEnvironment("u2", "e3", now));

        expect(first).toMatchObject({ id: "e1", createdBy: "u1", isDefault: true });
        expect(again.id).toBe("e1");
        expect(other).toMatchObject({ id: "e3", createdBy: "u2", isDefault: true });
        expect((await store.listEnvironments(tenant, "u1")).map((row) => row.id)).toEqual(["e1"]);
    });
});
