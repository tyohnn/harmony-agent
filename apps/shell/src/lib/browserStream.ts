import { Option, Schema } from "effect";

import { checkLink } from "@os-playground/apps";

/**
 * 자리의 브라우저 스트림과 주고받는 말(13b). 스트림은 agent-browser 의 것이고 문지기가 그대로 넘긴다
 * (`docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md`).
 *
 * ⚠ 첫 메시지는 보기 키(`viewer`)다. 문지기는 그 뒤에야 스트림에 잇는다. 키는 주소에 담지 않는다.
 * ⚠ 프레임은 ack 로 받는다. 그린 프레임의 `seq` 를 돌려보내야 다음 프레임이 온다. 느린 셸에도 지난 화면이 밀려 쌓이지 않는다.
 * ⚠ 좌표는 페이지의 CSS 픽셀이다. 사이드 패널에 줄여 그린 캔버스의 좌표를 프레임의 `deviceWidth` · `deviceHeight` 로 되돌린다.
 */
const Frame = Schema.Struct({
    type: Schema.Literal("frame"),
    seq: Schema.Number,
    data: Schema.String,
    metadata: Schema.Struct({ deviceWidth: Schema.Number, deviceHeight: Schema.Number }),
});

const Url = Schema.Struct({ type: Schema.Literal("url"), url: Schema.String });

const Tabs = Schema.Struct({
    type: Schema.Literal("tabs"),
    tabs: Schema.Array(Schema.Struct({
        active: Schema.Boolean,
        url: Schema.String,
        tabId: Schema.optionalKey(Schema.NullOr(Schema.String)),
        title: Schema.optionalKey(Schema.NullOr(Schema.String)),
    })),
});

const Console = Schema.Struct({ type: Schema.Literal("console"), level: Schema.String, text: Schema.String, timestamp: Schema.Number });

const PageError = Schema.Struct({ type: Schema.Literal("page_error"), text: Schema.String, timestamp: Schema.Number });

const Message = Schema.Union([Frame, Url, Tabs, Console, PageError]);

export type StreamFrame = typeof Frame.Type;

export type ConsoleLevel = "log" | "warn" | "error";

/** 콘솔 한 줄. `timestamp` 는 epoch 밀리초다 */
export interface ConsoleLine
{
    readonly type: "console";
    readonly level: ConsoleLevel;
    readonly message: string;
    readonly timestamp: number;
}

/** 자리의 브라우저의 탭 하나. `id` 는 agent-browser 의 `t1` · `t2` 이고, 없는 탭(옛 버전)은 선택하거나 닫지 못한다 */
export interface BrowserTab
{
    readonly id: string | undefined;
    readonly title: string;
    readonly url: string;
    readonly active: boolean;
}

export type Incoming = StreamFrame | { readonly type: "url"; readonly url: string } | { readonly type: "tabs"; readonly tabs: ReadonlyArray<BrowserTab>; readonly url: string } | ConsoleLine;

/** 빈 탭의 주소. 주소 줄에는 비워 두고 사이드 패널은 빈 화면을 세운다 */
export const isBlankPage = (url: string): boolean => url === "" || url === "about:blank";

/** 탭 줄에 적을 이름. 제목이 없으면 호스트, 빈 탭이면 `blank` 를 준다 */
export const tabLabel = (tab: Pick<BrowserTab, "title" | "url">, blank: string): string =>
{
    if (tab.title.trim() !== "")
    {
        return tab.title.trim();
    }

    if (isBlankPage(tab.url))
    {
        return blank;
    }

    return URL.canParse(tab.url) ? new URL(tab.url).hostname : tab.url;
};

/** 콘솔 한 줄의 텍스트는 이만큼에서 자른다. 페이지가 아주 긴 텍스트를 쏟아도 사이드 패널을 연 사람의 탭이 묶이지 않게 한다 */
export const CONSOLE_TEXT_LIMIT = 2000;

const clip = (text: string): string => (text.length > CONSOLE_TEXT_LIMIT ? `${text.slice(0, CONSOLE_TEXT_LIMIT)}…` : text);

const CLOCK = new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit", second: "2-digit" });

/** 콘솔 줄의 시각. 보는 사람 브라우저의 언어와 상관없이 셸의 다른 시각과 같은 모양이다 */
export const consoleClock = (timestamp: Date): string => (Number.isNaN(timestamp.getTime()) ? "" : CLOCK.format(timestamp));

/** CDP 의 `Runtime.consoleAPICalled` 수준(log · info · debug · warning · error · assert …)을 셋으로 접는다 */
const levelOf = (level: string): ConsoleLevel =>
{
    switch (level)
    {
        case "warning":
        case "warn":
            return "warn";
        case "error":
        case "assert":
            return "error";
        default:
            return "log";
    }
};

const decodeMessage = Schema.decodeUnknownOption(Schema.fromJsonString(Message));

/**
 * 스트림이 보낸 메시지. 사이드 패널이 쓰는 프레임 · 주소 · 콘솔만 읽고 나머지(`status` 등)는 `undefined` 다.
 * ⚠ 연결하자마자 오는 것은 `url` 이 아니라 `tabs` 다(2026-11-08 실물). 탭 줄과 함께 활성 탭의 주소를 `url` 로 읽는다.
 * ⚠ 콘솔은 agent-browser 의 `console`(`level` · `text` · `timestamp`, 날 CDP 값인 `args` 는 버린다)과 `page_error` 를 한 꼴로 읽고, 텍스트는 `CONSOLE_TEXT_LIMIT` 에서 자른다.
 */
export const incoming = (text: string): Incoming | undefined =>
{
    const decoded = Option.getOrUndefined(decodeMessage(text));

    switch (decoded?.type)
    {
        case "tabs":
        {
            const tabs = decoded.tabs.map((tab) => ({ id: tab.tabId ?? undefined, title: tab.title ?? "", url: tab.url, active: tab.active }));
            const active = tabs.find((tab) => tab.active);

            return active === undefined ? undefined : { type: "tabs", tabs, url: active.url };
        }
        case "console":
            return { type: "console", level: levelOf(decoded.level), message: clip(decoded.text), timestamp: decoded.timestamp };
        case "page_error":
            return { type: "console", level: "error", message: clip(decoded.text), timestamp: decoded.timestamp };
        default:
            return decoded;
    }
};

export const viewerHello = (token: string): string => JSON.stringify({ type: "viewer", token });

/** 사이드 패널이 받는 프레임의 빠르기. ack 로 한 장씩 받고 초당 15장을 넘기지 않는다 */
export const STREAM_CONFIG: ReadonlyArray<string> = [JSON.stringify({ type: "config", pacing: "ack" }), JSON.stringify({ type: "config", maxFps: 15 })];

export const ack = (seq: number): string => JSON.stringify({ type: "ack", seq });

/**
 * 프레임이 덮는 페이지의 크기(CSS 픽셀). 그림의 높이가 `deviceHeight` 와 다를 수 있다(실물: 1280 × 720 이라 적고 그림은 1280 × 577, 2026-11-08).
 * 그림이 보이는 쪽 그대로이므로 비율은 그림을 따르고, 크기는 `deviceWidth` 로 맞춘다.
 */
export const pageSize = (deviceWidth: number, image: Device): Device =>
    (image.width <= 0 ? { width: 0, height: 0 } : { width: deviceWidth, height: (image.height * deviceWidth) / image.width });

export interface Box
{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface Device
{
    readonly width: number;
    readonly height: number;
}

/**
 * 캔버스 위의 한 점을 페이지의 좌표로 되돌린다. 캔버스는 비율을 지키며 가운데에 그려지므로(`object-contain`) 남는 띠를 뺀다.
 * 그림 밖이면 `undefined` 다.
 */
export const devicePoint = (clientX: number, clientY: number, box: Box, device: Device): { readonly x: number; readonly y: number } | undefined =>
{
    if (device.width <= 0 || device.height <= 0 || box.width <= 0 || box.height <= 0)
    {
        return undefined;
    }

    const scale = Math.min(box.width / device.width, box.height / device.height);
    const offsetX = (box.width - device.width * scale) / 2;
    const offsetY = (box.height - device.height * scale) / 2;
    const x = (clientX - box.left - offsetX) / scale;
    const y = (clientY - box.top - offsetY) / scale;

    if (x < 0 || y < 0 || x > device.width || y > device.height)
    {
        return undefined;
    }

    return { x: Math.round(x), y: Math.round(y) };
};

export interface Modifiers
{
    readonly altKey: boolean;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
}

/** CDP 의 조합 키 비트(Alt 1 · Ctrl 2 · Meta 4 · Shift 8) */
export const modifierBits = (event: Modifiers): number =>
    (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);

const BUTTONS = ["left", "middle", "right"] as const;

export type MouseKind = "mousePressed" | "mouseReleased" | "mouseMoved";

export const mouseInput = (eventType: MouseKind, point: { readonly x: number; readonly y: number }, button: number, clickCount: number, event: Modifiers): string =>
    JSON.stringify({
        type: "input_mouse",
        eventType,
        x: point.x,
        y: point.y,
        button: eventType === "mouseMoved" ? "none" : BUTTONS[button] ?? "left",
        clickCount: eventType === "mouseMoved" ? 0 : clickCount,
        modifiers: modifierBits(event),
    });

/** 휠. CDP 의 `mouseWheel` 을 그대로 넘긴다 */
export const wheelInput = (point: { readonly x: number; readonly y: number }, deltaX: number, deltaY: number, event: Modifiers): string =>
    JSON.stringify({ type: "input_mouse", eventType: "mouseWheel", x: point.x, y: point.y, deltaX, deltaY, modifiers: modifierBits(event) });

export interface KeyLike extends Modifiers
{
    readonly key: string;
    readonly code: string;
}

/**
 * 키 하나. 글자 키는 `text` 를 담아야 페이지에 글자가 들어간다. Ctrl · Meta 와 함께 누른 키는 단축키라 글자를 넣지 않는다.
 */
export const keyInput = (eventType: "keyDown" | "keyUp", event: KeyLike): string =>
{
    const printable = eventType === "keyDown" && [...event.key].length === 1 && !event.ctrlKey && !event.metaKey;

    return JSON.stringify({
        type: "input_keyboard",
        eventType,
        key: event.key,
        code: event.code,
        modifiers: modifierBits(event),
        ...(printable ? { text: event.key } : event.key === "Enter" && eventType === "keyDown" ? { text: "\r" } : {}),
    });
};

/** 연결이 닫힌 이유. 문지기가 선택한 코드를 사람에게 보일 말로 바꾼다 */
export const closedReason = (code: number): string =>
{
    switch (code)
    {
        case 4401:
            return "연결 시간이 지났어요. 다시 연결해 주세요.";
        case 4408:
            return "한동안 쓰지 않아 연결을 닫았어요. 다시 연결해 주세요.";
        case 1011:
            return "브라우저에 연결하지 못했어요. 잠시 뒤 다시 연결해 주세요.";
        default:
            return "연결이 끊겼어요. 다시 연결해 주세요.";
    }
};

/** 사람의 브라우저 새 탭으로 열 수 있는 주소인지. 드라이브의 링크와 같은 규칙(`checkLink`)이다 */
export const openableInTab = (url: string): boolean => url !== "" && checkLink({ url }).ok;

/** 주소 줄에 적은 것. 스킴 없이 적은 주소(`example.com`)는 https 로 연다 */
export const addressOf = (typed: string): string =>
{
    const trimmed = typed.trim();

    return /^[a-z][a-z0-9+.-]*:/iu.test(trimmed) ? trimmed : `https://${trimmed}`;
};
