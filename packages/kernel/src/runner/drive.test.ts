import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { pullDrive, pushDrive } from "./drive";
import type { SpecDrive } from "./spec";
import type { DriveChange, DrivePull, DriveSaved } from "./wire";

/** 자리의 디스크에 맞춘 드라이브의 디스크 쪽 일(실행 구조 C-3). 서버의 답은 손으로 짓는다 */
const seats: Array<string> = [];

afterEach(() =>
{
    for (const seat of seats.splice(0))
    {
        rmSync(seat, { recursive: true, force: true });
    }
});

const seat = (): SpecDrive =>
{
    const dir = mkdtempSync(join(tmpdir(), "os-playground-seat-"));

    seats.push(dir);

    return { root: join(dir, "drive"), manifest: join(dir, "drive-sync.json"), limit: 16, batch: { files: 3, bytes: 20 } };
};

const data = (text: string): { readonly data: string } => ({ data: Buffer.from(text).toString("base64") });

const pull = (put: DrivePull["put"], remove: ReadonlyArray<string> = []): DrivePull => ({ type: "drive.pull", put, remove });

const saved = (results: DriveSaved["results"]): DriveSaved => ({ type: "drive.saved", results });

describe("턴 앞에 받기", () =>
{
    it("처음에는 아무것도 없다고 알리고, 받은 파일을 그 위치에 둔다", async () =>
    {
        const drive = seat();
        const asked: Array<ReadonlyArray<{ readonly file: string; readonly version: number }>> = [];

        await pullDrive(drive, async (files) =>
        {
            asked.push(files);

            return pull([{ file: "project/보고서.md", version: 3, source: data("# 보고") }]);
        });

        expect(asked).toEqual([[]]);
        expect(readFileSync(join(drive.root, "project", "보고서.md"), "utf8")).toBe("# 보고");
    });

    it("다음 턴에는 받은 버전을 알리고, 디스크에서 삭제한 파일은 없다고 알려 다시 받는다", async () =>
    {
        const drive = seat();

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }, { file: "project/b.md", version: 2, source: data("b") }]));
        rmSync(join(drive.root, "project", "b.md"));

        let asked: ReadonlyArray<{ readonly file: string; readonly version: number }> = [];

        await pullDrive(drive, async (files) =>
        {
            asked = files;

            return pull([]);
        });

        expect(asked).toEqual([{ file: "project/a.md", version: 1 }]);
    });

    it("서명한 주소면 그 주소에서 받고, 받지 못한 파일은 버전을 적지 않아 다음에 다시 받는다", async () =>
    {
        const drive = seat();
        const fetched: Array<string> = [];

        await pullDrive(drive, async () => pull([
            { file: "project/a.png", version: 1, source: { url: "https://storage/a" } },
            { file: "project/b.png", version: 1, source: { url: "https://storage/b" } },
        ]), async (url) =>
        {
            fetched.push(url);

            if (url.endsWith("/b"))
            {
                throw new Error("만료");
            }

            return new Uint8Array([1, 2, 3]);
        });

        let asked: ReadonlyArray<{ readonly file: string }> = [];

        await pullDrive(drive, async (files) =>
        {
            asked = files;

            return pull([]);
        });

        expect(fetched.sort()).toEqual(["https://storage/a", "https://storage/b"]);
        expect([...readFileSync(join(drive.root, "project", "a.png"))]).toEqual([1, 2, 3]);
        expect(asked.map((each) => each.file)).toEqual(["project/a.png"]);
    });

    it("서버가 삭제하라는 파일을 삭제하고, 밖으로 나가는 위치는 쓰지 않는다", async () =>
    {
        const drive = seat();

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }]));
        await pullDrive(drive, async () => pull([{ file: "../밖.md", version: 1, source: data("x") }], ["project/a.md"]));

        expect(existsSync(join(drive.root, "project", "a.md"))).toBe(false);
        expect(existsSync(join(drive.root, "..", "밖.md"))).toBe(false);
    });

    it("받을 위치의 링크는 따라가지 않고 링크를 삭제한 뒤 쓴다. 폴더가 드라이브 밖으로 풀리면 쓰지 않는다", async () =>
    {
        const drive = seat();
        const outside = join(drive.root, "..", "outside");

        mkdirSync(join(drive.root, "project"), { recursive: true });
        mkdirSync(outside, { recursive: true });
        writeFileSync(join(outside, "secret.txt"), "비밀");
        symlinkSync(join(outside, "secret.txt"), join(drive.root, "project", "a.md"));
        symlinkSync(outside, join(drive.root, "team"));

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }, { file: "team/secret.txt", version: 1, source: data("덮기") }, { file: "team/새/b.md", version: 1, source: data("b") }]));

        expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("비밀");
        expect(existsSync(join(outside, "새"))).toBe(false);
        expect(readFileSync(join(drive.root, "project", "a.md"), "utf8")).toBe("a");
    });
});

describe("턴 끝에 올리기", () =>
{
    it("바뀐 것이 없으면 서버에 묻지 않는다", async () =>
    {
        const drive = seat();
        let asked = false;

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }]));
        await pushDrive(drive, async () =>
        {
            asked = true;

            return saved([]);
        });

        expect(asked).toBe(false);
    });

    it("고친 파일은 받은 버전을 기준으로, 새 파일은 버전 0 으로 올리고, 새 버전이 적히면 다음에는 그 버전을 알린다", async () =>
    {
        const drive = seat();
        let sent: ReadonlyArray<DriveChange> = [];

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }]));
        writeFileSync(join(drive.root, "project", "a.md"), "a 수정");
        mkdirSync(join(drive.root, "project", "새"), { recursive: true });
        writeFileSync(join(drive.root, "project", "새", "b.md"), "b");

        await pushDrive(drive, async (files) =>
        {
            sent = files;

            return saved([{ file: "project/a.md", outcome: "written", version: 2 }, { file: "project/새/b.md", outcome: "written", version: 1 }]);
        });

        expect([...sent].sort((left, right) => left.file.localeCompare(right.file))).toEqual([
            { file: "project/a.md", baseVersion: 1, size: 8, data: Buffer.from("a 수정").toString("base64") },
            { file: "project/새/b.md", baseVersion: 0, size: 1, data: Buffer.from("b").toString("base64") },
        ]);

        let asked: ReadonlyArray<{ readonly file: string; readonly version: number }> = [];

        await pullDrive(drive, async (files) =>
        {
            asked = files;

            return pull([]);
        });
        await pushDrive(drive, async () => saved([]));

        expect([...asked].sort((left, right) => left.file.localeCompare(right.file))).toEqual([{ file: "project/a.md", version: 2 }, { file: "project/새/b.md", version: 1 }]);
    });

    it("올리지 않은 내용은 다시 보내지 않고, 사본으로 올렸으면 다음 턴 앞에 원본을 다시 받는다", async () =>
    {
        const drive = seat();
        const sent: Array<ReadonlyArray<string>> = [];

        await pullDrive(drive, async () => pull([{ file: "agent/a.md", version: 1, source: data("a") }, { file: "project/b.md", version: 4, source: data("b") }]));
        writeFileSync(join(drive.root, "agent", "a.md"), "a 수정");
        writeFileSync(join(drive.root, "project", "b.md"), "b 수정");

        const ask = async (files: ReadonlyArray<DriveChange>): Promise<DriveSaved> =>
        {
            sent.push(files.map((each) => each.file).sort());

            return saved([{ file: "agent/a.md", outcome: "held" }, { file: "project/b.md", outcome: "copied" }]);
        };

        await pushDrive(drive, ask);
        await pushDrive(drive, ask);

        let asked: ReadonlyArray<{ readonly file: string; readonly version: number }> = [];

        await pullDrive(drive, async (files) =>
        {
            asked = files;

            return pull([]);
        });

        expect(sent).toEqual([["agent/a.md", "project/b.md"], ["project/b.md"]]);
        expect([...asked].sort((left, right) => left.file.localeCompare(right.file))).toEqual([{ file: "agent/a.md", version: 1 }, { file: "project/b.md", version: 4 }]);
    });

    it("상한을 넘는 파일은 바이트 없이 크기만 보내고, 링크와 하드 링크는 올리지 않는다", async () =>
    {
        const drive = seat();
        const outside = join(drive.root, "..", "비밀.env");
        let sent: ReadonlyArray<DriveChange> = [];

        mkdirSync(join(drive.root, "project"), { recursive: true });
        writeFileSync(join(drive.root, "project", "큰.bin"), "x".repeat(40));
        symlinkSync("/etc/hostname", join(drive.root, "project", "링크"));
        writeFileSync(outside, "KEY=1");
        linkSync(outside, join(drive.root, "project", "하드.env"));

        await pushDrive(drive, async (files) =>
        {
            sent = files;

            return saved([]);
        });

        expect(sent).toEqual([{ file: "project/큰.bin", baseVersion: 0, size: 40 }]);
    });

    it("턴 하나에 담는 상한을 넘는 파일은 다음 턴에 올린다", async () =>
    {
        const drive = seat();
        const sent: Array<ReadonlyArray<string>> = [];

        mkdirSync(join(drive.root, "project"), { recursive: true });

        for (const name of ["a", "b", "c", "d"])
        {
            writeFileSync(join(drive.root, "project", `${name}.md`), name.repeat(6));
        }

        const ask = async (files: ReadonlyArray<DriveChange>): Promise<DriveSaved> =>
        {
            sent.push(files.map((each) => each.file));

            return saved(files.map((each) => ({ file: each.file, outcome: "written" as const, version: 1 })));
        };

        await pushDrive(drive, ask);
        await pushDrive(drive, ask);

        expect(sent.map((each) => each.length)).toEqual([3, 1]);
        expect(new Set(sent.flat()).size).toBe(4);
    });

    it("잠금을 쥐고 오래 기다려도 잠금의 시각을 고쳐 오래된 잠금으로 보이지 않게 한다", async () =>
    {
        vi.useFakeTimers();

        try
        {
            const drive = seat();
            const lock = `${drive.manifest}.lock`;
            let before = 0;
            let after = 0;
            const running = pullDrive(drive, async () =>
            {
                before = statSync(lock).mtimeMs;
                await new Promise((resolve) => setTimeout(resolve, 25_000));
                after = statSync(lock).mtimeMs;

                return pull([]);
            });

            await vi.advanceTimersByTimeAsync(26_000);
            await running;

            expect(after).toBeGreaterThan(before);
        }
        finally
        {
            vi.useRealTimers();
        }
    });

    it("서버가 삭제하라는 위치가 폴더로 바뀌었어도 나머지 맞추기는 이어 간다", async () =>
    {
        const drive = seat();

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }]));
        rmSync(join(drive.root, "project", "a.md"));
        mkdirSync(join(drive.root, "project", "a.md"));
        writeFileSync(join(drive.root, "project", "a.md", "안.txt"), "x");

        await pullDrive(drive, async () => pull([{ file: "project/b.md", version: 1, source: data("b") }], ["project/a.md"]));

        expect(readFileSync(join(drive.root, "project", "b.md"), "utf8")).toBe("b");
        expect(existsSync(join(drive.root, "project", "a.md"))).toBe(false);
    });

    it("오래된 잠금은 제거하고 맞추기를 이어 간다", async () =>
    {
        const drive = seat();
        const lock = `${drive.manifest}.lock`;

        mkdirSync(lock, { recursive: true });
        utimesSync(lock, new Date(Date.now() - 5 * 60_000), new Date(Date.now() - 5 * 60_000));

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }]));

        expect(readFileSync(join(drive.root, "project", "a.md"), "utf8")).toBe("a");
        expect(existsSync(lock)).toBe(false);
    });

    it("맞추기를 마치면 잠금을 제거하고, 그사이 남이 다시 세운 잠금은 삭제하지 않는다", async () =>
    {
        const drive = seat();
        const lock = `${drive.manifest}.lock`;

        await pullDrive(drive, async () => pull([{ file: "project/a.md", version: 1, source: data("a") }]));

        expect(existsSync(lock)).toBe(false);

        await pullDrive(drive, async () =>
        {
            rmSync(lock, { recursive: true, force: true });
            mkdirSync(lock);
            writeFileSync(join(lock, "owner"), "다른 실행기");

            return pull([]);
        });

        expect(readFileSync(join(lock, "owner"), "utf8")).toBe("다른 실행기");
    });
});
