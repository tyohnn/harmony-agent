import { describe, expect, it } from "vitest";

import { deploymentNames, markedRead, type Notice } from "./inboxApi";

/**
 * 받은편지함의 읽음 표시와 고용한 에이전트 이름표.
 */
const notice = (id: string, readAt?: string): Notice => ({
    id,
    title: id,
    source: { type: "app_actor", appId: "a", appName: "앱" },
    createdAt: "2026-11-12T00:00:00.000Z",
    ...(readAt === undefined ? {} : { readAt }),
});

describe("받은편지함의 읽음 표시", () =>
{
    it("누른 알림만 읽음으로 그린다", () =>
    {
        const next = markedRead([notice("n-1"), notice("n-2")], "n-2", "2026-11-12T01:00:00.000Z");

        expect(next.map((row) => row.readAt)).toEqual([undefined, "2026-11-12T01:00:00.000Z"]);
    });

    it("이미 읽은 알림은 처음 읽은 때를 그대로 둔다", () =>
    {
        const next = markedRead([notice("n-1", "2026-11-11T00:00:00.000Z")], "n-1", "2026-11-12T01:00:00.000Z");

        expect(next[0]?.readAt).toBe("2026-11-11T00:00:00.000Z");
    });

    it("없는 알림을 눌러도 목록은 그대로다", () =>
    {
        const rows = [notice("n-1")];

        expect(markedRead(rows, "없는 것", "2026-11-12T01:00:00.000Z")).toEqual(rows);
    });

    it("고용한 에이전트 번호로 이름을 찾는 표를 만든다", () =>
    {
        expect(deploymentNames([{ id: "d-1", name: "카피라이터" }, { id: "d-2", name: "검수" }])).toEqual({ "d-1": "카피라이터", "d-2": "검수" });
    });
});
