import { describe, expect, it } from "vitest";

import { driveChanges } from "./drive-changes";

/**
 * 드라이브에 올린 파일의 변경 사항. 비교하지 못하는 파일은 이름만 담는다. 비교는 서버에서 동기로 실행되기 때문이다.
 */
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const lines = (prefix: string, count: number): string => Array.from({ length: count }, (_, index) => `${prefix}${index}`).join("\n");

describe("드라이브의 변경 사항", () =>
{
    it("기준 버전을 읽지 못한 파일은 비교하지 않고 이름만 담는다. 사실과 다른 diff 를 보이지 않는다", () =>
    {
        const changes = driveChanges([{ path: "캠페인 공간/표.md", before: "unread", after: bytes("새 표\n") }]);

        expect(changes?.files).toEqual([{ path: "캠페인 공간/표.md", added: 0, removed: 0 }]);
        expect(changes?.patch).not.toContain("@@");
    });

    it("바뀐 줄이 너무 많은 파일은 이름만 담는다. 큰 파일 하나가 서버를 오래 붙들지 않게 한다", () =>
    {
        const changes = driveChanges([{ path: "캠페인 공간/큰.md", before: bytes(lines("a", 20_000)), after: bytes(lines("b", 20_000)) }]);

        expect(changes?.files).toEqual([{ path: "캠페인 공간/큰.md", added: 0, removed: 0 }]);
    });

    it("턴 하나에서 비교한 텍스트가 2MB 를 넘은 뒤의 파일은 이름만 담고, 그 앞의 파일은 비교한다", () =>
    {
        const half = "x".repeat(600_000);
        const changes = driveChanges([
            { path: "a.md", before: bytes(half), after: bytes(`${half}!`) },
            { path: "b.md", before: bytes(half), after: bytes(`${half}?`) },
        ]);

        expect(changes?.files.map((file) => file.added)).toEqual([1, 0]);
    });

    it("올린 파일이 없으면 변경 사항을 내지 않는다", () =>
    {
        expect(driveChanges([])).toBeUndefined();
    });
});
