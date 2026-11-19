import type { AppSubmission, BundleRead, NewAppSubmission, NewAppVersion } from "@os-playground/apps";
import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 앱 패키지 · 버전 · 제출 · 심사의 이벤트 · 스토어의 목록(7c-2 ~ 7c-4). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 전역 표라 테스트마다 앱 번호 · 프로필 · 해시를 새로 짓는다.
 */
const fresh = (): string => crypto.randomUUID();

const read = (appId: string, extra: Partial<BundleRead> = {}): BundleRead => ({
    appId,
    version: "1.0.0",
    displayName: "할 일 카드",
    prompts: ["카드 만들어 줘"],
    server: { name: "todo", url: "https://todo.example.com/mcp" },
    permissions: ["conversation.read"],
    webhookEvents: [],
    skills: [{ name: "tidy", description: "정리해요.", path: "skills/tidy/SKILL.md" }],
    ...extra,
});

const ready = async (make: () => Promise<Store>): Promise<{ readonly store: Store; readonly publisherId: string; readonly bundleId: string; readonly appId: string }> =>
{
    const store = await make();
    const publisherId = fresh();
    const appId = `a-${fresh().slice(0, 8)}`;
    const bundleId = fresh();

    await store.savePublisher({ id: publisherId, userId: fresh(), displayName: "개발자", now: "2026-11-05T00:00:00.000Z" });
    await store.saveBundle({ id: bundleId, appId, publisherId, now: "2026-11-05T00:00:00.000Z" });

    return { store, publisherId, bundleId, appId };
};

const version = (bundleId: string, appId: string, hash: string, now: string): NewAppVersion => ({
    id: fresh(),
    bundleId,
    hash,
    read: read(appId),
    skillFiles: { "skills/tidy/SKILL.md": "---\nname: tidy\n---\n정리" },
    contentFiles: { "README.md": "# 안내", "skills/tidy/SKILL.md": "---\nname: tidy\n---\n정리" },
    connectorId: "conn_todo",
    logo: { contentType: "image/svg+xml", base64: "PHN2Zy8+" },
    now,
});

const submission = (bundleId: string, versionId: string, publisherId: string, extra: Partial<NewAppSubmission> = {}): NewAppSubmission => ({
    id: fresh(),
    bundleId,
    versionId,
    publisherId,
    status: "submitted",
    review: { positive: [{ prompt: "카드 만들어 줘", tool: "add_card", expected: "카드가 선다" }], negative: [], releaseNotes: "첫 버전" },
    checks: [{ name: "domain", ok: true }],
    needsReviewer: true,
    now: "2026-11-05T01:00:00.000Z",
    ...extra,
});

export const appStoreContract = (make: () => Promise<Store>): void =>
{
    it("앱 패키지는 앱 번호 하나에 하나이고, 다른 묶음이 그 번호를 들고 있으면 적지 않으며 프로필의 묶음은 앱 번호 차례다", async () =>
    {
        const { store, publisherId, bundleId, appId } = await ready(make);
        const second = `${appId}-b`;

        expect(await store.saveBundle({ id: fresh(), appId, publisherId: fresh(), now: "2026-11-05T01:00:00.000Z" })).toEqual({ ok: false, reason: "app-id-taken" });
        expect(await store.saveBundle({ id: bundleId, appId, publisherId, now: "2026-11-05T02:00:00.000Z" })).toEqual({ ok: true, bundle: { id: bundleId, appId, publisherId, createdAt: "2026-11-05T00:00:00.000Z" } });
        await store.saveBundle({ id: fresh(), appId: second, publisherId, now: "2026-11-05T01:00:00.000Z" });
        expect((await store.bundleByAppId(appId))?.id).toBe(bundleId);
        expect((await store.listBundles(publisherId)).map((row) => row.appId)).toEqual([appId, second]);
    });

    it("버전은 덧붙이기만 하고(로고까지 받은 그대로 돌려준다), 같은 묶음에 같은 해시를 다시 올리면 같은 버전을 돌려주며, 버전들은 최근 것이 앞이다", async () =>
    {
        const { store, bundleId, appId } = await ready(make);
        const first = version(bundleId, appId, "h1", "2026-11-05T01:00:00.000Z");
        const added = await store.addVersion(first);
        const { now: _now, ...fields } = first;

        expect(added).toEqual({ version: { ...fields, createdAt: "2026-11-05T01:00:00.000Z" }, created: true });
        expect(await store.addVersion({ ...version(bundleId, appId, "h1", "2026-11-05T02:00:00.000Z") })).toEqual({ version: { ...fields, createdAt: "2026-11-05T01:00:00.000Z" }, created: false });

        const second = await store.addVersion(version(bundleId, appId, "h2", "2026-11-05T03:00:00.000Z"));

        expect((await store.listVersions(bundleId)).map((row) => row.hash)).toEqual(["h2", "h1"]);
        expect(await store.getVersion(second?.version.id ?? "")).toEqual(second?.version);
        expect(await store.addVersion(version(fresh(), appId, "h3", "2026-11-05T03:00:00.000Z"))).toBeUndefined();
    });

    it("제출은 버전 하나에 하나이고, 다시 적으면 만든 때는 두고 상태를 바꾸며, 묶음 · 상태로 좁혀 최근 것이 앞이다", async () =>
    {
        const { store, publisherId, bundleId, appId } = await ready(make);
        const v1 = (await store.addVersion(version(bundleId, appId, "s1", "2026-11-05T01:00:00.000Z")))?.version.id ?? "";
        const v2 = (await store.addVersion(version(bundleId, appId, "s2", "2026-11-05T02:00:00.000Z")))?.version.id ?? "";
        const given = submission(bundleId, v1, publisherId, { sealedAccount: "v1.k.i.c" });
        const saved = await store.saveSubmission(given);
        const { now: _now, ...fields } = given;
        const expected: AppSubmission = { ...fields, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" };

        expect(saved).toEqual(expected);

        const approved = await store.saveSubmission({ ...given, status: "approved", now: "2026-11-05T03:00:00.000Z" });

        expect(approved).toEqual({ ...expected, status: "approved", updatedAt: "2026-11-05T03:00:00.000Z" });
        expect(await store.submissionOfVersion(v1)).toEqual(approved);

        const later = await store.saveSubmission(submission(bundleId, v2, publisherId, { now: "2026-11-05T04:00:00.000Z" }));

        expect((await store.listSubmissions({ bundleId })).map((row) => row.id)).toEqual([later.id, approved.id]);
        expect((await store.listSubmissions({ bundleId, statuses: ["approved"] })).map((row) => row.id)).toEqual([approved.id]);
    });

    it("심사의 이벤트는 덧붙인 차례로 돌아온다", async () =>
    {
        const { store, publisherId, bundleId, appId } = await ready(make);
        const versionId = (await store.addVersion(version(bundleId, appId, "e1", "2026-11-05T01:00:00.000Z")))?.version.id ?? "";
        const given = await store.saveSubmission(submission(bundleId, versionId, publisherId));
        const first = { submissionId: given.id, at: "2026-11-05T01:00:00.000Z", actor: { kind: "publisher" as const, userId: fresh() }, kind: "submitted" as const };
        const note = { submissionId: given.id, at: "2026-11-05T01:00:01.000Z", actor: { kind: "agent" as const }, kind: "agent-note" as const, note: "첫 버전이에요." };
        const decided = { submissionId: given.id, at: "2026-11-05T02:00:00.000Z", actor: { kind: "reviewer" as const, userId: fresh() }, kind: "rejected" as const, note: "도구가 답하지 않아요." };

        await store.addReviewEvent(first);
        await store.addReviewEvent(note);
        await store.addReviewEvent(decided);

        expect(await store.listReviewEvents(given.id)).toEqual([first, note, decided]);
        expect(await store.listReviewEvents(fresh())).toEqual([]);
    });

    it("스토어의 목록은 묶음 하나에 하나이고, 다시 게시하면 처음 게시한 때는 두고 버전을 바꾸며, 그 목록으로 설치한 조직을 센다", async () =>
    {
        const { store, publisherId, bundleId, appId } = await ready(make);
        const v1 = (await store.addVersion(version(bundleId, appId, "l1", "2026-11-05T01:00:00.000Z")))?.version.id ?? "";
        const v2 = (await store.addVersion(version(bundleId, appId, "l2", "2026-11-05T02:00:00.000Z")))?.version.id ?? "";
        const listing = await store.saveListing({ id: fresh(), bundleId, slug: appId, publisherId, versionId: v1, now: "2026-11-05T01:00:00.000Z" });

        expect(listing).toMatchObject({ bundleId, slug: appId, versionId: v1, publishedAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" });

        const again = await store.saveListing({ id: fresh(), bundleId, slug: appId, publisherId, versionId: v2, approvedTools: ["list_cards", "add_card"], now: "2026-11-05T02:00:00.000Z" });

        expect(again).toEqual({ ...listing, versionId: v2, approvedTools: ["list_cards", "add_card"], updatedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.listingBySlug(appId)).toEqual(again);
        expect(await store.listingOfBundle(bundleId)).toEqual(again);
        expect((await store.listListings()).map((row) => row.id)).toContain(listing.id);

        const tenant = fresh();

        await store.ensureTenant({ id: tenant, name: "설치한 조직" });
        expect(await store.countListingInstalls(listing.id)).toBe(0);

        const member = (await store.ensureMember(tenant, { userId: fresh(), role: "owner", name: "지수" })).userId;

        await store.saveAppInstallation(tenant, member, { manifest: { id: appId, name: "할 일 카드", server: { url: "https://todo.example.com/mcp" }, permissions: [] }, source: { kind: "listing", listingId: listing.id, versionId: v2 }, now: "2026-11-05T03:00:00.000Z" });
        expect(await store.countListingInstalls(listing.id)).toBe(1);
    });

    it("리뷰 초안은 버전 하나에 하나이고 다시 적으면 받은 칸으로 바꾸며, 없는 버전이면 적지 않는다", async () =>
    {
        const { store, bundleId, appId } = await ready(make);
        const versionId = (await store.addVersion(version(bundleId, appId, "d1", "2026-11-05T01:00:00.000Z")))?.version.id ?? "";

        expect(await store.getReviewDraft(versionId)).toBeUndefined();
        expect(await store.saveReviewDraft({ versionId, videoUrl: "https://v.example.com/a", releaseNotes: "첫 버전", now: "2026-11-05T02:00:00.000Z" })).toEqual({ versionId, videoUrl: "https://v.example.com/a", releaseNotes: "첫 버전", updatedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.saveReviewDraft({ versionId, releaseNotes: "고친 노트", now: "2026-11-05T03:00:00.000Z" })).toEqual({ versionId, releaseNotes: "고친 노트", updatedAt: "2026-11-05T03:00:00.000Z" });
        expect(await store.getReviewDraft(versionId)).toEqual({ versionId, releaseNotes: "고친 노트", updatedAt: "2026-11-05T03:00:00.000Z" });
        expect(await store.saveReviewDraft({ versionId: fresh(), releaseNotes: "없는 버전", now: "2026-11-05T03:00:00.000Z" })).toBeUndefined();
    });

    it("리뷰 초안은 봉인한 리뷰 계정을 받은 그대로 돌려주고 DB 가 풀지 않는다", async () =>
    {
        const { store, bundleId, appId } = await ready(make);
        const versionId = (await store.addVersion(version(bundleId, appId, "d2", "2026-11-05T01:00:00.000Z")))?.version.id ?? "";

        await store.saveReviewDraft({ versionId, releaseNotes: "첫 버전", sealedAccount: "v1.k.i.c", now: "2026-11-05T02:00:00.000Z" });
        expect(await store.getReviewDraft(versionId)).toEqual({ versionId, releaseNotes: "첫 버전", sealedAccount: "v1.k.i.c", updatedAt: "2026-11-05T02:00:00.000Z" });
    });

    it("버전을 삭제하면 그 초안도 삭제되고 버전 목록에서 빠진다. 제출이나 스토어의 목록이 가리키는 버전은 삭제하지 않고 false 다", async () =>
    {
        const { store, publisherId, bundleId, appId } = await ready(make);
        const submitted = (await store.addVersion(version(bundleId, appId, "x1", "2026-11-05T01:00:00.000Z")))?.version.id ?? "";
        const listed = (await store.addVersion(version(bundleId, appId, "x2", "2026-11-05T02:00:00.000Z")))?.version.id ?? "";
        const draft = (await store.addVersion(version(bundleId, appId, "x3", "2026-11-05T03:00:00.000Z")))?.version.id ?? "";

        await store.saveSubmission(submission(bundleId, submitted, publisherId));
        await store.saveListing({ id: fresh(), bundleId, slug: appId, publisherId, versionId: listed, now: "2026-11-05T02:00:00.000Z" });
        await store.saveReviewDraft({ versionId: draft, releaseNotes: "삭제할 초안", now: "2026-11-05T03:00:00.000Z" });

        expect(await store.deleteVersion(submitted)).toBe(false);
        expect(await store.deleteVersion(listed)).toBe(false);
        expect(await store.deleteVersion(draft)).toBe(true);
        expect(await store.getVersion(draft)).toBeUndefined();
        expect(await store.getReviewDraft(draft)).toBeUndefined();
        expect((await store.listVersions(bundleId)).map((row) => row.id)).toEqual([listed, submitted]);
        expect(await store.deleteVersion(draft)).toBe(false);
    });

    it("버전을 써 보기로 추가한 조직 · 사람과 앱 번호를 조직을 가리지 않고 찾는다. 스토어의 목록으로 설치한 것은 들지 않는다", async () =>
    {
        const { store, bundleId, appId } = await ready(make);
        const versionId = (await store.addVersion(version(bundleId, appId, "t1", "2026-11-05T01:00:00.000Z")))?.version.id ?? "";
        const [first, second, third] = [fresh(), fresh(), fresh()];
        const manifest = { id: appId, name: "할 일 카드", server: { url: "https://todo.example.com/mcp" }, permissions: [] };

        const people: Array<string> = [];

        for (const tenant of [first, second, third])
        {
            await store.ensureTenant({ id: tenant, name: "조직" });
            people.push((await store.ensureMember(tenant, { userId: fresh(), role: "owner", name: "지수" })).userId);
        }

        await store.saveAppInstallation(first, people[0] ?? "", { manifest, source: { kind: "version", bundleId, versionId }, now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppInstallation(second, people[1] ?? "", { manifest, source: { kind: "version", bundleId, versionId }, now: "2026-11-05T02:00:00.000Z" });
        await store.saveAppInstallation(third, people[2] ?? "", { manifest, source: { kind: "listing", listingId: fresh(), versionId }, now: "2026-11-05T02:00:00.000Z" });

        const found = await store.listVersionInstallations(versionId);

        expect(found.map((row) => row.tenantId).sort()).toEqual([first, second].sort());
        expect(found.map((row) => row.userId).sort()).toEqual([people[0], people[1]].sort());
        expect(found.every((row) => row.appId === appId)).toBe(true);
        expect(await store.listVersionInstallations(fresh())).toEqual([]);
    });
};
