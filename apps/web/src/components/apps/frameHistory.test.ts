import { describe, expect, it } from "vitest";

import { historyStep, targetDepth, widgetEntry } from "./frameHistory";

describe("화면 안의 이동을 창의 기록에 비추기", () =>
{
    it("화면이 앞으로 가면 창의 기록에 항목을 더하고, 뒤로 가면 그만큼 거스르며, 같으면 아무것도 하지 않는다", () =>
    {
        expect(historyStep(0, 1)).toEqual({ kind: "push" });
        expect(historyStep(2, 0)).toEqual({ kind: "go", delta: -2 });
        expect(historyStep(1, 1)).toEqual({ kind: "none" });
    });

    it("창의 기록 항목은 라우터의 칸을 두고 화면과 깊이를 더한다", () =>
    {
        expect(widgetEntry({ __NA: true, tree: [1] }, "t1", 1)).toEqual({ __NA: true, tree: [1], osWidget: { toolUseId: "t1", depth: 1 } });
        expect(widgetEntry(null, "t1", 2)).toEqual({ osWidget: { toolUseId: "t1", depth: 2 } });
    });

    it("창의 기록이 그 화면의 항목으로 오면 그 깊이로, 다른 화면의 항목이나 표시 없는 항목이면 처음으로 선다", () =>
    {
        expect(targetDepth({ osWidget: { toolUseId: "t1", depth: 2 } }, "t1")).toBe(2);
        expect(targetDepth({ osWidget: { toolUseId: "t2", depth: 2 } }, "t1")).toBe(0);
        expect(targetDepth({ __NA: true }, "t1")).toBe(0);
        expect(targetDepth(null, "t1")).toBe(0);
    });
});
