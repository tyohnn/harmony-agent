import { expect, it } from "vitest";

import type { Store } from "./store";
import type { NewSkillListing } from "./store-skill-listings";

/**
 * DB 계약 가운데 독립 스킬의 스토어 게시(2026-11-10). `storeContract` 가 같은 그룹 안에서 호출한다.
 *
 * ⚠ 표는 전역이다. 올리고 거두는 일만 올린 조직으로 좁히고, 심사와 읽기는 조직을 가리지 않는다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 10, 1, minute)).toISOString();

const listing = (extra: Partial<NewSkillListing> = {}): NewSkillListing => ({
    id: id(),
    sourceSkillId: id(),
    name: `skill-${id().slice(0, 8)}`,
    description: "주간 보고를 쓴다",
    version: 1,
    files: [{ path: "SKILL.md", content: "---\nname: x\ndescription: y\n---\n본문\n" }],
    categories: ["글쓰기"],
    submittedBy: id(),
    now: at(1),
    ...extra,
});

export const skillListingContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("올린 줄은 심사 중이고, 심사자가 게시하면 모든 조직이 읽고 한 번 정한 줄은 다시 정하지 못한다", async () =>
    {
        const store = await ready();
        const input = listing();
        const made = await store.submitSkillListing(A, input);

        expect(made).toMatchObject({ id: input.id, publisherTenantId: A, status: "submitted", categories: ["글쓰기"] });
        expect((await store.listSkillListings("submitted")).map((row) => row.id)).toContain(input.id);

        const decider = id();
        const published = await store.decideSkillListing(input.id, { status: "published", by: decider, now: at(2) });

        expect(published).toMatchObject({ status: "published", decidedBy: decider, decidedAt: at(2) });
        expect((await store.listSkillListings("published")).map((row) => row.id)).toContain(input.id);
        expect((await store.getSkillListing(input.id))?.files).toEqual(input.files);
        expect(await store.decideSkillListing(input.id, { status: "rejected", by: decider, now: at(3) })).toBe("not-submitted");
        expect(await store.decideSkillListing(id(), { status: "published", by: decider, now: at(3) })).toBeUndefined();
    });

    it("한 스킬은 심사 중이거나 게시된 줄이 하나뿐이고, 거절하거나 거둔 뒤에는 다시 올릴 수 있다", async () =>
    {
        const store = await ready();
        const first = listing();

        expect(await store.submitSkillListing(A, first)).toMatchObject({ status: "submitted" });
        expect(await store.submitSkillListing(A, listing({ sourceSkillId: first.sourceSkillId }))).toBe("exists");
        await store.decideSkillListing(first.id, { status: "rejected", by: id(), now: at(2), reason: "설명이 모호해요." });
        expect((await store.getSkillListing(first.id))?.reason).toBe("설명이 모호해요.");
        expect(await store.submitSkillListing(A, listing({ sourceSkillId: first.sourceSkillId }))).toMatchObject({ status: "submitted" });
    });

    it("두 조직: SkillListingStore.submitSkillListing · SkillListingStore.listTenantSkillListings · SkillListingStore.withdrawSkillListing 은 올린 조직만 거두고 다른 조직의 줄은 담지도 거두지도 못한다", async () =>
    {
        const store = await ready();
        const input = listing();

        await store.submitSkillListing(A, input);
        expect(await store.withdrawSkillListing(B, input.id, at(2))).toBeUndefined();
        expect((await store.listTenantSkillListings(B)).map((row) => row.id)).not.toContain(input.id);
        expect((await store.listTenantSkillListings(A)).map((row) => row.id)).toContain(input.id);
        expect(await store.withdrawSkillListing(A, input.id, at(3))).toMatchObject({ status: "withdrawn" });
    });

    it("두 조직: SkillListingStore.addSkillListing · SkillListingStore.removeSkillListingAdd · SkillListingStore.listTenantSkillAdds 는 조직마다 한 번만 적고 그 조직이 추가한 줄만 담고 추가한 조직의 수를 센다", async () =>
    {
        const store = await ready();
        const input = listing();

        await store.submitSkillListing(A, input);
        await store.decideSkillListing(input.id, { status: "published", by: id(), now: at(2) });

        expect(await store.addSkillListing(B, input.id, at(3))).toBe(true);
        expect(await store.addSkillListing(B, input.id, at(4))).toBe(false);
        expect(await store.addSkillListing(A, input.id, at(4))).toBe(true);
        expect((await store.countSkillListingAdds([input.id]))[input.id]).toBe(2);
        expect(await store.listTenantSkillAdds(B)).toContain(input.id);
        expect(await store.listTenantSkillAdds(crypto.randomUUID())).toEqual([]);

        // 되돌리기는 그 조직의 기록만 거둔다
        expect(await store.removeSkillListingAdd(B, input.id)).toBe(true);
        expect(await store.removeSkillListingAdd(B, input.id)).toBe(false);
        expect(await store.listTenantSkillAdds(B)).not.toContain(input.id);
        expect((await store.countSkillListingAdds([input.id]))[input.id]).toBe(1);
        expect((await store.countSkillListingAdds([id()]))).toEqual({});
    });
};
