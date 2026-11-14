import { describe, expect, it } from "vitest";

import type { ShellBodies } from "@/lib/shellView";

import { shellDigest } from "./shellSnapshot";

/**
 * 셸이 바뀌었다는 신호의 지문. 셸이 그리는 창구 여섯의 답 가운데 하나라도 바뀌면 지문이 바뀐다.
 */
const body = (text: string): { readonly status: number; readonly text: string } => ({ status: 200, text });

const base: ShellBodies = { sessions: body("[]"), projects: body("[]"), teams: body("[]"), instances: body("[]"), inbox: body("[]"), unread: body("[]") };

describe("셸 둘레의 지문", () =>
{
    it("같은 답이면 지문이 같다", () =>
    {
        expect(shellDigest({ ...base })).toBe(shellDigest(base));
    });

    it("읽지 않은 알림이 오면(배지가 바뀌면) 지문이 바뀐다", () =>
    {
        expect(shellDigest({ ...base, unread: body("[{\"id\":\"n-1\"}]"), inbox: body("[{\"id\":\"n-1\"}]") })).not.toBe(shellDigest(base));
    });

    it("승인을 기다리는 세션이 생기면(상태가 바뀌면) 지문이 바뀐다", () =>
    {
        expect(shellDigest({ ...base, sessions: body("[{\"id\":\"s-1\",\"status\":\"waiting\"}]") })).not.toBe(shellDigest({ ...base, sessions: body("[{\"id\":\"s-1\",\"status\":\"running\"}]") }));
    });

    it("사이드바 목록 넷 가운데 어느 것이 바뀌어도 지문이 바뀐다", () =>
    {
        const changed = [{ projects: body("[{\"id\":\"p-1\"}]") }, { teams: body("[{\"id\":\"t-1\"}]") }, { instances: body("[{\"id\":\"d-1\"}]") }].map((patch) => shellDigest({ ...base, ...patch }));

        expect(new Set([...changed, shellDigest(base)]).size).toBe(4);
    });

    it("답이 실패로 바뀌면(볼 수 없게 되면) 몸이 같아도 지문이 바뀐다", () =>
    {
        expect(shellDigest({ ...base, inbox: { status: 401, text: "[]" } })).not.toBe(shellDigest(base));
    });

    it("실행되는 세션의 고친 때만 바뀌면 지문이 같다 — 턴이 실행되는 동안 셸이 1초마다 다시 그리지 않는다", () =>
    {
        const at = (time: string) => body(`[{"id":"s-1","status":"running","updatedAt":"${time}"}]`);

        expect(shellDigest({ ...base, sessions: at("2026-11-12T00:00:01Z") })).toBe(shellDigest({ ...base, sessions: at("2026-11-12T00:00:02Z") }));
    });
});
