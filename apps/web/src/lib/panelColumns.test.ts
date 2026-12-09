import { describe, expect, it } from "vitest";

import { columnsOf } from "./panelColumns";

describe("사이드 패널의 열", () =>
{
    it("사이드 패널이 둘까지면 한 열에 위아래로 선다", () =>
    {
        expect(columnsOf(["changes"])).toEqual([["changes"]]);
        expect(columnsOf(["changes", "files"])).toEqual([["changes", "files"]]);
    });

    it("셋째 사이드 패널부터 다음 열로 넘어가고 넷이면 2×2 로 선다", () =>
    {
        expect(columnsOf(["changes", "files", "background"])).toEqual([["changes", "files"], ["background"]]);
        expect(columnsOf(["changes", "files", "background", "plan"])).toEqual([["changes", "files"], ["background", "plan"]]);
    });

    it("사이드 패널이 없으면 열도 없다", () =>
    {
        expect(columnsOf([])).toEqual([]);
    });
});
