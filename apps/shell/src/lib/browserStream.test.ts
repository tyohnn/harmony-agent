import { describe, expect, it } from "vitest";

import { addressOf, isBlankPage, tabLabel, closedReason, CONSOLE_TEXT_LIMIT, consoleClock, devicePoint, incoming, keyInput, mouseInput, openableInTab, pageSize, wheelInput } from "./browserStream";

const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };

describe("자리의 브라우저 스트림", () =>
{
    it("프레임과 주소(활성 탭의 주소)를 읽고, 사이드 패널이 쓰지 않는 말과 깨진 텍스트는 지나친다", () =>
    {
        const frame = { type: "frame", seq: 3, data: "AAAA", metadata: { deviceWidth: 1280, deviceHeight: 720, pageScaleFactor: 1 } };

        expect(incoming(JSON.stringify(frame))).toEqual({ type: "frame", seq: 3, data: "AAAA", metadata: { deviceWidth: 1280, deviceHeight: 720 } });
        expect(incoming(JSON.stringify({ type: "url", url: "https://example.com/" }))).toEqual({ type: "url", url: "https://example.com/" });
        expect(incoming(JSON.stringify({ type: "tabs", tabs: [{ active: false, url: "https://a.example/" }, { active: true, url: "https://b.example/", title: "b" }] }))).toEqual({
            type: "tabs",
            url: "https://b.example/",
            tabs: [{ id: undefined, title: "", url: "https://a.example/", active: false }, { id: undefined, title: "b", url: "https://b.example/", active: true }],
        });
        expect(incoming(JSON.stringify({ type: "tabs", tabs: [{ active: true, tabId: "t2", title: null, label: null, url: "about:blank" }] })))
            .toMatchObject({ tabs: [{ id: "t2", title: "", url: "about:blank", active: true }] });
        expect(incoming(JSON.stringify({ type: "tabs", tabs: [] }))).toBeUndefined();
        expect(incoming(JSON.stringify({ type: "status", connected: true }))).toBeUndefined();
        expect(incoming("깨진 텍스트")).toBeUndefined();
    });

    it("콘솔의 텍스트와 페이지의 오류를 콘솔 한 줄로 읽고, 수준은 log · warn · error 셋으로 접으며, 긴 텍스트는 잘라 담는다", () =>
    {
        const at = 1_785_038_682_238;

        expect(incoming(JSON.stringify({ type: "console", level: "warning", text: "느려요", timestamp: at, args: [{ type: "string", value: "느려요" }] })))
            .toEqual({ type: "console", level: "warn", message: "느려요", timestamp: at });
        expect(incoming(JSON.stringify({ type: "console", level: "error", text: "실패", timestamp: at }))).toMatchObject({ level: "error" });
        expect(incoming(JSON.stringify({ type: "console", level: "debug", text: "자세히", timestamp: at }))).toMatchObject({ level: "log" });
        expect(incoming(JSON.stringify({ type: "page_error", text: "TypeError: x is undefined", line: 3, column: null, timestamp: at })))
            .toEqual({ type: "console", level: "error", message: "TypeError: x is undefined", timestamp: at });

        const long = incoming(JSON.stringify({ type: "console", level: "log", text: "가".repeat(CONSOLE_TEXT_LIMIT * 10), timestamp: at }));

        expect(long?.type === "console" ? long.message.length : 0).toBe(CONSOLE_TEXT_LIMIT + 1);
        expect(consoleClock(new Date(Number.NaN))).toBe("");
        expect(consoleClock(new Date(2026, 10, 8, 15, 4, 12))).toMatch(/^오후 3:04:12$/u);
    });

    it("사이드 패널에 줄여 그린 캔버스의 점을 페이지의 좌표로 되돌리고, 비율을 지키느라 남은 띠는 그림 밖이다", () =>
    {
        const device = { width: 1280, height: 720 };
        const box = { left: 100, top: 50, width: 640, height: 480 };

        // 640 × 360 으로 그려지고 위아래로 60씩 남는다
        expect(devicePoint(100 + 320, 50 + 60 + 180, box, device)).toEqual({ x: 640, y: 360 });
        expect(devicePoint(100, 50 + 60, box, device)).toEqual({ x: 0, y: 0 });
        expect(devicePoint(100 + 320, 50 + 10, box, device)).toBeUndefined();
        expect(devicePoint(1, 1, box, { width: 0, height: 0 })).toBeUndefined();
        // 실물의 프레임은 1280 × 577 그림에 deviceHeight 720 을 적는다. 페이지는 그림이 보이는 쪽이다
        expect(pageSize(1280, { width: 1280, height: 577 })).toEqual({ width: 1280, height: 577 });
        expect(pageSize(1280, { width: 640, height: 360 })).toEqual({ width: 1280, height: 720 });
    });

    it("마우스 · 휠 · 키를 agent-browser 의 입력으로 바꾸고, 단축키에는 글자를 넣지 않는다", () =>
    {
        expect(JSON.parse(mouseInput("mousePressed", { x: 40, y: 40 }, 0, 1, none))).toEqual({ type: "input_mouse", eventType: "mousePressed", x: 40, y: 40, button: "left", clickCount: 1, modifiers: 0 });
        expect(JSON.parse(mouseInput("mouseMoved", { x: 1, y: 2 }, 0, 0, none))).toMatchObject({ button: "none", clickCount: 0 });
        expect(JSON.parse(wheelInput({ x: 1, y: 2 }, 0, 120, { ...none, shiftKey: true }))).toEqual({ type: "input_mouse", eventType: "mouseWheel", x: 1, y: 2, deltaX: 0, deltaY: 120, modifiers: 8 });
        expect(JSON.parse(keyInput("keyDown", { ...none, key: "a", code: "KeyA" }))).toEqual({ type: "input_keyboard", eventType: "keyDown", key: "a", code: "KeyA", modifiers: 0, text: "a" });
        expect(JSON.parse(keyInput("keyDown", { ...none, ctrlKey: true, key: "a", code: "KeyA" }))).not.toHaveProperty("text");
        expect(JSON.parse(keyInput("keyDown", { ...none, key: "Enter", code: "Enter" }))).toMatchObject({ text: "\r" });
        expect(JSON.parse(keyInput("keyUp", { ...none, key: "a", code: "KeyA" }))).not.toHaveProperty("text");
    });

    it("문지기가 닫은 이유를 사용자 메시지로 보이고, 새 탭으로는 http · https 만 열며, 스킴 없이 적은 주소는 https 로 연다", () =>
    {
        expect(closedReason(4401)).toContain("연결 시간이 지났어요");
        expect(closedReason(4408)).toContain("한동안 쓰지 않아");
        expect(closedReason(1006)).toContain("연결이 끊겼어요");
        expect(openableInTab("https://example.com")).toBe(true);
        expect(openableInTab("about:blank")).toBe(false);
        expect(openableInTab("javascript:alert(1)")).toBe(false);
        expect(openableInTab("https://user:pw@example.com/")).toBe(false);
        expect(addressOf(" example.com/a ")).toBe("https://example.com/a");
        expect(addressOf("http://example.com")).toBe("http://example.com");
        expect(addressOf("javascript:alert(1)")).toBe("javascript:alert(1)");
    });
});

describe("탭 줄", () =>
{
    it("탭의 이름은 제목이 먼저이고, 없으면 호스트, 빈 탭이면 새 탭의 이름이다", () =>
    {
        expect(tabLabel({ title: " 시작 ", url: "https://docs.example.com/start" }, "새 탭")).toBe("시작");
        expect(tabLabel({ title: "", url: "https://docs.example.com/start" }, "새 탭")).toBe("docs.example.com");
        expect(tabLabel({ title: "", url: "about:blank" }, "새 탭")).toBe("새 탭");
        expect(isBlankPage("")).toBe(true);
        expect(isBlankPage("about:blank")).toBe(true);
        expect(isBlankPage("https://example.com/")).toBe(false);
    });
});
