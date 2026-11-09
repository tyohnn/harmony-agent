import { describe, expect, it } from "vitest";

import { COMMENT_SHIM } from "./commentShim";
import { OPENAI_SHIM } from "./openaiShim";

/**
 * 댓글 스크립트를 작은 가짜 DOM 에서 돌린다. 요소는 태그 · 부모 · 자식 · 사각형 · 글만 갖고, 흉내가 쓰는 만큼만 흉내 낸다.
 */
interface Rect
{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

interface FakeEvent
{
    readonly target?: unknown;
    readonly clientX?: number;
    readonly clientY?: number;
    readonly data?: unknown;
    readonly source?: unknown;
    prevented?: boolean;
    preventDefault?: () => void;
    stopPropagation?: () => void;
}

type Listener = (event: FakeEvent) => void;

class FakeElement
{
    readonly tagName: string;
    readonly children: Array<FakeElement> = [];
    readonly attributes = new Map<string, string>();
    readonly style: Record<string, string> = { outline: "", cssText: "" };
    readonly listeners = new Map<string, Array<Listener>>();
    parentElement: FakeElement | null = null;
    id = "";
    textContent = "";
    rect: Rect = { left: 0, top: 0, width: 0, height: 0 };
    isContentEditable = false;
    readonly nodeType = 1;

    constructor(tag: string, text = "")
    {
        this.tagName = tag.toUpperCase();
        this.textContent = text;
    }

    get innerText(): string
    {
        return this.textContent;
    }

    get firstChild(): FakeElement | undefined
    {
        return this.children[0];
    }

    appendChild(child: FakeElement): FakeElement
    {
        child.parentElement = this;
        this.children.push(child);

        return child;
    }

    removeChild(child: FakeElement): void
    {
        this.children.splice(this.children.indexOf(child), 1);
    }

    contains(other: unknown): boolean
    {
        return other === this || this.children.some((child) => child.contains(other));
    }

    getAttribute(name: string): string | null
    {
        return this.attributes.get(name) ?? null;
    }

    setAttribute(name: string, value: string): void
    {
        this.attributes.set(name, value);
    }

    getBoundingClientRect(): Rect
    {
        return this.rect;
    }

    addEventListener(type: string, listener: Listener): void
    {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
}

const setup = () =>
{
    const posted: Array<{ readonly method?: string; readonly params?: unknown }> = [];
    const announced: Array<unknown> = [];
    const listeners = new Map<string, Array<Listener>>();
    const host = { postMessage: (message: { readonly method?: string; readonly params?: unknown }) => posted.push(message) };
    const body = new FakeElement("body");
    const list = body.appendChild(new FakeElement("ul"));
    const first = list.appendChild(new FakeElement("li", "우유 사기"));
    const second = list.appendChild(new FakeElement("li", "빵 사기"));
    const input = body.appendChild(new FakeElement("input"));
    let selection: { readonly text: string; readonly anchorNode: unknown } | null = null;

    first.rect = { left: 10, top: 20, width: 200, height: 40 };
    second.rect = { left: 10, top: 900, width: 200, height: 40 };

    const document = {
        body,
        documentElement: { style: {} as Record<string, string>, scrollWidth: 1000, scrollHeight: 2000 },
        createElement: (tag: string) => new FakeElement(tag),
        querySelector: (ref: string) => (ref === "ul > li:nth-of-type(1)" ? first : ref === "ul > li:nth-of-type(2)" ? second : null),
    };
    const win: Record<string, unknown> = {
        parent: host,
        document,
        innerHeight: 600,
        scrollX: 0,
        scrollY: 0,
        addEventListener: (type: string, listener: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
        dispatchEvent: (event: { readonly detail?: unknown }) => announced.push(event.detail),
        getSelection: () => (selection === null
            ? { isCollapsed: true, toString: () => "", anchorNode: null }
            : { isCollapsed: false, toString: () => selection?.text ?? "", anchorNode: selection.anchorNode, getRangeAt: () => ({ getBoundingClientRect: () => ({ left: 1, top: 2, width: 3, height: 4 }) }) }),
        CustomEvent: class
        {
            readonly detail: unknown;

            constructor(_type: string, init: { detail: unknown })
            {
                this.detail = init.detail;
            }
        },
    };

    new Function("window", "initial", `${OPENAI_SHIM}${COMMENT_SHIM}`)(win, {});

    const fire = (type: string, event: FakeEvent): FakeEvent =>
    {
        const full: FakeEvent = { prevented: false, ...event };

        full.preventDefault = () =>
        {
            full.prevented = true;
        };
        full.stopPropagation = () => undefined;
        (listeners.get(type) ?? []).forEach((listener) => listener(full));

        return full;
    };
    const send = (method: string, params: unknown) => fire("message", { data: { jsonrpc: "2.0", method, params }, source: host });
    const select = (text: string, anchorNode: unknown) =>
    {
        selection = { text, anchorNode };
    };
    const anchors = () => posted.filter((message) => message.method === "os/anchor").map((message) => message.params);

    return { posted, announced, fire, send, select, anchors, body, first, second, input };
};

describe("화면 댓글의 심은 스크립트", () =>
{
    it("댓글 모드가 꺼져 있으면 누르거나 글을 골라도 아무것도 보내지 않는다 — 사람이 켜지 않은 동안 화면의 내용이 창으로 새지 않게", () =>
    {
        const page = setup();

        page.select("우유 사기", page.first);
        page.fire("mouseup", {});

        const click = page.fire("click", { target: page.first, clientX: 60, clientY: 30 });

        expect(page.anchors()).toEqual([]);
        expect(click.prevented).toBe(false);
    });

    it("댓글 모드에서 요소를 누르면 이름표 · 참조 · 누른 자리의 % 를 os/anchor 로 보내고, 화면 본래의 누름은 막는다", () =>
    {
        const page = setup();

        page.send("os/comment-mode", { on: true, self: false });

        const click = page.fire("click", { target: page.first, clientX: 60, clientY: 30 });

        expect(click.prevented).toBe(true);
        expect(page.anchors()).toEqual([{
            anchor: { kind: "element", label: "우유 사기", ref: "ul > li:nth-of-type(1)", point: { x: 25, y: 25 } },
            rect: { left: 10, top: 20, width: 200, height: 40 },
        }]);

        page.send("os/comment-mode", { on: false, self: false });
        page.fire("click", { target: page.first, clientX: 60, clientY: 30 });

        expect(page.anchors()).toHaveLength(1);
    });

    it("댓글 모드에서 글을 고르면 고른 글을 보내고, 입력칸 · 비밀번호 칸 안의 고르기는 보내지 않는다", () =>
    {
        const page = setup();

        page.send("os/comment-mode", { on: true, self: false });
        page.select("우유", page.first);
        page.fire("mouseup", {});
        // 글을 고른 뒤 따라오는 누름은 요소로 보내지 않는다
        page.fire("click", { target: page.first, clientX: 60, clientY: 30 });
        page.select("비밀", page.input);
        page.fire("mouseup", {});

        expect(page.anchors()).toEqual([{ anchor: { kind: "text", text: "우유" }, rect: { left: 1, top: 2, width: 3, height: 4 } }]);
    });

    it("창이 보낸 핀을 고정점 자리에 세우고, 누르면 그 스레드를 열어 달라고 알린다. 고정점을 찾지 못한 핀은 세우지 않는다", () =>
    {
        const page = setup();

        page.send("os/pins", { pins: [
            { threadId: "th1", anchor: { kind: "element", label: "우유 사기", ref: "ul > li:nth-of-type(1)", point: { x: 50, y: 50 } }, faces: ["김", "이"] },
            { threadId: "lost", anchor: { kind: "element", label: "사라진 카드", ref: "ul > li:nth-of-type(9)" }, faces: ["김"] },
        ] });

        const layer = page.body.children.find((child) => child.getAttribute("data-os-pins") !== null);
        const pins = layer?.children ?? [];

        expect(pins.map((pin) => pin.getAttribute("data-os-pin"))).toEqual(["th1"]);
        expect(pins[0]?.style.left).toBe("110px");
        expect(pins[0]?.style.top).toBe("40px");
        expect(pins[0]?.children.map((face) => face.textContent)).toEqual(["김", "이"]);

        (pins[0]?.listeners.get("click") ?? []).forEach((listener) => listener({ preventDefault: () => undefined, stopPropagation: () => undefined }));

        expect(page.posted.filter((message) => message.method === "os/pin-open")).toMatchObject([{ method: "os/pin-open", params: { threadId: "th1", rect: { left: 0, top: 0 } } }]);
    });

    it("보이는 자리 밖에 선 핀의 수를 알린다 — 창이 「댓글 더 보기 n」을 세운다", () =>
    {
        const page = setup();

        page.send("os/pins", { pins: [
            { threadId: "near", anchor: { kind: "element", label: "", ref: "ul > li:nth-of-type(1)" }, faces: ["김"] },
            { threadId: "far", anchor: { kind: "element", label: "", ref: "ul > li:nth-of-type(2)" }, faces: ["김"] },
        ] });

        expect(page.posted.filter((message) => message.method === "os/pins-offscreen").map((message) => message.params)).toEqual([{ count: 1 }]);
    });

    it("스스로 고르는 화면이면 흉내는 고르지도 핀을 세우지도 않고 알림만 전한다", () =>
    {
        const page = setup();
        const pins = [{ threadId: "th1", anchor: { kind: "point", x: 10, y: 10 }, faces: ["김"] }];

        page.send("os/comment-mode", { on: true, self: true });
        page.send("os/pins", { pins });

        const click = page.fire("click", { target: page.first, clientX: 60, clientY: 30 });

        expect(click.prevented).toBe(false);
        expect(page.anchors()).toEqual([]);
        expect(page.body.children.some((child) => child.getAttribute("data-os-pins") !== null)).toBe(false);
        expect(page.announced).toEqual([{ on: true }, { pins }]);
    });
});
