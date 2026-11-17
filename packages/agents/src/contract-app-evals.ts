import type { EvalRun, NewEvalCase } from "@os-playground/apps";
import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 평가 케이스와 평가 실행(7d-4). `storeContract` 가 같은 그룹 안에서 호출한다.
 *
 * ⚠ 전역 표라 테스트마다 패키지 · 버전을 새로 짓는다.
 */
const fresh = (): string => crypto.randomUUID();

const ready = async (make: () => Promise<Store>): Promise<{ readonly store: Store; readonly bundleId: string; readonly versionId: string }> =>
{
    const store = await make();
    const publisherId = fresh();
    const bundleId = fresh();
    const appId = `e-${fresh().slice(0, 8)}`;

    await store.savePublisher({ id: publisherId, userId: fresh(), displayName: "개발자", now: "2026-11-06T00:00:00.000Z" });
    await store.saveBundle({ id: bundleId, appId, publisherId, now: "2026-11-06T00:00:00.000Z" });

    const added = await store.addVersion({
        id: fresh(),
        bundleId,
        hash: fresh(),
        read: { appId, version: "1.0.0", displayName: "카드", prompts: [], server: { name: "todo", url: "https://todo.example.com/mcp" }, permissions: [], webhookEvents: [], skills: [] },
        skillFiles: {},
        now: "2026-11-06T00:00:00.000Z",
    });

    return { store, bundleId, versionId: added?.version.id ?? "" };
};

const evalCase = (bundleId: string, now: string, extra: Partial<NewEvalCase> = {}): NewEvalCase => ({
    id: fresh(),
    bundleId,
    kind: "positive",
    prompt: "카드 보여 줘",
    expectation: "카드 목록",
    expectTools: ["list_cards"],
    source: "manual",
    now,
    ...extra,
});

export const appEvalContract = (make: () => Promise<Store>): void =>
{
    it("평가 케이스는 패키지의 것이고 만든 차례로 읽히며, 다시 적으면 만든 때를 두고, 다른 패키지의 번호로는 삭제하지 못한다", async () =>
    {
        const { store, bundleId } = await ready(make);
        const first = evalCase(bundleId, "2026-11-06T01:00:00.000Z");
        const second = evalCase(bundleId, "2026-11-06T02:00:00.000Z", { kind: "negative", expectTools: [], source: "review" });
        const { now: _now, ...fields } = first;

        expect(await store.saveEvalCase(first)).toEqual({ ...fields, createdAt: "2026-11-06T01:00:00.000Z" });
        await store.saveEvalCase(second);
        expect(await store.saveEvalCase({ ...first, prompt: "카드 목록", now: "2026-11-06T03:00:00.000Z" })).toMatchObject({ prompt: "카드 목록", createdAt: "2026-11-06T01:00:00.000Z" });
        expect((await store.listEvalCases(bundleId)).map((row) => row.id)).toEqual([first.id, second.id]);
        expect(await store.listEvalCases(fresh())).toEqual([]);
        expect(await store.deleteEvalCase(fresh(), first.id)).toBe(false);
        expect(await store.deleteEvalCase(bundleId, first.id)).toBe(true);
        expect((await store.listEvalCases(bundleId)).map((row) => row.id)).toEqual([second.id]);
    });

    it("평가 실행은 번호마다 한 줄이고 다시 적으면 바뀌며, 결과를 받은 그대로 돌려주고, 최근에 시작한 것이 앞이다", async () =>
    {
        const { store, bundleId, versionId } = await ready(make);
        const running: EvalRun = { id: fresh(), bundleId, versionId, runner: "scripted", status: "running", startedAt: "2026-11-06T01:00:00.000Z", results: [] };
        const done: EvalRun = {
            ...running,
            status: "done",
            finishedAt: "2026-11-06T01:01:00.000Z",
            results: [{ caseId: fresh(), passed: false, reasons: ["list_cards가 실패했어요."], outcome: { toolsCalled: ["list_cards"], failedTools: ["list_cards"], answer: "답" } }],
        };
        const later: EvalRun = { ...running, id: fresh(), startedAt: "2026-11-06T02:00:00.000Z" };

        expect(await store.saveEvalRun(running)).toEqual(running);
        expect(await store.saveEvalRun(done)).toEqual(done);
        await store.saveEvalRun(later);
        expect(await store.getEvalRun(running.id)).toEqual(done);
        expect(await store.getEvalRun(fresh())).toBeUndefined();
        expect((await store.listEvalRuns(bundleId)).map((row) => row.id)).toEqual([later.id, running.id]);
    });
};
