import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { storeContract } from "@os-playground/agents/contract";

import { fileStore } from "./file-store";

const scratch = mkdtempSync(join(tmpdir(), "store-file-"));

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

storeContract("파일", async () => fileStore(mkdtempSync(join(scratch, "ledger-"))));

describe("파일 장부", () =>
{
    it("다시 열어도 세션 · 사건 · 정의가 그대로 돌아온다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "reopen-"));
        const tenantId = "00000000-0000-4000-8000-0000000000aa";
        const first = fileStore(dir);

        await first.ensureTenant({ id: tenantId, name: "가" });
        await first.createSession({ id: "11111111-1111-4111-8111-111111111111", tenantId, header: { kind: "header", version: 1, prompt: "하나", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-04T00:00:00.000Z" });
        await first.appendEvent("11111111-1111-4111-8111-111111111111", { kind: "event", at: 1, event: { kind: "user.said", text: "하나" } }, "2026-11-04T00:00:01.000Z");

        const reopened = fileStore(dir);

        expect((await reopened.getSession(tenantId, "11111111-1111-4111-8111-111111111111"))?.updatedAt).toBe("2026-11-04T00:00:01.000Z");
        expect(await reopened.readEvents("11111111-1111-4111-8111-111111111111")).toEqual([{ kind: "event", at: 1, event: { kind: "user.said", text: "하나" } }]);
    });
});
