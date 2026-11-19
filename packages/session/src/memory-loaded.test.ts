import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { eventDetail } from "./describe";
import { SessionEvent } from "./events";
import { fold } from "./view";

/**
 * 시스템 프롬프트의 메모리를 고정하고 그 뒤 바뀐 메모리를 턴 입력 앞에 실었다는 이벤트(`memory.loaded`, 2026-11-17). 고정만 한 턴은 화면에
 * 알림을 세우지 않고, 바뀐 메모리를 실은 턴은 사람의 메시지 뒤에 알림이 선다.
 */
const started: SessionEvent = { kind: "session.started", sessionId: "s", model: "m", cwd: "/", tools: [], permissionMode: "default" };
const said: SessionEvent = { kind: "user.said", text: "이어 가자" };
const fixed: SessionEvent = { kind: "memory.loaded", mode: "fixed", text: "# 메모리", files: [{ path: "/memories/project/MEMORY.md", version: 1 }] };
const changed: SessionEvent = { kind: "memory.loaded", mode: "changed", text: "<memory-changes>…</memory-changes>", files: [{ path: "/memories/project/MEMORY.md", version: 2 }, { path: "/memories/project/old.md", version: 0 }] };

describe("메모리를 실은 이벤트", () =>
{
    it("고정만 한 턴은 알림이 서지 않고, 바뀐 메모리를 실은 턴은 사람의 메시지 뒤에 알림이 선다", () =>
    {
        expect(fold([started, said, fixed]).turns.map((turn) => turn.kind)).toEqual(["said"]);
        expect(fold([started, said, changed]).turns.at(-1)).toEqual({ kind: "notice", id: "memory-changes:1", text: "바뀐 메모리를 함께 보냈어요" });
    });

    it("이벤트 패널에는 고정인지 바뀜인지와 파일 수를 적는다", () =>
    {
        expect(eventDetail(fixed)).toBe("고정 · 파일 1개");
        expect(eventDetail(changed)).toBe("바뀜 · 파일 2개");
    });

    it("이벤트의 모양은 녹화로 쓰고 다시 읽어도 같다", () =>
    {
        expect(Schema.decodeUnknownSync(SessionEvent)(JSON.parse(JSON.stringify(changed)))).toEqual(changed);
    });
});
