import { describe, expect, it } from "vitest";

import { memoryShown } from "./memoryShown";

/**
 * 채널의 「메모리」 탭에 서는 파일. 서버가 미리 읽을 파일을 선택한다.
 */
const index = { path: "memory/MEMORY.md" };
const note = { path: "memory/고객.md" };
const doc = { path: "docs/a.md" };

describe("메모리 탭에 서는 파일", () =>
{
    it("주소가 메모리 파일을 가리키면 그 파일이다", () =>
    {
        expect(memoryShown([index, note], "memory/고객.md")).toBe("memory/고객.md");
    });

    it("주소가 메모리가 아닌 파일이거나 없는 파일이면 핵심 메모리다", () =>
    {
        expect(memoryShown([index, note, doc], "docs/a.md")).toBe("memory/MEMORY.md");
        expect(memoryShown([index, note], "memory/없음.md")).toBe("memory/MEMORY.md");
    });

    it("핵심 메모리가 없으면 다른 메모리 파일 가운데 첫째다", () =>
    {
        expect(memoryShown([doc, note])).toBe("memory/고객.md");
    });

    it("메모리 파일이 없으면 없다. 공유받은 파일은 메모리로 치지 않는다", () =>
    {
        expect(memoryShown([doc])).toBeUndefined();
        expect(memoryShown([{ path: "memory/MEMORY.md", shared: { space: "org" } }])).toBeUndefined();
    });
});
