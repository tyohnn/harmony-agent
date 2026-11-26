import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { HiggsCommit, HiggsStore } from "./store";

/**
 * 저장 포트의 계약. 메모리 구현과 Postgres 구현이 같은 장면을 지난다.
 *
 * ⚠ 장면마다 드라이브 이름을 새로 지어 서로 섞이지 않는다. Postgres 는 표를 비우지 않고 함께 쓴다.
 */
const hex = (value: string): string => createHash("sha256").update(value).digest("hex");

const fresh = (): string => `drive-${crypto.randomUUID()}`;

const commitOf = (drive: string, name: string, parents: ReadonlyArray<string>, session?: string): HiggsCommit => ({
    id: hex(`${drive}:${name}`),
    drive,
    parents,
    files: { "/a.txt": { hash: hex(name), size: 1, chunks: [{ hash: hex(name), size: 1 }] } },
    author: "agent:1",
    message: name,
    ...(session === undefined ? {} : { session }),
    createdAt: "2026-11-26T01:00:00.000Z",
});

export const higgsStoreContract = (name: string, make: () => HiggsStore): void =>
{
    describe(`${name}: Higgs 저장 포트`, () =>
    {
        it("조각은 내용의 해시로 저장되고 같은 해시는 한 번만 저장된다", async () =>
        {
            const store = make();
            const bytes = new TextEncoder().encode(`조각 ${crypto.randomUUID()}`);
            const hash = createHash("sha256").update(bytes).digest("hex");

            await store.putChunks([{ hash, bytes }]);
            await store.putChunks([{ hash, bytes }]);

            expect(await store.chunk(hash)).toEqual(bytes);
            expect(await store.chunk(hex("없는 조각"))).toBeUndefined();
        });

        it("commit 은 이름으로 꺼내고 같은 이름을 다시 넣어도 처음 것이 남는다", async () =>
        {
            const store = make();
            const drive = fresh();
            const first = commitOf(drive, "처음", []);

            expect(await store.putCommit(first)).toBe("stored");
            expect(await store.putCommit({ ...first, message: "바꿈" })).toBe("stored");
            expect(await store.commit(first.id)).toEqual(first);
            expect(await store.commit(hex("없는 commit"))).toBeUndefined();
        });

        it("세션 하나는 commit 을 한 번만 넣는다", async () =>
        {
            const store = make();
            const drive = fresh();
            const session = crypto.randomUUID();

            expect(await store.putCommit(commitOf(drive, "하나", [], session))).toBe("stored");
            expect(await store.putCommit(commitOf(drive, "둘", [], session))).toBe("session_used");
        });

        it("head 는 기대한 값일 때만 바뀐다", async () =>
        {
            const store = make();
            const drive = fresh();
            const root = commitOf(drive, "뿌리", []);
            const next = commitOf(drive, "다음", [root.id]);
            const at = "2026-11-26T01:00:00.000Z";

            await store.putCommit(root);
            await store.putCommit(next);

            expect(await store.head(drive)).toBeUndefined();
            expect(await store.moveHead(drive, undefined, root.id, at)).toBe(true);
            expect(await store.moveHead(drive, undefined, next.id, at)).toBe(false);
            expect(await store.moveHead(drive, next.id, next.id, at)).toBe(false);
            expect(await store.moveHead(drive, root.id, next.id, at)).toBe(true);
            expect(await store.head(drive)).toBe(next.id);
            expect(await store.head(fresh())).toBeUndefined();
        });

        it("조상은 부모를 따라 닿는 commit 이고 merge 의 두 부모를 모두 본다", async () =>
        {
            const store = make();
            const drive = fresh();
            const root = commitOf(drive, "뿌리", []);
            const left = commitOf(drive, "왼쪽", [root.id]);
            const right = commitOf(drive, "오른쪽", [root.id]);
            const joined = commitOf(drive, "합침", [left.id, right.id]);

            for (const commit of [root, left, right, joined])
            {
                await store.putCommit(commit);
            }

            expect(await store.reaches(joined.id, joined.id)).toBe(true);
            expect(await store.reaches(joined.id, right.id)).toBe(true);
            expect(await store.reaches(joined.id, root.id)).toBe(true);
            expect(await store.reaches(left.id, right.id)).toBe(false);
            expect(await store.reaches(root.id, joined.id)).toBe(false);
        });
    });
};
