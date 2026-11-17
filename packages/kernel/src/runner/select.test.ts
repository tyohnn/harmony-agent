import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { runnerKind } from "./kind";
import { requiredHosts, runnerHost, sandboxPrefix, sandboxRegion } from "./select";

/**
 * 실행기 어댑터 선택하기(`KERNEL_RUNNER`)와 샌드박스 어댑터의 배선(실행 구조 C-6).
 */
const temp = mkdtempSync(join(tmpdir(), "os-playground-select-"));

afterAll(() => rmSync(temp, { recursive: true, force: true }));

describe("실행기 어댑터 선택하기", () =>
{
    it("KERNEL_RUNNER 가 없으면 Vercel 에서는 샌드박스, 로컬에서는 자식 프로세스다", () =>
    {
        expect(runnerKind({ VERCEL: "1" })).toBe("sandbox");
        expect(runnerKind({})).toBe("process");
    });

    it("KERNEL_RUNNER 가 sandbox · inline · process 면 그대로 따른다", () =>
    {
        expect(runnerKind({ VERCEL: "1", KERNEL_RUNNER: "inline" })).toBe("inline");
        expect(runnerKind({ KERNEL_RUNNER: "sandbox" })).toBe("sandbox");
        expect(runnerKind({ VERCEL: "1", KERNEL_RUNNER: "process" })).toBe("process");
    });

    it("샌드박스 어댑터만 자리마다 기계를 나눈다", () =>
    {
        expect(runnerHost({ root: temp }, { KERNEL_RUNNER: "sandbox" }).isolatesSeats).toBe(true);
        expect(runnerHost({ root: temp }, { KERNEL_RUNNER: "inline" }).isolatesSeats).not.toBe(true);
        expect(runnerHost({ root: temp }, { KERNEL_RUNNER: "process" }).isolatesSeats).not.toBe(true);
    });

    it("고정 주소의 브라우저(키를 확인하지 않는다)는 Vercel 밖의 같은 프로세스 · 자식 프로세스 어댑터에서만 쓴다", async () =>
    {
        const seat = { key: "d1/dm:u1" };
        const request = { viewer: { hash: "a".repeat(64), expiresAt: 2_000 }, now: 1_000 };
        const fixed = runnerHost({ root: temp }, { KERNEL_RUNNER: "process", KERNEL_BROWSER_STREAM_URL: "ws://127.0.0.1:9223" }).browser;

        expect(await fixed?.open(seat, request)).toEqual({ kind: "ready", url: "ws://127.0.0.1:9223" });
        expect(runnerHost({ root: temp }, { KERNEL_RUNNER: "inline" }).browser).toBeUndefined();
        expect(runnerHost({ root: temp }, { VERCEL: "1", KERNEL_RUNNER: "process", KERNEL_BROWSER_STREAM_URL: "ws://127.0.0.1:9223" }).browser).toBeUndefined();
    });

    it("실행기가 꼭 닿을 호스트는 서버의 바깥 주소와 Supabase 의 호스트다", () =>
    {
        expect(requiredHosts({ OS_PUBLIC_URL: "https://os.example.com", SUPABASE_URL: "https://abc.supabase.co" })).toEqual(["os.example.com", "abc.supabase.co"]);
        expect(requiredHosts({})).toEqual(["127.0.0.1"]);
    });

    it("샌드박스 이름의 접두사는 Vercel 의 환경마다 다르고 KERNEL_SANDBOX_PREFIX 로 바꾼다", () =>
    {
        expect(sandboxPrefix({ VERCEL_ENV: "production" })).toBe("os-production");
        expect(sandboxPrefix({})).toBe("os-local");
        expect(sandboxPrefix({ VERCEL_ENV: "preview", KERNEL_SANDBOX_PREFIX: "os-pr-51" })).toBe("os-pr-51");
    });
    it("샌드박스는 기본으로 서울(icn1)에 세우고 KERNEL_SANDBOX_REGION 으로 바꾼다", () =>
    {
        expect(sandboxRegion({})).toBe("icn1");
        expect(sandboxRegion({ KERNEL_SANDBOX_REGION: "" })).toBe("icn1");
        expect(sandboxRegion({ KERNEL_SANDBOX_REGION: "hnd1" })).toBe("hnd1");
    });
});
