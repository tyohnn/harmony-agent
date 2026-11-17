import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { EvalOutcome } from "@os-playground/apps";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addEvalCase, evalSet, importReviewCases, removeEvalCase, runEval } from "./app-evals";
import { kernelEnv, kernelFor, type KernelConfig } from "./config";
import type { CaseRunner } from "./eval-runners";

/**
 * 콘솔의 평가(7d-4). 실물 모델은 호출하지 않는다. 실행기는 이 테스트가 넘기는 가짜이고, 프로필 · 패키지 · 버전 · 제출은 DB 에 바로 적는다.
 */
let root = "";

const TENANT = "00000000-0000-4000-8000-0000000000e1";

const person = (userId: string = crypto.randomUUID()): KernelConfig =>
    kernelFor(TENANT, { kind: "person", userId, role: "owner", name: "개발자" }, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-evals-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

/** 프로필 · 패키지 · 버전 하나와 테스트 케이스가 든 제출 하나를 세운 개발자 */
const developer = async (): Promise<{ readonly config: KernelConfig; readonly appId: string; readonly versionId: string }> =>
{
    const userId = crypto.randomUUID();
    const config = person(userId);
    const publisherId = crypto.randomUUID();
    const bundleId = crypto.randomUUID();
    const appId = `ev-${crypto.randomUUID().slice(0, 8)}`;
    const now = "2026-11-06T00:00:00.000Z";

    await config.store.savePublisher({ id: publisherId, userId, displayName: "개발자", now });
    await config.store.saveBundle({ id: bundleId, appId, publisherId, now });

    const added = await config.store.addVersion({
        id: crypto.randomUUID(),
        bundleId,
        hash: crypto.randomUUID(),
        read: { appId, version: "1.0.0", displayName: "카드", prompts: [], server: { name: "todo", url: "https://todo.example.com/mcp" }, permissions: [], webhookEvents: [], skills: [] },
        skillFiles: {},
        now,
    });
    const versionId = added?.version.id ?? "";

    await config.store.saveSubmission({
        id: crypto.randomUUID(),
        bundleId,
        versionId,
        publisherId,
        status: "submitted",
        review: { positive: [{ prompt: "카드 보여 줘", tool: "list_cards", expected: "카드 목록" }], negative: [{ prompt: "날씨 알려 줘", expected: "나서지 않는다" }], releaseNotes: "첫 버전" },
        checks: [],
        needsReviewer: true,
        now,
    });

    return { config, appId, versionId };
};

/** 말마다 정해 둔 결과를 내는 실행기 */
const fake = (answers: Readonly<Record<string, EvalOutcome>>): CaseRunner => ({
    kind: "scripted",
    run: async (evalCase) => answers[evalCase.prompt] ?? { toolsCalled: [], failedTools: [], answer: "" },
});

describe("콘솔의 평가", () =>
{
    it("제출의 테스트 케이스를 한 번만 담고, 손으로 담는 케이스는 같은 말이면 409 이며, 남의 앱에는 담지 못한다", async () =>
    {
        const dev = await developer();

        // ⚠ 케이스는 만든 때로 정렬한다. 실제 시계를 쓰면 같은 밀리초에 담겨 턴이 id 로 갈린다. 때를 못 박아 턴을 고정한다
        const at = new Date("2026-11-06T00:00:00.000Z");
        const later = new Date(at.getTime() + 1000);

        expect(await importReviewCases(dev.appId, dev.config, at)).toBe(2);
        expect(await importReviewCases(dev.appId, dev.config, at)).toBe(0);
        expect(await addEvalCase(dev.appId, { kind: "positive", prompt: "카드 만들어 줘", expectTools: ["add_card"] }, "manual", dev.config, later)).toMatchObject({ ok: true, evalCase: { source: "manual", expectTools: ["add_card"] } });
        expect(await addEvalCase(dev.appId, { kind: "positive", prompt: "카드 보여 줘" }, "message", dev.config)).toMatchObject({ ok: false, status: 409 });
        expect(await addEvalCase(dev.appId, { kind: "positive", prompt: "" }, "manual", dev.config)).toMatchObject({ ok: false, status: 400 });
        expect(await addEvalCase(dev.appId, { kind: "positive", prompt: "x" }, "manual", person())).toMatchObject({ ok: false, status: 404 });

        const set = await evalSet(dev.appId, dev.config);

        expect(set?.cases.map((row) => [row.kind, row.prompt, row.source])).toEqual([["positive", "카드 보여 줘", "review"], ["negative", "날씨 알려 줘", "review"], ["positive", "카드 만들어 줘", "manual"]]);
        expect(await removeEvalCase(dev.appId, set?.cases[2]?.id ?? "", person())).toBe(false);
        expect(await removeEvalCase(dev.appId, set?.cases[2]?.id ?? "", dev.config)).toBe(true);
        expect(await evalSet(dev.appId, person())).toBeUndefined();
    });

    it("버전에 실행하면 케이스마다 판정하고, 다음 실행은 지난 실행과 비교해 새로 떨어진 케이스를 알린다", async () =>
    {
        const dev = await developer();

        await importReviewCases(dev.appId, dev.config);

        const first = await runEval(dev.appId, dev.versionId, fake({ "카드 보여 줘": { toolsCalled: ["list_cards"], failedTools: [], answer: "카드 셋" }, "날씨 알려 줘": { toolsCalled: [], failedTools: [], answer: "모르겠어요" } }), dev.config, () => new Date("2026-11-06T01:00:00.000Z"));

        expect(first).toMatchObject({ ok: true, run: { status: "done", runner: "scripted" } });
        expect(first.ok ? first.run.results.map((row) => row.passed) : []).toEqual([true, true]);

        await runEval(dev.appId, dev.versionId, fake({ "카드 보여 줘": { toolsCalled: ["list_cards"], failedTools: ["list_cards"], answer: "" }, "날씨 알려 줘": { toolsCalled: [], failedTools: [], answer: "" } }), dev.config, () => new Date("2026-11-06T02:00:00.000Z"));

        const set = await evalSet(dev.appId, dev.config);
        const latest = set?.runs[0];
        const cardCase = set?.cases.find((row) => row.prompt === "카드 보여 줘")?.id ?? "";

        expect(latest?.summary).toEqual({ total: 2, passed: 1, failed: 1 });
        expect(latest?.changes[cardCase]).toBe("new-fail");
        expect(latest?.versionLabel).toBe("1.0.0");
        expect(set?.runs).toHaveLength(2);
    });

    it("실행기가 없으면(재생 모드) 409, 케이스가 없으면 400, 남의 버전이면 404 다", async () =>
    {
        const dev = await developer();
        const other = await developer();

        expect(await runEval(dev.appId, dev.versionId, undefined, dev.config)).toMatchObject({ ok: false, status: 409 });
        expect(await runEval(dev.appId, dev.versionId, fake({}), dev.config)).toMatchObject({ ok: false, status: 400 });
        expect(await runEval(dev.appId, other.versionId, fake({}), dev.config)).toMatchObject({ ok: false, status: 404 });
    });
});
