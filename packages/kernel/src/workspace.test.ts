import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { seedFolder } from "./workspace";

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
            const dir = seedFolder(root, fresh(), [], { KERNEL_RUNNER: runner });

            expect(existsSync(join(dir, "README.md"))).toBe(true);
            expect(execFileSync("git", ["rev-list", "--count", "HEAD"], { cwd: dir, encoding: "utf8" }).trim()).toBe("1");
        }
    });

    it("샌드박스로 돌면(Vercel 의 기본 · KERNEL_RUNNER=sandbox) 서버는 본보기만 펼치고 git 저장소를 만들지 않는다", () =>
    {
        const vercel = seedFolder(root, fresh(), [], { VERCEL: "1" });
        const chosen = seedFolder(root, fresh(), [], { KERNEL_RUNNER: "sandbox" });

        for (const dir of [vercel, chosen])
        {
            expect(existsSync(join(dir, "README.md"))).toBe(true);
            expect(existsSync(join(dir, ".git"))).toBe(false);
        }
    });
});
