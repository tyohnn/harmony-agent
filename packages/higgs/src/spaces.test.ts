import { describe, expect, it } from "vitest";

import { memoryHiggsStore } from "./memory-store";
import { higgsSpaces } from "./spaces";
import type { HiggsChange, HiggsSession, HiggsSpaces } from "./types";

/** 시나리오: 메모리 저장소 위에서 세션을 열고 쓰고 합친다. 시각과 세션 번호는 시험이 준다 */
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const read = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const author = { actor: "agent:1" };

const setup = (): { readonly spaces: HiggsSpaces; readonly open: (base?: string) => Promise<HiggsSession> } =>
{
    let n = 0;
    const spaces = higgsSpaces({ store: memoryHiggsStore(), now: () => "2026-11-26T01:00:00.000Z", newId: () => `session-${(n += 1)}` });
    const open = async (base?: string): Promise<HiggsSession> =>
    {
        const session = await spaces.open({ drive: "p1", access: "read_write", author, ...(base === undefined ? {} : { base }) });

        if (session === undefined)
        {
            throw new Error("세션이 열려야 한다");
        }

        return session;
    };

    return { spaces, open };
};

/** 한 세션에서 파일들을 쓰고 commit 한다 */
const write = async (spaces: HiggsSpaces, session: HiggsSession, files: Record<string, string | null>): Promise<Awaited<ReturnType<HiggsSpaces["commit"]>>> =>
{
    const changes: Array<HiggsChange> = [];

    for (const [path, body] of Object.entries(files))
    {
        changes.push(body === null ? { op: "delete", path } : await spaces.put(session, path, text(body)));
    }

    return spaces.commit(session, changes, "턴");
};

const contents = async (spaces: HiggsSpaces, session: HiggsSession): Promise<Record<string, string>> =>
{
    const out: Record<string, string> = {};

    for (const file of await spaces.tree(session))
    {
        out[file.path] = read(await spaces.read(session, file));
    }

    return out;
};

describe("Higgs 세션", () =>
{
    it("세션은 연 순간의 main 을 base 로 고정한다", async () =>
    {
        const { spaces, open } = setup();
        const early = await open();

        await write(spaces, await open(), { "/a.md": "새 글\n" });

        expect(await spaces.tree(early)).toEqual([]);
        expect(await contents(spaces, await open())).toEqual({ "/a.md": "새 글\n" });
    });

    it("main 에서 닿지 않는 base 로는 세션을 열지 않는다", async () =>
    {
        const { spaces, open } = setup();
        const first = await open();

        expect(await spaces.open({ drive: "p1", access: "read", author, base: first.base })).toBeDefined();
        expect(await spaces.open({ drive: "p1", access: "read", author, base: "0".repeat(64) })).toBeUndefined();
        expect(await spaces.open({ drive: "다른 드라이브", access: "read", author, base: first.base })).toBeUndefined();
    });

    it("바뀐 것이 없으면 unchanged 이고 commit 을 남기지 않는다", async () =>
    {
        const { spaces, open } = setup();
        const session = await open();

        expect(await write(spaces, session, {})).toEqual({ outcome: "unchanged", head: session.base });
        expect((await open()).base).toBe(session.base);
    });

    it("그사이 main 이 움직이지 않았으면 그대로 commit 한다", async () =>
    {
        const { spaces, open } = setup();
        const outcome = await write(spaces, await open(), { "/표.csv": "a,b\n1,2\n" });

        expect(outcome.outcome).toBe("committed");
        expect((await open()).base).toBe(outcome.outcome === "committed" ? outcome.commit : "");
    });

    it("그사이 main 이 움직였으면 서로 다른 파일은 합쳐 commit 한다", async () =>
    {
        const { spaces, open } = setup();
        const [left, right] = [await open(), await open()];

        await write(spaces, left, { "/왼쪽.txt": "왼\n" });

        expect((await write(spaces, right, { "/오른쪽.txt": "오\n" })).outcome).toBe("committed");
        expect(await contents(spaces, await open())).toEqual({ "/왼쪽.txt": "왼\n", "/오른쪽.txt": "오\n" });
    });

    it("같은 CSV 의 다른 칸을 고친 둘은 합쳐진다", async () =>
    {
        const { spaces, open } = setup();

        await write(spaces, await open(), { "/재고.csv": "이름,수량\n사과,1\n배,2\n" });

        const [left, right] = [await open(), await open()];

        await write(spaces, left, { "/재고.csv": "이름,수량\n사과,3\n배,2\n" });

        expect((await write(spaces, right, { "/재고.csv": "이름,수량\n사과,1\n배,5\n" })).outcome).toBe("committed");
        expect(await contents(spaces, await open())).toEqual({ "/재고.csv": "이름,수량\n사과,3\n배,5\n" });
    });

    it("같은 칸을 다르게 고친 둘은 conflicted 이고 내 commit 은 따로 남는다", async () =>
    {
        const { spaces, open } = setup();

        await write(spaces, await open(), { "/재고.csv": "이름,수량\n사과,1\n" });

        const [left, right] = [await open(), await open()];

        await write(spaces, left, { "/재고.csv": "이름,수량\n사과,3\n" });

        const outcome = await write(spaces, right, { "/재고.csv": "이름,수량\n사과,4\n", "/메모.md": "내 글\n" });

        expect(outcome.outcome).toBe("conflicted");
        expect(outcome.outcome === "conflicted" && outcome.conflicts).toEqual([{ path: "/재고.csv", kind: "content" }]);
        expect(await contents(spaces, await open())).toEqual({ "/재고.csv": "이름,수량\n사과,3\n" });

        const mine = await spaces.open({ drive: "p1", access: "read", author, base: outcome.outcome === "conflicted" ? outcome.mine : "" });

        expect(mine).toBeUndefined();
    });

    it("한쪽이 지운 파일을 다른 쪽이 고치면 delete_modify 충돌이다", async () =>
    {
        const { spaces, open } = setup();

        await write(spaces, await open(), { "/a.txt": "처음\n" });

        const [left, right] = [await open(), await open()];

        await write(spaces, left, { "/a.txt": null });

        const outcome = await write(spaces, right, { "/a.txt": "고침\n" });

        expect(outcome.outcome === "conflicted" && outcome.conflicts).toEqual([{ path: "/a.txt", kind: "delete_modify" }]);
    });

    it("세션 하나에 commit 은 한 번뿐이다", async () =>
    {
        const { spaces, open } = setup();
        const session = await open();

        await write(spaces, session, { "/a.txt": "하나\n" });

        await expect(write(spaces, session, { "/b.txt": "둘\n" })).rejects.toThrow("세션");
    });

    it("읽기 세션은 올리거나 commit 하지 못한다", async () =>
    {
        const { spaces } = setup();
        const session = await spaces.open({ drive: "p1", access: "read", author });

        await expect(spaces.put(session!, "/a.txt", text("a"))).rejects.toThrow("읽기");
        await expect(spaces.commit(session!, [{ op: "delete", path: "/a.txt" }], "턴")).rejects.toThrow("읽기");
    });

    it("세션을 로그에 찍어도 세션 번호가 보이지 않는다", async () =>
    {
        const { open } = setup();
        const session = await open();

        expect(session.token.length).toBeGreaterThan(0);
        expect(JSON.stringify(session)).not.toContain(session.token);
        expect(Object.keys(session)).not.toContain("token");
    });

    it("읽은 바이트의 해시가 파일과 다르면 읽기를 거절한다", async () =>
    {
        const { spaces, open } = setup();
        const session = await open();
        const change = await spaces.put(session, "/a.txt", text("진짜\n"));

        if (change.op !== "put")
        {
            throw new Error("put 이어야 한다");
        }

        await expect(spaces.read(session, { path: "/a.txt", hash: "0".repeat(64), size: change.size, chunks: change.chunks })).rejects.toThrow();
    });

    it("세션의 base 에 없는 파일은 읽지 않는다 - 다른 드라이브의 조각 해시를 알아도 그 바이트를 읽지 못한다", async () =>
    {
        const { spaces, open } = setup();

        await write(spaces, await open(), { "/비밀.txt": "p1 의 것\n" });

        const [secret] = await spaces.tree(await open());
        const other = await spaces.open({ drive: "p2", access: "read", author });

        if (secret === undefined || other === undefined)
        {
            throw new Error("파일과 세션이 있어야 한다");
        }

        await expect(spaces.read(other, secret)).rejects.toThrow("이 세션의 base 에 없는 파일");
    });

    it("이 세션이 올리지 않은 파일의 변경은 commit 하지 않는다 - 다른 드라이브의 해시를 지어 넣어도 내 드라이브에 붙지 않는다", async () =>
    {
        const { spaces, open } = setup();

        await write(spaces, await open(), { "/비밀.txt": "p1 의 것\n" });

        const [secret] = await spaces.tree(await open());
        const other = await spaces.open({ drive: "p2", access: "read_write", author });

        if (secret === undefined || other === undefined)
        {
            throw new Error("파일과 세션이 있어야 한다");
        }

        await expect(spaces.commit(other, [{ op: "put", ...secret }], "턴")).rejects.toThrow("이 세션이 올린 파일이 아닙니다");
    });

    it("큰 파일은 여러 조각으로 저장하고 그대로 읽어 낸다", async () =>
    {
        const { spaces, open } = setup();
        const bytes = new Uint8Array(3 * 1024 * 1024).map((_, index) => (index * 7919) % 251);
        const session = await open();
        const change = await spaces.put(session, "/큰.bin", bytes);

        await spaces.commit(session, [change], "턴");

        const next = await open();
        const [file] = await spaces.tree(next);

        expect(file?.chunks.length).toBeGreaterThan(1);
        expect(Buffer.from(await spaces.read(next, file!)).equals(Buffer.from(bytes))).toBe(true);
    });
});
