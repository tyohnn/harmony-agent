import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 드라이브 파일의 다운로드하기 주소(2026-11-06). `storeContract` 가 같은 그룹 안에서 호출한다.
 *
 * ⚠ DB 는 토큰의 해시로 줄을 찾고 그 줄의 조직을 돌려줄 뿐이다. 서명 대신 이 줄이 자격이라, 끝남 · 앱의 동의 · 공간의 판정은 커널이 받을 때마다 다시 본다.
 */
const hash = (): string => `hash-${crypto.randomUUID()}`;

const line = (tokenHash: string, now: string, expiresAt: string) => ({ tokenHash, appId: "pdf", spaceId: "space-1", path: "계약/계약서.pdf", version: 2, expiresAt, now });

export const driveDownloadContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("토큰의 해시로 줄을 찾고, 그 줄의 조직 · 앱 · 공간 · 경로 · 버전을 돌려주며, 받은 때는 처음 한 번만 적는다", async () =>
    {
        const store = await ready();
        const token = hash();

        await store.saveDriveDownload(A, line(token, "2026-11-06T01:00:00.000Z", "2026-11-06T01:05:00.000Z"));

        expect(await store.findDriveDownload(token)).toEqual({ tenantId: A, tokenHash: token, appId: "pdf", spaceId: "space-1", path: "계약/계약서.pdf", version: 2, expiresAt: "2026-11-06T01:05:00.000Z", createdAt: "2026-11-06T01:00:00.000Z" });

        await store.markDriveDownloadReceived(token, "2026-11-06T01:01:00.000Z");
        await store.markDriveDownloadReceived(token, "2026-11-06T01:02:00.000Z");

        expect((await store.findDriveDownload(token))?.receivedAt).toBe("2026-11-06T01:01:00.000Z");
        expect(await store.findDriveDownload(hash())).toBeUndefined();
        expect(await store.saveDriveDownload(B, line(token, "2026-11-06T01:03:00.000Z", "2026-11-06T01:08:00.000Z"))).toBe(false);
        expect((await store.findDriveDownload(token))?.tenantId).toBe(A);
    });

    it("끝난 줄은 받은 때를 적지 않고, 끝나는 때와 같은 때도 끝난 것으로 본다", async () =>
    {
        const store = await ready();
        const token = hash();

        await store.saveDriveDownload(A, line(token, "2026-11-06T01:00:00.000Z", "2026-11-06T01:05:00.000Z"));

        await store.markDriveDownloadReceived(token, "2026-11-06T01:05:00.000Z");
        await store.markDriveDownloadReceived(token, "2026-11-06T01:06:00.000Z");

        const late = await store.findDriveDownload(token);

        expect(late).toMatchObject({ tenantId: A, expiresAt: "2026-11-06T01:05:00.000Z" });
        expect(late?.receivedAt).toBeUndefined();
    });

    it("조직 · 앱마다 받은 줄을 만든 차례로 나열하고, 하루 넘게 끝난 줄은 다음 저장 때 삭제한다", async () =>
    {
        const store = await ready();
        const [old, fresh, other] = [hash(), hash(), hash()];

        await store.saveDriveDownload(A, { ...line(old, "2026-11-01T01:00:00.000Z", "2026-11-01T01:05:00.000Z"), appId: "lister" });
        await store.saveDriveDownload(A, { ...line(fresh, "2026-11-06T01:00:00.000Z", "2026-11-06T01:05:00.000Z"), appId: "lister" });
        await store.saveDriveDownload(B, { ...line(other, "2026-11-06T01:00:00.000Z", "2026-11-06T01:05:00.000Z"), appId: "lister" });

        expect((await store.listDriveDownloads(A, "lister")).map((row) => row.tokenHash)).toEqual([fresh]);
        expect((await store.listDriveDownloads(B, "lister")).map((row) => row.tokenHash)).toEqual([other]);
        expect(await store.findDriveDownload(old)).toBeUndefined();
        expect(await store.listDriveDownloads(A, "other-app")).toEqual([]);
    });
};
