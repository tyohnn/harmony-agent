import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 드라이브 링크의 「항상 이 앱으로 열기」(2026-11-06). `storeContract` 가 같은 그룹 안에서 호출한다.
 *
 * ⚠ DB 는 그 조직의 사람인지만 지킨다. 어느 앱이 그 주소를 열 수 있는지는 도메인의 `linkOpenersFor` · `chooseOpener` 가 열 때마다 판정한다.
 */
const id = (): string => crypto.randomUUID();

export const linkPreferenceContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("기억한 앱은 조직 · 사람 · 호스트마다 한 줄이고, 다시 선택하면 처음 적은 때는 두고 앱과 고친 때를 바꾼다", async () =>
    {
        const store = await ready();
        const person = id();

        await store.ensureMember(A, { userId: person, role: "member", name: "지수" });

        const first = await store.saveLinkPreference(A, { userId: person, key: "www.notion.so", appId: "notion", now: "2026-11-06T01:00:00.000Z" });

        expect(first).toEqual({ tenantId: A, userId: person, key: "www.notion.so", appId: "notion", createdAt: "2026-11-06T01:00:00.000Z", updatedAt: "2026-11-06T01:00:00.000Z" });

        const again = await store.saveLinkPreference(A, { userId: person, key: "www.notion.so", appId: "board", now: "2026-11-06T02:00:00.000Z" });

        expect(again).toEqual({ tenantId: A, userId: person, key: "www.notion.so", appId: "board", createdAt: "2026-11-06T01:00:00.000Z", updatedAt: "2026-11-06T02:00:00.000Z" });
        expect(await store.getLinkPreference(A, person, "www.notion.so")).toEqual(again);
        expect(await store.getLinkPreference(A, person, "docs.example.com")).toBeUndefined();
    });

    it("같은 호스트라도 사람마다 따로 기억하고, 삭제한 줄은 다시 읽히지 않는다", async () =>
    {
        const store = await ready();
        const me = id();
        const colleague = id();

        await store.ensureMember(A, { userId: me, role: "member", name: "지수" });
        await store.ensureMember(A, { userId: colleague, role: "member", name: "서연" });
        await store.saveLinkPreference(A, { userId: me, key: "www.notion.so", appId: "notion", now: "2026-11-06T01:00:00.000Z" });
        await store.saveLinkPreference(A, { userId: colleague, key: "www.notion.so", appId: "board", now: "2026-11-06T01:00:00.000Z" });

        expect((await store.getLinkPreference(A, me, "www.notion.so"))?.appId).toBe("notion");
        expect((await store.getLinkPreference(A, colleague, "www.notion.so"))?.appId).toBe("board");
        expect(await store.deleteLinkPreference(A, me, "www.notion.so")).toBe(true);
        expect(await store.deleteLinkPreference(A, me, "www.notion.so")).toBe(false);
        expect(await store.getLinkPreference(A, me, "www.notion.so")).toBeUndefined();
        expect((await store.getLinkPreference(A, colleague, "www.notion.so"))?.appId).toBe("board");
    });

    it("사람의 기억을 처음 적은 차례로 나열하고, 다른 사람과 다른 조직의 줄은 담지 않으며, 삭제한 줄은 빠진다", async () =>
    {
        const store = await ready();
        const me = id();
        const colleague = id();

        await store.ensureMember(A, { userId: me, role: "member", name: "지수" });
        await store.ensureMember(A, { userId: colleague, role: "member", name: "서연" });
        await store.saveLinkPreference(A, { userId: me, key: "type/application/pdf", appId: "pdf", now: "2026-11-06T02:00:00.000Z" });
        await store.saveLinkPreference(A, { userId: me, key: "www.notion.so", appId: "notion", now: "2026-11-06T01:00:00.000Z" });
        await store.saveLinkPreference(A, { userId: colleague, key: "www.notion.so", appId: "board", now: "2026-11-06T01:00:00.000Z" });
        await store.saveLinkPreference(A, { userId: me, key: "www.notion.so", appId: "board", now: "2026-11-06T03:00:00.000Z" });

        expect((await store.listLinkPreferences(A, me)).map((row) => [row.key, row.appId])).toEqual([["www.notion.so", "board"], ["type/application/pdf", "pdf"]]);
        expect(await store.listLinkPreferences(B, me)).toEqual([]);
        expect((await store.listLinkPreferences(A, colleague)).map((row) => row.appId)).toEqual(["board"]);
        expect(await store.deleteLinkPreference(A, me, "www.notion.so")).toBe(true);
        expect((await store.listLinkPreferences(A, me)).map((row) => row.key)).toEqual(["type/application/pdf"]);
        expect(await store.listLinkPreferences(A, "not-a-uuid")).toEqual([]);
    });

    it("그 조직의 사람이 아니면 적지 않고, 다른 조직의 줄은 읽거나 삭제하지 못한다", async () =>
    {
        const store = await ready();
        const person = id();

        await store.ensureMember(A, { userId: person, role: "member", name: "지수" });
        await store.saveLinkPreference(A, { userId: person, key: "www.notion.so", appId: "notion", now: "2026-11-06T01:00:00.000Z" });

        expect(await store.saveLinkPreference(B, { userId: person, key: "www.notion.so", appId: "board", now: "2026-11-06T01:00:00.000Z" })).toBeUndefined();
        expect(await store.getLinkPreference(B, person, "www.notion.so")).toBeUndefined();
        expect(await store.deleteLinkPreference(B, person, "www.notion.so")).toBe(false);
        expect((await store.getLinkPreference(A, person, "www.notion.so"))?.appId).toBe("notion");
    });
};
