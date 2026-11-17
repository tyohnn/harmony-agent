"use client";

import { useEffect, type CSSProperties, type RefObject } from "react";

import { inlinePlacement, SCROLL_REST, shouldRecenter, type Box } from "@/lib/widgetSlot";

/**
 * 대화 안의 화면을 무대의 층에 세운다(2026-11-11). 대화에는 높이를 잡은 빈 영역(`slot`)만 두고, 층의 화면(`view`)을 매 프레임 그 영역의
 * 사각형 위로 옮긴다. 빈 영역의 높이는 화면의 높이를 따라간다.
 *
 * ⚠ **층의 화면은 두 겹이다.** 바깥(`clip`, 가두는 칸)은 대화의 스크롤러가 보이는 사각형에 서서 넘친 부분을 잘라 내고, 안(`view`)은 그 칸 안에서
 *    빈 영역의 위치에 선다. 가두는 칸은 누름을 받지 않는다(`pointer-events: none`). 화면 밖의 영역을 누르면 그 아래의 대화가 받는다.
 * ⚠ **가두는 칸은 스크롤 칸이고 같은 높이(`SCROLL_REST`)까지 굴려 둔다.** 화면이 세션의 스크롤러 밖에 서므로, 화면 위의 휠이나 화면 안의
 *    `scrollIntoView`(초점 · 찾기 · Playwright 의 누름)를 브라우저는 대화가 아니라 화면의 조상에게 넘긴다. 그 조상이 가두는 칸이라, 칸이 굴러간 만큼을
 *    프레임마다 대화의 스크롤러에 넘기고, 칸이 멈추면 원래 위치로 되돌린다(`shouldRecenter`). 대화의 스크롤러가 사람이 굴린 것으로 알게(맨 아래 따라가기를
 *    멈추게) 휠 이벤트도 함께 보낸다. 스크롤 막대는 숨긴다.
 * ⚠ **위치는 React 의 상태가 아니라 CSS 변수로 적는다.** 프레임마다(`requestAnimationFrame`) 측정해서 바뀌었을 때만 `--clip-*` · `--slot-*` 를 고친다.
 *    프레임의 콜백은 스크롤 위치가 정해진 뒤 칠하기 전에 실행되므로 스크롤과 같은 프레임에 따라간다. 대화 위쪽의 줄이 펴지거나 접혀 빈 영역만
 *    움직이는 때도 있어 스크롤 이벤트가 아니라 프레임마다 측정한다.
 * ⚠ 가두는 사각형은 빈 영역에서 무대까지의 조상 가운데 넘침을 잘라 내는 것들(대화의 스크롤러)과 층이다. 빈 영역가 보이지 않으면
 *    (`visibility` · 건너뛴 `content-visibility`) 칸의 크기를 0 으로 둔다. 무대 바깥이 굴리는 곳(드라이브)는 층도 함께 굴러가므로 가두는 칸이 층
 *    전체이고, 칸이 굴러간 만큼은 그 바깥의 스크롤러에 넘긴다.
 */
const CLIP_VARS = ["--clip-left", "--clip-top", "--clip-width", "--clip-height"] as const;

const SLOT_VARS = ["--slot-left", "--slot-top", "--slot-width"] as const;

/** 대화 안의 화면을 가두는 칸이 받는 style. 재기 전에는 크기가 0 이라 아무것도 보이지 않는다 */
export const INLINE_CLIP_STYLE: CSSProperties = {
    left: "var(--clip-left, 0px)",
    top: "var(--clip-top, 0px)",
    width: "var(--clip-width, 0px)",
    height: "var(--clip-height, 0px)",
};

/** 가두는 칸 안의 화면이 받는 style */
export const INLINE_VIEW_STYLE: CSSProperties = {
    left: "var(--slot-left, 0px)",
    top: `var(--slot-top, ${SCROLL_REST}px)`,
    width: "var(--slot-width, 0px)",
};

/** 가두는 칸을 원래 위치까지 굴릴 수 있게 하는 높이. 칸의 첫째 자식(`app-widget-spacer`)이 갖는다 */
export const INLINE_SPACER_HEIGHT = SCROLL_REST * 2;

const boxOf = (rect: DOMRect): Box => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });

/** 요소의 안쪽 사각형. 테두리와 스크롤 막대를 뺀다 */
const innerOf = (element: HTMLElement): Box =>
{
    const rect = element.getBoundingClientRect();

    return { left: rect.left + element.clientLeft, top: rect.top + element.clientTop, width: element.clientWidth, height: element.clientHeight };
};

/** 빈 영역에서 무대까지, 넘친 것을 잘라 내는 조상들. 가까운 것부터 */
const clippersOf = (from: HTMLElement, stage: Element | null): ReadonlyArray<HTMLElement> =>
{
    const found: Array<HTMLElement> = [];

    for (let node = from.parentElement; node !== null && node !== stage; node = node.parentElement)
    {
        const style = getComputedStyle(node);

        if (style.overflowX !== "visible" || style.overflowY !== "visible")
        {
            found.push(node);
        }
    }

    return found;
};

const scrolls = (element: HTMLElement): boolean =>
{
    const value = getComputedStyle(element).overflowY;

    return value === "auto" || value === "scroll";
};

/** 빈 영역를 굴리는 가장 가까운 스크롤러. 무대 바깥(드라이브의 칸 · 문서)까지 찾는다 */
const scrollerOf = (from: HTMLElement): HTMLElement | undefined =>
{
    for (let node = from.parentElement; node !== null; node = node.parentElement)
    {
        if (scrolls(node))
        {
            return node;
        }
    }

    const root = document.scrollingElement;

    return root instanceof HTMLElement ? root : undefined;
};

/** 가두는 칸이 지난 프레임보다 굴러간 만큼을 대화의 스크롤러에 넘긴다 */
const relay = (step: number, placeholder: HTMLElement, scroller: HTMLElement | undefined): void =>
{
    if (step !== 0 && scroller !== undefined)
    {
        placeholder.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: step, deltaMode: 0 }));
        scroller.scrollBy({ top: step, behavior: "instant" });
    }
};

export const useInlineSlot = (slot: RefObject<HTMLDivElement | null>, clip: RefObject<HTMLDivElement | null>, view: RefObject<HTMLDivElement | null>, overlay: HTMLElement | null, active: boolean): void =>
{
    useEffect(() =>
    {
        const outer = clip.current;
        const inner = view.current;

        if (!active || overlay === null || outer === null || inner === null)
        {
            return;
        }

        const stage = overlay.parentElement;
        let frame = 0;
        let found: ReadonlyArray<HTMLElement> | undefined;
        let scroller: HTMLElement | undefined;
        let last: number | undefined;
        let idle = 0;
        let written = "";
        let height = "";

        const tick = (): void =>
        {
            frame = requestAnimationFrame(tick);

            const placeholder = slot.current;

            if (placeholder === null)
            {
                return;
            }

            if (found === undefined)
            {
                found = clippersOf(placeholder, stage);
                scroller = scrollerOf(placeholder);
            }

            // ⚠ 처음 프레임은 칸을 원래 위치에 두기만 한다. 그때의 차이는 사람이 굴린 것이 아니다
            const now = outer.scrollTop;
            const step = last === undefined ? 0 : now - last;

            relay(step, placeholder, scroller);
            idle = step === 0 ? idle + 1 : 0;

            if (last === undefined || shouldRecenter(now, idle))
            {
                outer.scrollTop = SCROLL_REST;
            }

            if (outer.scrollLeft !== 0)
            {
                outer.scrollLeft = 0;
            }

            last = outer.scrollTop;

            const visible = placeholder.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true });
            const placed = inlinePlacement(boxOf(placeholder.getBoundingClientRect()), found.map(innerOf), boxOf(overlay.getBoundingClientRect()), visible, last);
            const key = `${placed.clip.left} ${placed.clip.top} ${placed.clip.width} ${placed.clip.height} ${placed.left} ${placed.top} ${placed.width}`;
            const nextHeight = `${inner.getBoundingClientRect().height}px`;

            if (nextHeight !== height)
            {
                height = nextHeight;
                placeholder.style.height = nextHeight;
            }

            if (key !== written)
            {
                written = key;
                outer.style.setProperty("--clip-left", `${placed.clip.left}px`);
                outer.style.setProperty("--clip-top", `${placed.clip.top}px`);
                outer.style.setProperty("--clip-width", `${placed.clip.width}px`);
                outer.style.setProperty("--clip-height", `${placed.clip.height}px`);
                inner.style.setProperty("--slot-left", `${placed.left}px`);
                inner.style.setProperty("--slot-top", `${placed.top}px`);
                inner.style.setProperty("--slot-width", `${placed.width}px`);
            }
        };

        frame = requestAnimationFrame(tick);

        return () =>
        {
            cancelAnimationFrame(frame);
            // ⚠ 다시 대화로 돌아올 때 옛 위치에 한 프레임 서지 않게 삭제한다. 삭제하면 측정하기 전까지 칸의 크기가 0 이다
            CLIP_VARS.forEach((name) => outer.style.removeProperty(name));
            SLOT_VARS.forEach((name) => inner.style.removeProperty(name));
        };
    }, [active, overlay, slot, clip, view]);
};
