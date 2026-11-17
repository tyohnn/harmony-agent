import { memoryStore } from "@os-playground/agents";
import type { BundleRead } from "@os-playground/apps";
import { describe, expect, it } from "vitest";

import { listingFiles, storeSkillUsage } from "./app-listings";

/**
 * 스토어 목록의 파일(스킬 상세의 「내용」 탭)과 사용 현황(「도입률」 · 「활동」 · 「많이 사용됨」). DB 에 패키지 · 버전 · 목록을 바로 적어 앱 서버 없이 검증한다.
 * 게시 흐름 전체는 `app-store.test.ts` 가 검증한다.
 */
const id = (): string => crypto.randomUUID();

const read = (slug: string, version: string): BundleRead => ({
    appId: slug,
    version,
    displayName: slug,
    prompts: [],
    server: { name: slug, url: `https://${slug}.test/mcp` },
    permissions: [],
    webhookEvents: [],
    skills: [],
});

const published = async (slug: string): Promise<{ readonly store: ReturnType<typeof memoryStore>; readonly add: (version: string, files: Readonly<Record<string, string>>) => Promise<string> }> =>
{
    const store = memoryStore();
    const publisherId = id();
    const bundle = await store.saveBundle({ id: id(), appId: slug, publisherId, now: "2026-11-10T00:00:00.000Z" });

    if (!bundle.ok)
    {
        throw new Error("패키지를 적지 못했어요");
    }

    return {
        store,
        add: async (version, files) =>
        {
            const added = await store.addVersion({ id: id(), bundleId: bundle.bundle.id, hash: id(), read: read(slug, version), skillFiles: files, now: "2026-11-10T00:00:00.000Z" });

            return added?.version.id ?? "";
        },
    };
};

describe("스토어 앱의 파일", () =>
{
    it("버전에 공개 텍스트 파일이 있으면 그것을, 옛 버전처럼 없으면 스킬 파일을 내용으로 낸다", async () =>
    {
        const slug = `app-${id().slice(0, 8)}`;
        const { store, add } = await published(slug);
        const bundle = await store.bundleByAppId(slug);
        const first = await add("1.0.0", { "skills/a/SKILL.md": "스킬" });

        await store.saveListing({ id: id(), bundleId: bundle?.id ?? "", slug, publisherId: bundle?.publisherId ?? "", versionId: first, now: "2026-11-10T00:00:00.000Z" });
        expect((await listingFiles(slug, { store }))?.files.map((file) => file.path)).toEqual(["skills/a/SKILL.md"]);

        const second = await store.addVersion({ id: id(), bundleId: bundle?.id ?? "", hash: id(), read: read(slug, "1.1.0"), skillFiles: { "skills/a/SKILL.md": "스킬" }, contentFiles: { "README.md": "# 안내", "skills/a/SKILL.md": "스킬" }, now: "2026-11-10T00:00:00.000Z" });

        await store.saveListing({ id: id(), bundleId: bundle?.id ?? "", slug, publisherId: bundle?.publisherId ?? "", versionId: second?.version.id ?? "", now: "2026-11-10T00:00:00.000Z" });
        expect((await listingFiles(slug, { store }))?.files.map((file) => file.path)).toEqual(["README.md", "skills/a/SKILL.md"]);
    });

    it("게시된 앱은 지금 버전의 스킬 파일을 경로 차례로 내고, 새 버전을 올려도 게시하기 전에는 옛 버전의 파일을 내며, 없는 앱은 없다", async () =>
    {
        const slug = `app-${id().slice(0, 8)}`;
        const { store, add } = await published(slug);
        const first = await add("1.0.0", { "skills/weekly-review/SKILL.md": "주간 회고", "skills/card-triage/SKILL.md": "카드 분류" });
        const bundle = await store.bundleByAppId(slug);

        await store.saveListing({ id: id(), bundleId: bundle?.id ?? "", slug, publisherId: bundle?.publisherId ?? "", versionId: first, now: "2026-11-10T00:00:00.000Z" });
        await add("1.1.0", { "skills/extra/SKILL.md": "새 스킬" });

        const found = await listingFiles(slug, { store });

        expect(found?.version).toBe("1.0.0");
        expect(found?.files.map((file) => file.path)).toEqual(["skills/card-triage/SKILL.md", "skills/weekly-review/SKILL.md"]);
        expect(found?.files[1]?.content).toBe("주간 회고");
        expect(await listingFiles(`none-${id().slice(0, 8)}`, { store })).toBeUndefined();
    });
});

describe("스토어 앱의 사용 현황", () =>
{
    it("앱마다 이 조직의 도입률 · 활동과 모든 조직의 많이 사용됨을 주고, 기간 밖과 호출이 없는 앱은 담지 않는다", async () =>
    {
        const slug = `app-${id().slice(0, 8)}`;
        const { store, add } = await published(slug);
        const bundle = await store.bundleByAppId(slug);
        const [mine, theirs] = [id(), id()];
        const call = (at: string) => ({ id: id(), skill: `app:${slug}`, userId: id(), at });

        await store.saveListing({ id: id(), bundleId: bundle?.id ?? "", slug, publisherId: bundle?.publisherId ?? "", versionId: await add("1.0.0", {}), now: "2026-11-10T00:00:00.000Z" });
        await store.recordSkillCall(mine, call("2026-11-09T00:00:00Z"));
        await store.recordSkillCall(mine, call("2026-11-09T01:00:00Z"));
        await store.recordSkillCall(theirs, call("2026-11-09T02:00:00Z"));
        await store.recordSkillCall(mine, call("2026-09-01T00:00:00Z"));

        const seen = await storeSkillUsage({ store, tenantId: mine }, new Date("2026-11-10T01:00:00Z"));

        expect(seen.usage[slug]).toEqual({ adopters: 2, runs: 2 });
        expect(seen.popularity[slug]).toBe(3);
        expect((await storeSkillUsage({ store, tenantId: mine }, new Date("2027-01-01T00:00:00Z"))).usage[slug]).toBeUndefined();
    });
});
