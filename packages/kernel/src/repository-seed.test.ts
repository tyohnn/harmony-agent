import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { blankEnvironmentDraft, memoryStore, type RepositorySource } from "@os-playground/agents";

import { type KernelConfig } from "./config";
import { forgetGithubTokens } from "./github-app";
import { repositorySeed, seedOfEnvironment, SeedUnavailable } from "./repository-seed";
import { fakeGithub } from "./testing/fake-github";
import { tempRoot } from "./testing/root";
import { seedFolderFrom } from "./workspace";

/**
 * 환경의 저장소를 작업 폴더의 원본으로 받기(2026-11-08). 서버가 조직의 설치 토큰으로 받고, 펼친 폴더 어디에도 토큰이 남지 않는다.
 */
const temp = tempRoot("kernel-repository-seed-");
const A = "00000000-0000-4000-8000-00000000000a";
const store = memoryStore();
const config: KernelConfig = { ...temp.config, store, tenantId: A, principal: { kind: "system", via: "schedule" } };
const web: RepositorySource = { type: "github", owner: "pax-humana", name: "web" };
const SHA = "c0ffee".padEnd(40, "0");

const ready = async (): Promise<ReturnType<typeof fakeGithub>> =>
{
    const fake = fakeGithub();

    fake.installations.set(8001, {
        account: "pax-humana",
        type: "Organization",
        repositories: [{
            owner: "pax-humana", name: "web", defaultBranch: "main", branches: { main: SHA, next: "beef".padEnd(40, "0") },
            files: { "README.md": "# 웹\n", "src/index.ts": "export {};\n", "scripts/dev.sh": "#!/bin/sh\necho dev\n" }, executable: ["scripts/dev.sh"],
        }],
    });
    await store.saveGithubInstallation({ tenantId: A, installationId: 8001, account: "pax-humana", accountType: "Organization", installedAt: "2026-11-08T00:00:00.000Z" });

    return fake;
};

const git = (cwd: string, args: ReadonlyArray<string>): string => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

afterAll(() => temp.cleanup());

beforeEach(async () =>
{
    forgetGithubTokens();
    await store.clearGithubInstallation(A);
});

describe("저장소를 원본으로 받기", () =>
{
    it("작업 폴더의 첫 커밋은 저장소와 커밋을 적고 원격 주소에 토큰이 없다", async () =>
    {
        const fake = await ready();
        const dir = join(temp.root, "work-first");

        await seedFolderFrom(dir, () => repositorySeed(web, config, fake.github, fake.deps));

        expect(readFileSync(join(dir, "src", "index.ts"), "utf8")).toBe("export {};\n");
        expect(statSync(join(dir, "scripts", "dev.sh")).mode & 0o111).not.toBe(0);
        expect(git(dir, ["log", "--format=%s"])).toBe(`저장소 pax-humana/web@main (${SHA.slice(0, 12)})`);
        expect(git(dir, ["remote", "get-url", "origin"])).toBe("https://github.test/pax-humana/web.git");
        expect(git(dir, ["status", "--porcelain"])).toBe("");

        // ⚠ grep 은 찾지 못하면 1 로 끝난다. .git 안까지 어디에도 내준 설치 토큰이 없어야 한다
        expect(fake.tokens.length).toBeGreaterThan(0);
        expect(fake.tokens.map((token) => spawnSync("grep", ["-rlF", token, dir], { encoding: "utf8" }).status)).toEqual(fake.tokens.map(() => 1));
    });

    it("브랜치를 선택하면 그 브랜치의 커밋을 받는다", async () =>
    {
        const fake = await ready();
        const seed = await repositorySeed({ ...web, branch: "next" }, config, fake.github, fake.deps);

        expect(seed.message).toBe("저장소 pax-humana/web@next (beef00000000)");
        expect(fake.calls.some((call) => call.url.endsWith(`/tarball/${"beef".padEnd(40, "0")}`))).toBe(true);
    });

    it("이미 있는 작업 폴더는 환경의 저장소가 바뀌어도 다시 펼치지 않는다", async () =>
    {
        const fake = await ready();
        const dir = join(temp.root, "work-again");

        await seedFolderFrom(dir, () => repositorySeed(web, config, fake.github, fake.deps));
        fake.calls.length = 0;

        await seedFolderFrom(dir, () => repositorySeed({ ...web, branch: "next" }, config, fake.github, fake.deps));

        expect(fake.calls).toEqual([]);
        expect(git(dir, ["log", "--format=%s"])).toContain("@main");
    });

    it("설치가 풀렸거나 저장소에 닿지 못하면 해요체의 이유로 던지고 작업 폴더는 서지 않는다", async () =>
    {
        const fake = await ready();
        const reason = async (repository: RepositorySource): Promise<string> =>
            repositorySeed(repository, config, fake.github, fake.deps).then(() => "받았다", (error: unknown) => (error instanceof SeedUnavailable ? error.reason : "다른 실패"));

        expect(await reason({ ...web, name: "secret" })).toBe("깃허브 앱이 pax-humana/secret에 접근할 수 없어요. 사용자 지정 › 깃허브의 「저장소 선택하기」에서 이 저장소를 선택해 주세요.");
        expect(await reason({ ...web, branch: "gone" })).toBe("pax-humana/web에 gone 브랜치가 없어요. 환경에서 브랜치를 고쳐 주세요.");

        const dir = join(temp.root, "work-failed");

        await expect(seedFolderFrom(dir, () => repositorySeed({ ...web, name: "secret" }, config, fake.github, fake.deps))).rejects.toBeInstanceOf(SeedUnavailable);
        expect(existsSync(dir)).toBe(false);

        fake.installations.delete(8001);
        forgetGithubTokens();

        expect(await reason(web)).toBe("깃허브에서 앱이 삭제돼 저장소를 받지 못했어요. 사용자 지정 › 깃허브에서 다시 설치해 주세요.");
        expect(await store.getGithubInstallation(A)).toBeUndefined();
        expect(await reason(web)).toBe("조직에 깃허브 앱이 없어 저장소를 받지 못했어요. 사용자 지정 › 깃허브에서 설치해 주세요.");
        expect(await repositorySeed(web, config, { kind: "off" }, fake.deps).catch((error: unknown) => (error instanceof SeedUnavailable ? error.reason : ""))).toBe("지금은 깃허브를 쓸 수 없어 저장소를 받지 못했어요. 운영자에게 알려 주세요.");
    });

    it("저장소를 선택하지 않은 환경은 원본이 없고(본보기를 펼친다), 선택한 환경은 한 턴에 한 번만 받는다", async () =>
    {
        const fake = await ready();

        expect(seedOfEnvironment(blankEnvironmentDraft(), config, fake.github, fake.deps)).toBeUndefined();
        expect(seedOfEnvironment(undefined, config, fake.github, fake.deps)).toBeUndefined();

        const seed = seedOfEnvironment({ computer: { ...blankEnvironmentDraft().computer, repository: web } }, config, fake.github, fake.deps);

        await seed?.();
        await seed?.();

        expect(fake.calls.filter((call) => call.url.includes("/tarball/"))).toHaveLength(1);
    });
});
