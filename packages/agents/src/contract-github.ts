import { expect, it } from "vitest";

import type { GithubInstallation } from "./github-installation";
import type { Store } from "./store";

/**
 * DB 계약 가운데 조직의 깃허브 앱 설치(2026-11-08). `storeContract` 가 같은 그룹 안에서 호출한다.
 *
 * ⚠ DB 는 줄을 적고 읽기만 한다. 누가 설치를 붙일 수 있는지(조직 소유자)와 그 설치에 닿는지 되묻는 일은 커널이 한다.
 */
const at = (minute: number): string => new Date(Date.UTC(2026, 10, 8, 10, minute)).toISOString();

/** 계약마다 겹치지 않는 설치 번호 */
const installationId = (): number => 100_000 + Math.floor(Math.random() * 1_000_000_000);

export const githubInstallationContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    const installation = (tenantId: string, id: number, patch: Partial<GithubInstallation> = {}): GithubInstallation =>
        ({ tenantId, installationId: id, account: "pax-humana", accountType: "Organization", installedAt: at(1), ...patch });

    it("조직의 깃허브 설치를 적고 읽고 푼다", async () =>
    {
        const store = await ready();
        const id = installationId();
        const person = crypto.randomUUID();

        await store.clearGithubInstallation(A);
        expect(await store.getGithubInstallation(A)).toBeUndefined();

        expect(await store.saveGithubInstallation(installation(A, id, { installedBy: person }))).toEqual(installation(A, id, { installedBy: person }));
        expect(await store.getGithubInstallation(A)).toEqual(installation(A, id, { installedBy: person }));
        expect(await store.tenantOfGithubInstallation(id)).toBe(A);

        const again = installationId();

        expect(await store.saveGithubInstallation(installation(A, again, { account: "tyohnn", accountType: "User", installedAt: at(2) }))).toEqual(installation(A, again, { account: "tyohnn", accountType: "User", installedAt: at(2) }));
        expect(await store.tenantOfGithubInstallation(id)).toBeUndefined();

        expect(await store.clearGithubInstallation(A)).toBe(true);
        expect(await store.clearGithubInstallation(A)).toBe(false);
        expect(await store.getGithubInstallation(A)).toBeUndefined();
        expect(await store.tenantOfGithubInstallation(again)).toBeUndefined();
    });

    it("두 조직: GithubInstallationStore.getGithubInstallation · GithubInstallationStore.clearGithubInstallation 는 다른 조직의 설치를 보이지도 풀지도 않고, 같은 설치 번호를 다른 조직에 붙이지 못한다", async () =>
    {
        const store = await ready();
        const id = installationId();

        await store.clearGithubInstallation(A);
        await store.clearGithubInstallation(B);
        await store.saveGithubInstallation(installation(A, id));

        expect(await store.getGithubInstallation(B)).toBeUndefined();
        expect(await store.saveGithubInstallation(installation(B, id))).toBe("taken");
        expect(await store.getGithubInstallation(B)).toBeUndefined();
        expect(await store.clearGithubInstallation(B)).toBe(false);
        expect(await store.getGithubInstallation(A)).toEqual(installation(A, id));

        await store.clearGithubInstallation(A);
    });
}
