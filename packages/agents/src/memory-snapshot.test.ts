import type { SessionEvent } from "@os-playground/session";
import { describe, expect, it } from "vitest";

import { composeMemoryChanges, memoryChanges, memorySnapshotOf, type CurrentMemoryFile } from "./memory-snapshot";

/**
 * 시스템 프롬프트의 메모리를 세션을 열 때 고정하고(2026-11-17), 그 뒤 바뀐 메모리 파일은 그 턴 입력 앞의 「바뀐 메모리」로 한 번만 싣는 규칙.
 * 고정과 실은 바뀜은 세션의 이벤트(`memory.loaded`)에 남고, 다음 턴은 이벤트만 접어 되찾는다.
 */
const said: SessionEvent = { kind: "user.said", text: "이어 가자" };
const fixed: SessionEvent = { kind: "memory.loaded", mode: "fixed", text: "# 메모리\n- 마감은 금요일", files: [{ path: "/memories/project/MEMORY.md", version: 1 }, { path: "/memories/project/old.md", version: 3 }] };
const compacted: SessionEvent = { kind: "hook", name: "PostCompact", input: { trigger: "auto" } };

describe("고정한 메모리", () =>
{
    it("고정한 적이 없으면 고정할 차례다", () =>
    {
        expect(memorySnapshotOf([said])).toBeUndefined();
    });

    it("마지막 고정의 글을 그대로 쓰고, 그 뒤 실은 바뀜의 버전을 겹쳐 아는 버전으로 둔다. 삭제를 실은 파일은 아는 목록에서 빠진다", () =>
    {
        const changed: SessionEvent = { kind: "memory.loaded", mode: "changed", text: "…", files: [{ path: "/memories/project/MEMORY.md", version: 2 }, { path: "/memories/project/old.md", version: 0 }, { path: "/memories/agent/new.md", version: 1 }] };

        expect(memorySnapshotOf([said, fixed, said, changed, said])).toEqual({
            text: "# 메모리\n- 마감은 금요일",
            files: [{ path: "/memories/project/MEMORY.md", version: 2 }, { path: "/memories/agent/new.md", version: 1 }],
        });
    });

    it("마지막 고정 뒤에 대화를 압축했으면 다시 고정할 차례다. 다시 고정한 뒤의 압축이 아니면 그대로다", () =>
    {
        expect(memorySnapshotOf([said, fixed, compacted, said])).toBeUndefined();
        expect(memorySnapshotOf([said, fixed, { kind: "sdk.other", type: "system", subtype: "compact_boundary" }, said])).toBeUndefined();
        expect(memorySnapshotOf([said, fixed, compacted, said, fixed])).toMatchObject({ text: "# 메모리\n- 마감은 금요일" });
    });
});

describe("바뀐 메모리", () =>
{
    const known = [{ path: "/memories/project/MEMORY.md", version: 1 }, { path: "/memories/project/old.md", version: 3 }, { path: "/memories/project/same.md", version: 2 }];
    const current: ReadonlyArray<CurrentMemoryFile> = [
        { path: "/memories/project/MEMORY.md", version: 2 },
        { path: "/memories/project/same.md", version: 2, name: "같음", description: "그대로다" },
        { path: "/memories/project/deadline.md", version: 1, name: "마감", description: "출시 일정과 이유" },
    ];

    it("아는 버전과 다른 파일 · 새 파일 · 사라진 파일만 바뀐 것이다", () =>
    {
        expect(memoryChanges(known, current)).toEqual([
            { kind: "changed", path: "/memories/project/MEMORY.md", version: 2 },
            { kind: "added", path: "/memories/project/deadline.md", version: 1, name: "마감", description: "출시 일정과 이유" },
            { kind: "removed", path: "/memories/project/old.md", version: 0 },
        ]);
        expect(memoryChanges(current, current)).toEqual([]);
    });

    it("「바뀐 메모리」는 MEMORY.md 의 새 글과 다른 파일의 경로 · 이름 · 설명을 싣고 프레임으로 감싼다. 바뀐 것이 없으면 빈 글이다", () =>
    {
        const text = composeMemoryChanges(memoryChanges(known, current), new Map([["/memories/project/MEMORY.md", "- 마감은 다음 주 월요일로 미뤘다"]]));

        expect(text).toBe([
            "<memory-changes>",
            "## 바뀐 메모리",
            "이 대화를 시작할 때 읽은 메모리 가운데 그 뒤에 바뀐 것이다. 앞서 읽은 내용보다 이것을 믿는다. 다른 파일의 본문은 mcp__os__memory_view 로 연다.",
            "- /memories/project/MEMORY.md(고침):",
            "- 마감은 다음 주 월요일로 미뤘다",
            "- /memories/project/deadline.md · 마감: 출시 일정과 이유(새 파일)",
            "- /memories/project/old.md(삭제)",
            "</memory-changes>",
        ].join("\n"));
        expect(composeMemoryChanges([], new Map())).toBe("");
    });

    it("MEMORY.md 의 새 글은 몫(어림 토큰) 안에서 자르고 memory_view 로 열라고 적는다", () =>
    {
        const text = composeMemoryChanges([{ kind: "changed", path: "/memories/project/MEMORY.md", version: 2 }], new Map([["/memories/project/MEMORY.md", "가나다라 ".repeat(2_000)]]), 300);

        expect(text.length).toBeLessThan(2_000);
        expect(text).toContain("…(뒷부분은 줄였다. memory_view 로 /memories/project/MEMORY.md 를 연다)");
    });
});
