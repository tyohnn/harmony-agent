import { describe, expect, it } from "vitest";

import { IDLE_FRAMES, inlinePlacement, intersect, SCROLL_REST, shouldRecenter } from "./widgetSlot";

const OVERLAY = { left: 200, top: 50, width: 1000, height: 800 };
const SCROLLER = { left: 200, top: 100, width: 700, height: 600 };

describe("대화 안의 화면이 층에서 설 위치", () =>
{
    it("가두는 칸은 대화의 스크롤러가 보이는 사각형에 서고, 화면은 그 칸 안에서 빈 영역의 위치와 너비에 선다", () =>
    {
        const placed = inlinePlacement({ left: 260, top: 300, width: 600, height: 280 }, [SCROLLER], OVERLAY, true, SCROLL_REST);

        expect(placed).toEqual({ clip: { left: 0, top: 50, width: 700, height: 600 }, left: 60, top: SCROLL_REST + 200, width: 600 });
    });

    it("대화를 굴려 빈 영역이 스크롤러 위로 넘으면 화면도 칸의 위로 넘어 잘려 나간다 — 세션 헤더 위에 화면이 겹쳐 서지 않는다", () =>
    {
        const placed = inlinePlacement({ left: 260, top: 40, width: 600, height: 280 }, [SCROLLER], OVERLAY, true, SCROLL_REST);

        expect(placed.top).toBe(SCROLL_REST - 60);
        expect(placed.clip).toEqual({ left: 0, top: 50, width: 700, height: 600 });
    });

    it("가두는 사각형이 여럿이면 모두 겹친 부분에 서고, 가두는 것이 없으면 층 전체다(드라이브처럼 무대 바깥이 굴리는 곳)", () =>
    {
        const narrow = { left: 200, top: 100, width: 300, height: 600 };

        expect(inlinePlacement({ left: 260, top: 300, width: 600, height: 280 }, [SCROLLER, narrow], OVERLAY, true, SCROLL_REST).clip).toEqual({ left: 0, top: 50, width: 300, height: 600 });
        expect(inlinePlacement({ left: 260, top: 300, width: 600, height: 280 }, [], OVERLAY, true, SCROLL_REST)).toEqual({ clip: { left: 0, top: 0, width: 1000, height: 800 }, left: 60, top: SCROLL_REST + 250, width: 600 });
    });

    it("빈 영역이 보이지 않거나 가두는 사각형이 층과 겹치지 않으면 칸의 크기를 0 으로 둔다 — 보이지 않는 화면이 누름을 가로채지 않는다", () =>
    {
        const hidden = inlinePlacement({ left: 260, top: 300, width: 600, height: 280 }, [SCROLLER], OVERLAY, false, SCROLL_REST);

        expect(hidden.clip.width * hidden.clip.height).toBe(0);
        expect(inlinePlacement({ left: 260, top: 300, width: 600, height: 280 }, [{ left: 0, top: 900, width: 100, height: 100 }], OVERLAY, true, SCROLL_REST).clip.height).toBe(0);
    });

    it("두 사각형이 맞닿기만 하면 겹치지 않은 것이다", () =>
    {
        expect(intersect({ left: 0, top: 0, width: 10, height: 10 }, { left: 10, top: 0, width: 10, height: 10 })).toBeUndefined();
        expect(intersect({ left: 0, top: 0, width: 10, height: 10 }, { left: 5, top: 5, width: 10, height: 10 })).toEqual({ left: 5, top: 5, width: 5, height: 5 });
    });
});

describe("가두는 칸 되실행하기", () =>
{
    it("칸이 굴러 있는 동안에도 화면은 빈 영역 위에 선다 — 휠이 칸을 굴린 만큼 대화도 굴러가 빈 영역이 같이 움직인다", () =>
    {
        const rest = inlinePlacement({ left: 260, top: 300, width: 600, height: 280 }, [SCROLLER], OVERLAY, true, SCROLL_REST);
        const rolled = inlinePlacement({ left: 260, top: 180, width: 600, height: 280 }, [SCROLLER], OVERLAY, true, SCROLL_REST + 120);

        expect(rolled.top - (SCROLL_REST + 120)).toBe(rest.top - SCROLL_REST - 120);
    });

    it("칸이 몇 프레임 동안 멈춰 있으면 원래 위치로 되돌린다. 굴러가는 도중이면 되돌리지 않는다 — 휠의 부드러운 스크롤이 끊기지 않는다", () =>
    {
        expect(shouldRecenter(SCROLL_REST + 120, IDLE_FRAMES)).toBe(true);
        expect(shouldRecenter(SCROLL_REST + 120, 0)).toBe(false);
        expect(shouldRecenter(SCROLL_REST, IDLE_FRAMES)).toBe(false);
    });

    it("끝에 가까워 더 굴리지 못하게 되면 굴러가는 도중이라도 실행한다", () =>
    {
        expect(shouldRecenter(SCROLL_REST * 1.6, 0)).toBe(true);
        expect(shouldRecenter(SCROLL_REST * 0.4, 0)).toBe(true);
    });
});
