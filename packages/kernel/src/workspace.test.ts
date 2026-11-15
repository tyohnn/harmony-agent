import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { plantsOnServer, seedFolder, seedsSample } from "./workspace";

const root = fileURLToPath(new URL("../../..", import.meta.url));

describe("본보기 저장소 펼치기", () =>
{
    const made: Array<string> = [];

    afterEach(() =>
    {
        made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
    });

    const fresh = (): string =>
    {
        const base = mkdtempSync(join(tmpdir(), "seed-"));
        made.push(base);

        return join(base, "work");
    };

    it("서버에서 에이전트가 일하면(자식 프로세스 · 같은 프로세스) 펼친 폴더를 첫 커밋 하나를 둔 제 git 저장소로 만든다", () =>
    {
        for (const runner of ["process", "inline"])
        {
            const dir = seedFolder(root, fresh(), [], { KERNEL_RUNNER: runner, KERNEL_SAMPLE_PROJECT: "on" });

            expect(existsSync(join(dir, "README.md"))).toBe(true);
            expect(execFileSync("git", ["rev-list", "--count", "HEAD"], { cwd: dir, encoding: "utf8" }).trim()).toBe("1");
        }
    });

    it("서버는 샌드박스 실행기(Vercel 의 기본)에서만 에이전트의 폴더를 제 디스크에 펼치지 않는다", () =>
    {
        expect(plantsOnServer({ KERNEL_RUNNER: "sandbox" })).toBe(false);
        expect(plantsOnServer({ VERCEL: "1" })).toBe(false);
        expect(plantsOnServer({ VERCEL: "1", KERNEL_RUNNER: "inline" })).toBe(true);
        expect(plantsOnServer({ KERNEL_RUNNER: "process" })).toBe(true);
        expect(plantsOnServer({})).toBe(true);
    });

    it("샌드박스로 실행되면(Vercel 의 기본 · KERNEL_RUNNER=sandbox) 서버는 본보기만 펼치고 git 저장소를 만들지 않는다", () =>
    {
        const vercel = seedFolder(root, fresh(), [], { VERCEL: "1", KERNEL_SAMPLE_PROJECT: "on" });
        const chosen = seedFolder(root, fresh(), [], { KERNEL_RUNNER: "sandbox" });

        for (const dir of [vercel, chosen])
        {
            expect(existsSync(join(dir, "README.md"))).toBe(true);
            expect(existsSync(join(dir, ".git"))).toBe(false);
        }
    });

    it("본보기는 로컬(녹화 · 테스트 · 실물 한 번)에서만 펼치고 운영(Vercel)에서는 펼치지 않는다. KERNEL_SAMPLE_PROJECT 가 on · off 로 바꾼다", () =>
    {
        expect(seedsSample({})).toBe(true);
        expect(seedsSample({ VERCEL: "1" })).toBe(false);
        expect(seedsSample({ VERCEL: "1", KERNEL_SAMPLE_PROJECT: "on" })).toBe(true);
        expect(seedsSample({ KERNEL_SAMPLE_PROJECT: "off" })).toBe(false);
    });

    it("본보기를 펼치지 않으면 빈 작업 폴더로 시작하고, 서버에서 에이전트가 일하면 그 빈 폴더도 제 git 저장소로 만든다", () =>
    {
        const empty = seedFolder(root, fresh(), [], { KERNEL_RUNNER: "process", KERNEL_SAMPLE_PROJECT: "off" });

        expect(readdirSync(empty).filter((name) => name !== ".git")).toEqual([]);
        expect(execFileSync("git", ["rev-list", "--count", "HEAD"], { cwd: empty, encoding: "utf8" }).trim()).toBe("1");

        const vercel = seedFolder(root, fresh(), [], { VERCEL: "1" });

        expect(readdirSync(vercel)).toEqual([]);
    });
});
