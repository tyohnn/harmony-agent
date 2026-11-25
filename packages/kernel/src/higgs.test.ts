import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { installHiggs, kernelEnv } from "./config";
import { higgsHttp, higgsInstallFromEnv, HiggsUnavailable, type HiggsSpaces } from "./higgs";
import { fakeHiggs } from "./testing/fake-higgs";

/**
 * Higgs 포트의 계약. 시험용 Higgs 로 늘 돌고, `HIGGS_BIN`(higgs-server 실행 파일)이 있으면 진짜 서버로도 돈다.
 * 두 쪽이 같은 계약을 지나야 커널 시험이 가짜로 본 것이 진짜에서도 참이다.
 */
const SERVICE_KEY = "harmony-service-key-for-tests";
const author = { actor: "agent:카피" };
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const freePort = (): Promise<number> => new Promise((done) =>
{
    const server = createServer();
    server.listen(0, "127.0.0.1", () =>
    {
        const address = server.address();
        server.close(() => done(typeof address === "object" && address !== null ? address.port : 0));
    });
});

const contract = (name: string, make: () => HiggsSpaces) =>
{
    describe(name, () =>
    {
        let drives = 0;
        const fresh = (): string => `t1:p${(drives += 1)}-${Date.now()}`;

        it("올린 파일은 commit 뒤 새 세션의 tree 에 보이고 같은 바이트로 읽힌다", async () =>
        {
            const higgs = make();
            const drive = fresh();
            const writer = await higgs.open({ drive, access: "read_write", author });
            expect(writer).toBeDefined();
            if (writer === undefined) return;
            const change = await higgs.put(writer, "/memory/MEMORY.md", text("# 캠페인\n"));
            expect((await higgs.commit(writer, [change], "턴 1")).outcome).toBe("committed");

            const reader = await higgs.open({ drive, access: "read", author });
            if (reader === undefined) return;
            const files = await higgs.tree(reader);
            expect(files.map((file) => file.path)).toEqual(["/memory/MEMORY.md"]);
            expect(decoded(await higgs.read(reader, files[0] ?? files[0]!))).toBe("# 캠페인\n");
        });

        it("그사이 다른 파일이 바뀌었으면 합쳐 들어가고, 같은 파일을 다르게 고쳤으면 그 파일을 conflicted 로 알린다", async () =>
        {
            const higgs = make();
            const drive = fresh();
            const setup = await higgs.open({ drive, access: "read_write", author });
            if (setup === undefined) return;
            await higgs.commit(setup, [await higgs.put(setup, "/a.md", text("a")), await higgs.put(setup, "/b.md", text("b"))], "처음");

            const [first, second, third] = await Promise.all([1, 2, 3].map(() => higgs.open({ drive, access: "read_write", author })));
            if (first === undefined || second === undefined || third === undefined) return;
            expect((await higgs.commit(first, [await higgs.put(first, "/a.md", text("a 첫째"))], "첫째")).outcome).toBe("committed");
            expect((await higgs.commit(second, [await higgs.put(second, "/b.md", text("b 둘째"))], "둘째")).outcome).toBe("committed");

            const outcome = await higgs.commit(third, [await higgs.put(third, "/a.md", text("a 셋째")), await higgs.put(third, "/c.md", text("c"))], "셋째");
            expect(outcome.outcome).toBe("conflicted");
            expect(outcome.outcome === "conflicted" ? outcome.conflicts.map((c) => c.path) : []).toEqual(["/a.md"]);

            const reader = await higgs.open({ drive, access: "read", author });
            if (reader === undefined) return;
            const files = await higgs.tree(reader);
            const read = async (path: string) => decoded(await higgs.read(reader, files.find((file) => file.path === path) ?? files[0]!));
            expect(await read("/a.md")).toBe("a 첫째");
            expect(await read("/b.md")).toBe("b 둘째");
            expect(files.some((file) => file.path === "/c.md")).toBe(false);
        });

        it("지난 commit 으로 연 세션은 그 commit 을 읽고, 같은 base 로 다시 commit 하면 그사이의 변경과 합쳐진다. 닿지 않는 commit 이면 열지 않는다", async () =>
        {
            const higgs = make();
            const drive = fresh();
            const setup = await higgs.open({ drive, access: "read_write", author });
            if (setup === undefined) return;
            const first = await higgs.commit(setup, [await higgs.put(setup, "/a.md", text("옛"))], "처음");
            const old = first.outcome === "committed" ? first.commit : "";
            const later = await higgs.open({ drive, access: "read_write", author });
            if (later === undefined) return;
            await higgs.commit(later, [await higgs.put(later, "/b.md", text("새"))], "나중");

            const past = await higgs.open({ drive, access: "read_write", author, base: old });
            expect(past?.base).toBe(old);
            if (past === undefined) return;
            expect((await higgs.tree(past)).map((file) => file.path)).toEqual(["/a.md"]);
            expect((await higgs.commit(past, [await higgs.put(past, "/a.md", text("다시"))], "다시")).outcome).toBe("committed");

            const reader = await higgs.open({ drive, access: "read", author });
            if (reader === undefined) return;
            expect((await higgs.tree(reader)).map((file) => file.path)).toEqual(["/a.md", "/b.md"]);

            expect(await higgs.open({ drive, access: "read", author, base: "0".repeat(64) })).toBeUndefined();
        });

        it("읽기 세션은 올리거나 commit 하지 못하고, 세션 하나로 두 번 commit 하지 못한다", async () =>
        {
            const higgs = make();
            const drive = fresh();
            const reader = await higgs.open({ drive, access: "read", author });
            if (reader === undefined) return;
            await expect(higgs.put(reader, "/a.md", text("a"))).rejects.toBeInstanceOf(HiggsUnavailable);

            const writer = await higgs.open({ drive, access: "read_write", author });
            if (writer === undefined) return;
            await higgs.commit(writer, [await higgs.put(writer, "/a.md", text("a"))], "한 번");
            await expect(higgs.commit(writer, [{ op: "delete", path: "/a.md" }], "두 번")).rejects.toBeInstanceOf(HiggsUnavailable);
        });

        it("세션을 로그에 찍어도 토큰이 보이지 않는다", async () =>
        {
            const higgs = make();
            const opened = await higgs.open({ drive: fresh(), access: "read", author });
            expect(opened?.token.length).toBeGreaterThan(0);
            expect(JSON.stringify(opened)).not.toContain(opened?.token ?? "?");
            expect(Object.keys(opened ?? {})).not.toContain("token");
        });
    });
};

contract("시험용 Higgs", fakeHiggs);

describe("배포의 Higgs", () =>
{
    it("HIGGS_URL 과 서비스 키가 함께 있어야 Higgs 를 켠다 - 하나만 있으면 native 로 남는다", () =>
    {
        expect(higgsInstallFromEnv({})).toBeUndefined();
        expect(higgsInstallFromEnv({ HIGGS_URL: "http://higgs.test" })).toBeUndefined();
        expect(higgsInstallFromEnv({ HIGGS_SERVICE_KEY: SERVICE_KEY })).toBeUndefined();
        expect(higgsInstallFromEnv({ HIGGS_URL: "http://higgs.test", HIGGS_SERVICE_KEY: SERVICE_KEY })).toBeDefined();
    });

    it("드라이브 이름의 배포 머리는 HIGGS_DRIVE_PREFIX 이고 없으면 local- 이다 - 로컬 · 미리 보기 · 프로덕션이 같은 Higgs 를 써도 겹치지 않는다", () =>
    {
        const env = { HIGGS_URL: "http://higgs.test", HIGGS_SERVICE_KEY: SERVICE_KEY };

        expect(higgsInstallFromEnv(env)?.prefix).toBe("local-");
        expect(higgsInstallFromEnv({ ...env, HIGGS_DRIVE_PREFIX: "prod-" })?.prefix).toBe("prod-");
    });

    it("넣은 Higgs 는 커널의 설정에 실리지만 서비스 키는 설정의 JSON 에 없다 - 서버 기록에 설정을 찍어도 키가 새지 않는다", () =>
    {
        expect(kernelEnv({ PATH: process.env.PATH }).higgs).toBeUndefined();

        installHiggs(higgsInstallFromEnv({ HIGGS_URL: "http://higgs.test", HIGGS_SERVICE_KEY: SERVICE_KEY }));

        try
        {
            const env = kernelEnv({ PATH: process.env.PATH });

            expect(env.higgs?.prefix).toBe("local-");
            expect(JSON.stringify(env)).not.toContain(SERVICE_KEY);
        }
        finally
        {
            installHiggs(undefined);
        }
    });
});

const bin = process.env.HIGGS_BIN;
if (bin !== undefined && existsSync(bin))
{
    let child: ChildProcess | undefined;
    let url = "";
    beforeAll(async () =>
    {
        const port = await freePort();
        url = `http://127.0.0.1:${port}`;
        // 메모리 저장소로 띄운다(HIGGS_DATABASE_URL 을 넘기지 않는다)
        const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("HIGGS_")));
        child = spawn(bin, [], { env: { ...env, HIGGS_ADDR: `127.0.0.1:${port}`, HIGGS_SECRET: "s".repeat(40), HIGGS_SERVICE_KEYS: `harmony=${SERVICE_KEY}` }, stdio: "ignore" });
        for (let tries = 0; tries < 100; tries += 1)
        {
            try
            {
                await fetch(`${url}/v1/tree`);
                return;
            }
            catch
            {
                await new Promise((done) => setTimeout(done, 50));
            }
        }
        throw new Error(`Higgs 서버(${bin})가 뜨지 않았어요`);
    });
    afterAll(() =>
    {
        child?.kill();
    });
    contract("진짜 Higgs 서버", () => higgsHttp({ url, serviceKey: SERVICE_KEY }));
}
