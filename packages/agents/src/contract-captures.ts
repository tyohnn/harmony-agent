import { expect, it } from "vitest";

import { coordinatorIn } from "./contract-fixtures";
import type { NewCapture } from "./memory-capture";
import type { Store } from "./store";

/**
 * DB 계약 가운데 메모리의 날것(capture, 2026-11-06). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 키가 하나인지 · 그 조직의 고용한 에이전트인지 · 한 날것을 한 번만 내주는지만 지킨다. 어느 자리에 정리할지는 도메인의 `compileTargets` 가 판정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-06T04:${String(minute).padStart(2, "0")}:00.000Z`;

const turn = (instanceId: string | undefined, originRef: string, minute: number): NewCapture => ({
    id: id(),
    kind: "thread_turn",
    text: "사람: 보고서는 해요체로\n\n에이전트: 알겠어요",
    source: { type: "turn", sessionId: id(), turn: 0, threadId: id() },
    audience: { kind: "channel", channel: { kind: "project", projectId: id() } },
    ...(instanceId === undefined ? {} : { instanceId }),
    originRef,
    createdAt: at(minute),
});

export const captureContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("날것은 기다림으로 쌓이고, 같은 키는 다시 쌓이지 않으며, 남의 조직의 고용한 에이전트는 받지 않는다", async () =>
    {
        const store = await ready();
        const copy = await coordinatorIn(store, A, "카피");
        const first = await store.addCapture(A, turn(copy.instanceId, "turn:s:0", 1));

        expect(first).toMatchObject({ tenantId: A, status: "pending", attempts: 0, originRef: "turn:s:0", instanceId: copy.instanceId, kind: "thread_turn" });
        expect(first?.audience.kind).toBe("channel");
        expect(await store.addCapture(A, turn(copy.instanceId, "turn:s:0", 2))).toBeUndefined();
        expect(await store.addCapture(B, turn(copy.instanceId, "turn:s:9", 2))).toBeUndefined();
        expect(await store.addCapture(B, turn(undefined, "turn:s:0", 2))).toMatchObject({ tenantId: B });
        expect((await store.listCaptures(A)).map((each) => each.originRef)).toEqual(["turn:s:0"]);
    });

    it("파일의 날것은 고용한 에이전트 없이 쌓이고 출처와 청중을 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const space = { kind: "project", projectId: id() } as const;
        const saved = await store.addCapture(A, {
            id: id(),
            kind: "file",
            source: { type: "file", space, path: "briefs/가을.md", fileId: id(), version: 2 },
            audience: { kind: "channel", channel: { kind: "project", projectId: space.projectId } },
            originRef: `file:${id()}:2`,
            createdAt: at(3),
        });

        expect(saved?.source).toMatchObject({ type: "file", space, path: "briefs/가을.md", version: 2 });
        expect(saved?.instanceId).toBeUndefined();
        expect(saved?.text).toBeUndefined();
    });

    it("잡기는 오래된 차례로 상한까지 내주고, 한 날것을 두 번 내주지 않으며, 잡은 횟수를 올린다", async () =>
    {
        const store = await ready();
        const tenant = A;
        const refs = [id(), id(), id()];

        // ⚠ 앞선 계약이 남긴 기다리는 날것을 먼저 잡아 둔다. 같은 조직을 함께 쓰는 DB(Postgres)에서도 이 계약의 날것만 센다
        await store.claimCaptures(tenant, { limit: 1_000, now: at(9), staleBefore: at(0) });

        for (const [minute, ref] of refs.entries())
        {
            await store.addCapture(tenant, turn(undefined, ref, 10 + minute));
        }

        const [left, right] = await Promise.all([
            store.claimCaptures(tenant, { limit: 2, now: at(20), staleBefore: at(0) }),
            store.claimCaptures(tenant, { limit: 2, now: at(20), staleBefore: at(0) }),
        ]);
        const claimed = [...left, ...right].filter((each) => refs.includes(each.originRef));

        expect(new Set(claimed.map((each) => each.id)).size).toBe(claimed.length);
        expect(claimed.map((each) => each.originRef).sort()).toEqual([...refs].sort());
        expect(claimed.every((each) => each.status === "compiling" && each.attempts === 1 && each.claimedAt === at(20))).toBe(true);
        expect((await store.claimCaptures(tenant, { limit: 10, now: at(21), staleBefore: at(0) })).filter((each) => refs.includes(each.originRef))).toEqual([]);
    });

    it("오래 끝나지 않은 잡기는 다시 잡히고, 끝내기는 잡은 때가 같은 줄만 바꾼다", async () =>
    {
        const store = await ready();
        const ref = id();
        const saved = await store.addCapture(A, turn(undefined, ref, 30));
        const mine = (list: ReadonlyArray<{ readonly originRef: string }>): boolean => list.some((each) => each.originRef === ref);

        expect(mine(await store.claimCaptures(A, { limit: 100, now: at(31), staleBefore: at(0) }))).toBe(true);

        const again = (await store.claimCaptures(A, { limit: 100, now: at(45), staleBefore: at(35) })).find((each) => each.originRef === ref);

        expect(again).toMatchObject({ attempts: 2, claimedAt: at(45) });
        expect(await store.settleCapture(A, saved?.id ?? "", { claimedAt: at(31), status: "completed", now: at(46) })).toBe(false);
        expect(await store.settleCapture(B, saved?.id ?? "", { claimedAt: at(45), status: "completed", now: at(46) })).toBe(false);
        expect(await store.settleCapture(A, saved?.id ?? "", { claimedAt: at(45), status: "pending", now: at(46), error: "모델이 답하지 않았어요" })).toBe(true);

        const back = (await store.listCaptures(A, { status: "pending", limit: 100 })).find((each) => each.originRef === ref);

        expect(back).toMatchObject({ status: "pending", attempts: 2, error: "모델이 답하지 않았어요", updatedAt: at(46) });
        expect(mine(await store.claimCaptures(A, { limit: 100, now: at(47), staleBefore: at(0) }))).toBe(true);
        expect(await store.settleCapture(A, saved?.id ?? "", { claimedAt: at(47), status: "completed", now: at(48) })).toBe(true);
        expect(await store.settleCapture(A, saved?.id ?? "", { claimedAt: at(47), status: "failed", now: at(49) })).toBe(false);

        const done = (await store.listCaptures(A, { status: "completed", limit: 100 })).find((each) => each.originRef === ref);

        expect(done?.status).toBe("completed");
        expect(done?.text).toBeUndefined();
        expect(back?.text).toBe(saved?.text);
        expect(done?.error).toBeUndefined();
        expect((await store.listCaptures(B, { limit: 100 })).some((each) => each.originRef === ref)).toBe(false);
    });
};
