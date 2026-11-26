import { describe, expect, it } from "vitest";

import { higgsEngine } from "./engine";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const read = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe("엔진", () =>
{
    it("조각의 끝은 바이트의 길이에서 끝나고 같은 바이트는 언제나 같게 자른다", async () =>
    {
        const bytes = new Uint8Array(3 * 1024 * 1024).map((_, index) => (index * 7919) % 251);
        const ends = await higgsEngine.chunkEnds(bytes);

        expect(ends.at(-1)).toBe(bytes.length);
        expect(ends.length).toBeGreaterThan(1);
        expect(await higgsEngine.chunkEnds(bytes)).toEqual(ends);
        expect(await higgsEngine.chunkEnds(new Uint8Array())).toEqual([]);
    });

    it("같은 CSV 의 다른 칸을 고친 둘은 합쳐진다", async () =>
    {
        const base = text("이름,수량\n사과,1\n배,2\n");
        const head = text("이름,수량\n사과,3\n배,2\n");
        const mine = text("이름,수량\n사과,1\n배,5\n");

        const merged = await higgsEngine.merge("/재고.csv", base, head, mine);

        expect(merged.ok && read(merged.bytes)).toBe("이름,수량\n사과,3\n배,5\n");
    });

    it("같은 칸을 다르게 고친 둘은 합치지 못하고 까닭을 준다", async () =>
    {
        const base = text("이름,수량\n사과,1\n");
        const merged = await higgsEngine.merge("/재고.csv", base, text("이름,수량\n사과,3\n"), text("이름,수량\n사과,4\n"));

        expect(merged.ok).toBe(false);
        expect(!merged.ok && merged.reason.length).toBeGreaterThan(0);
    });

    it("엔진이 없는 형식은 내용으로 합치지 않는다", async () =>
    {
        expect(await higgsEngine.canMerge("/slides.pptx")).toBe(false);
        expect(await higgsEngine.canMerge("/보고서.hwpx")).toBe(true);
        expect((await higgsEngine.merge("/slides.pptx", undefined, text("a"), text("b"))).ok).toBe(false);
    });
});
