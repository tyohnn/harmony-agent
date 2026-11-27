import { describe, expect, it } from "vitest";

import { parseDuration } from "./duration";
import { LIMITS } from "./limits";
import { parseNode } from "./node";

const DAY = 24 * 60 * 60 * 1000;

describe("노드 읽기", () =>
{
    it("노드는 tools · agent · http · approve · sleep · sleepUntil · waitFor 뿐이다", () =>
    {
        expect(parseNode({ kind: "tool", app: "erp", tool: "close" })).toEqual({ node: { kind: "tool", app: "erp", tool: "close", input: {} } });
        expect(parseNode({ kind: "agent", agent: "회계 검토", input: { n: 1 } })).toEqual({ node: { kind: "agent", agent: "회계 검토", input: { n: 1 } } });
        expect(parseNode({ kind: "approve", title: "확인" })).toEqual({ node: { kind: "approve", title: "확인", detail: null } });
        expect(parseNode({ kind: "sleep", duration: "3d" })).toEqual({ node: { kind: "sleep", ms: 3 * DAY } });
        expect(parseNode({ kind: "sleep_until", at: "2026-12-01T09:00:00+09:00" })).toEqual({ node: { kind: "sleep_until", at: "2026-12-01T09:00:00+09:00" } });
        expect(parseNode({ kind: "wait", signal: "invoice-paid" })).toEqual({ node: { kind: "wait", signal: "invoice-paid", timeoutMs: LIMITS.waitMs } });
        expect(parseNode({ kind: "shell", command: "ls" })).toMatchObject({ issue: { code: "bad_call" } });
        expect(parseNode("tool")).toMatchObject({ issue: { code: "bad_call" } });
    });

    it("입력이 JSON 이 아니면 기록에 남길 수 없어 받지 않는다", () =>
    {
        expect(parseNode({ kind: "tool", app: "erp", tool: "close", input: { n: Number.NaN } })).toMatchObject({ issue: { code: "bad_call" } });
        expect(parseNode({ kind: "agent", agent: "a", input: { at: new Map() } })).toMatchObject({ issue: { code: "bad_call" } });
    });

    it("앱과 도구의 이름이 이름의 모양이 아니면 받지 않는다", () =>
    {
        expect(parseNode({ kind: "tool", app: "../erp", tool: "close" })).toMatchObject({ issue: { code: "bad_call" } });
        expect(parseNode({ kind: "tool", app: "erp", tool: "" })).toMatchObject({ issue: { code: "bad_call" } });
    });

    it("HTTP 노드는 https 주소만 받고, 메서드는 대문자로 맞추고, 빠진 메서드는 GET 이다", () =>
    {
        expect(parseNode({ kind: "http", url: "https://api.example.com/v1?a=1", method: "post", body: { a: 1 } })).toEqual({
            node: { kind: "http", method: "POST", url: "https://api.example.com/v1?a=1", headers: {}, body: { a: 1 } },
        });
        expect(parseNode({ kind: "http", url: "https://api.example.com" })).toMatchObject({ node: { method: "GET", body: null } });
        expect(parseNode({ kind: "http", url: "http://api.example.com" })).toMatchObject({ issue: { code: "bad_call" } });
        expect(parseNode({ kind: "http", url: "https://me:pw@api.example.com" })).toMatchObject({ issue: { code: "bad_call" } });
        expect(parseNode({ kind: "http", url: "https://api.example.com", method: "TRACE" })).toMatchObject({ issue: { code: "bad_call" } });
    });

    it("HTTP 노드는 Cookie · Host · Proxy-Authorization 머리말을 싣지 못한다", () =>
    {
        expect(parseNode({ kind: "http", url: "https://a.example.com", headers: { Authorization: "Bearer x" } })).toMatchObject({ node: { headers: { Authorization: "Bearer x" } } });
        expect(parseNode({ kind: "http", url: "https://a.example.com", headers: { cookie: "s=1" } })).toMatchObject({ issue: { code: "bad_call" } });
        expect(parseNode({ kind: "http", url: "https://a.example.com", headers: { Host: "b.example.com" } })).toMatchObject({ issue: { code: "bad_call" } });
    });

    it("정한 시각까지 멈추기는 시간대를 적은 ISO 시각만 받는다", () =>
    {
        expect(parseNode({ kind: "sleep_until", at: "2026-12-01T09:00:00Z" })).toHaveProperty("node");
        expect(parseNode({ kind: "sleep_until", at: "2026-12-01T09:00:00" })).toMatchObject({ issue: { code: "bad_duration" } });
        expect(parseNode({ kind: "sleep_until", at: "내일 아침" })).toMatchObject({ issue: { code: "bad_duration" } });
    });

    it("신호 기다리기의 timeout 은 7일까지이고, 빠지면 7일이다", () =>
    {
        expect(parseNode({ kind: "wait", signal: "paid", timeout: "2h" })).toEqual({ node: { kind: "wait", signal: "paid", timeoutMs: 2 * 60 * 60 * 1000 } });
        expect(parseNode({ kind: "wait", signal: "paid", timeout: "8d" })).toMatchObject({ issue: { code: "too_long" } });
        expect(parseNode({ kind: "wait", signal: "../paid" })).toMatchObject({ issue: { code: "bad_call" } });
    });

    it("밖에서 서명해 넣는 신호는 external: true 로 밝힌 신호 기다리기만 받는다", () =>
    {
        expect(parseNode({ kind: "wait", signal: "paid", external: true })).toEqual({ node: { kind: "wait", signal: "paid", timeoutMs: LIMITS.waitMs, external: true } });
        expect(parseNode({ kind: "wait", signal: "paid", external: false })).toEqual({ node: { kind: "wait", signal: "paid", timeoutMs: LIMITS.waitMs } });
        expect(parseNode({ kind: "wait", signal: "paid", external: "yes" })).toMatchObject({ issue: { code: "bad_call" } });
    });
});

describe("잠들기의 시간", () =>
{
    it("단위 하나에 정수 하나인 글을 밀리초로 읽는다", () =>
    {
        expect(parseDuration("30s")).toEqual({ ms: 30_000 });
        expect(parseDuration("10m")).toEqual({ ms: 600_000 });
        expect(parseDuration("2h")).toEqual({ ms: 7_200_000 });
        expect(parseDuration("1.5h")).toEqual({ issue: "bad_duration" });
        expect(parseDuration("1h30m")).toEqual({ issue: "bad_duration" });
        expect(parseDuration("0s")).toEqual({ issue: "bad_duration" });
    });

    it("7일까지 잠들고 7일을 넘는 잠들기는 받지 않는다", () =>
    {
        expect(parseDuration("7d")).toEqual({ ms: 7 * DAY });
        expect(parseDuration("169h")).toEqual({ issue: "too_long" });
        expect(parseNode({ kind: "sleep", duration: "8d" })).toMatchObject({ issue: { code: "too_long" } });
    });
});
