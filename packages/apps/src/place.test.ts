import { describe, expect, it } from "vitest";

import { containerDimensionsOf, displayModeOf, nextPlace, switchPlaces, withPlace } from "./place";

describe("앱 화면이 서는 위치", () =>
{
    it("사람이 보는 위치 넷(대화 · 사이드 패널 · 크게 보기 · 작은 패널)은 앱에게 inline · fullscreen · fullscreen · pip 로 알린다 — 명세에 사이드 패널이 없고, 사이드 패널도 칸을 채우고 안에서 스크롤하므로 크게 보기와 같은 모양을 기대한다", () =>
    {
        expect(displayModeOf("inline")).toBe("inline");
        expect(displayModeOf("panel")).toBe("fullscreen");
        expect(displayModeOf("fullscreen")).toBe("fullscreen");
        expect(displayModeOf("pip")).toBe("pip");
    });

    it("사이드 패널은 화면이 fullscreen 을 받는다고 적었을 때만 선택할 수 있다. 적지 않은 화면에는 대화로 실행하기만 남는다 — 사람의 버튼은 화면이 받는 방식만 세운다(MCP Apps 명세의 MUST NOT)", () =>
    {
        expect(switchPlaces(["inline", "fullscreen", "pip"], "inline")).toEqual(["panel", "fullscreen", "pip"]);
        expect(switchPlaces(["inline", "fullscreen", "pip"], "panel")).toEqual(["fullscreen", "pip"]);
        expect(switchPlaces(["inline", "pip"], "inline")).toEqual(["pip"]);
        expect(switchPlaces([], "inline")).toEqual([]);
    });

    it("사이드 패널이 없는 무대(드라이브에서 연 화면)는 사이드 패널을 선택할 수 없다", () =>
    {
        expect(switchPlaces(["inline", "fullscreen", "pip"], "inline", { panel: false })).toEqual(["fullscreen", "pip"]);
    });

    it("사이드 패널의 containerDimensions 는 사이드 패널의 너비와 높이를 담고, 크게 보기는 입력칸 높이를 뺀 높이를 담는다", () =>
    {
        expect(containerDimensionsOf("panel", { width: 520, height: 700 })).toEqual({ width: 520, height: 700 });
        expect(containerDimensionsOf("fullscreen", { width: 1000, height: 640 })).toEqual({ maxHeight: 640 });
        expect(containerDimensionsOf("inline", { height: 560 })).toEqual({ maxHeight: 560 });
        expect(containerDimensionsOf("panel", { height: 700 })).toEqual({ maxHeight: 700 });
    });

    it("사이드 패널에 선 화면이 fullscreen 을 요청하면 위치를 옮기지 않고 fullscreen 을 돌려준다 — 앱이 받는 값이 이미 fullscreen 이다", () =>
    {
        expect(nextPlace("fullscreen", ["inline", "fullscreen"], "panel")).toBe("panel");
        expect(nextPlace("fullscreen", ["inline", "fullscreen"], "inline")).toBe("fullscreen");
    });

    it("사이드 패널에 선 화면이 inline 을 요청하면 대화로 돌아가고, pip 를 요청하면 작은 패널으로 간다. 받지 않는다고 한 방식이면 그대로다", () =>
    {
        expect(nextPlace("inline", ["inline", "fullscreen", "pip"], "panel")).toBe("inline");
        expect(nextPlace("pip", ["inline", "fullscreen", "pip"], "panel")).toBe("pip");
        expect(nextPlace("pip", ["inline", "fullscreen"], "panel")).toBe("panel");
        expect(nextPlace("pip", [], "panel")).toBe("pip");
    });

    it("사이드 패널 · 크게 보기 · 작은 패널에는 각각 화면 하나만 선다. 다른 화면을 업로드하면 앞의 화면은 대화로 돌아간다", () =>
    {
        const one = withPlace(new Map(), "a", "panel");
        const two = withPlace(one, "b", "panel");

        expect([...two]).toEqual([["b", "panel"]]);
        expect([...withPlace(two, "c", "fullscreen")]).toEqual([["b", "panel"], ["c", "fullscreen"]]);
        expect([...withPlace(withPlace(two, "c", "fullscreen"), "c", "panel")]).toEqual([["c", "panel"]]);
        expect([...withPlace(two, "b", "inline")]).toEqual([]);
    });
});
