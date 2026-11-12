import { Schema } from "effect";

import { sharedInFlight } from "./inFlight";
import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";

/**
 * 자리의 브라우저를 여는 창구의 답(13b). 열리면 스트림 주소 · 보기 키 · 만료이고, 브라우저가 없는 컴퓨터면 그 까닭이다.
 * 볼 수 없거나 실패한 것은 `Sent` 의 상태 번호와 까닭으로 온다(404 · 400 · 502).
 */
export const BrowserOpening = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("ready"), url: Schema.String, token: Schema.String, expiresAt: Schema.Number }),
    Schema.Struct({ kind: Schema.Literal("unavailable"), reason: Schema.String }),
]);

export type BrowserOpening = typeof BrowserOpening.Type;

export const Availability = Schema.Struct({ available: Schema.Boolean });

/** 이 컴퓨터에 브라우저가 있는지. 읽지 못하면 없는 것으로 본다 */
export const browserAvailable = async (sessionId: string): Promise<boolean> => (await read(Availability, paths.browserApi(sessionId)))?.available === true;

const opening = sharedInFlight<Sent<BrowserOpening>>();

/**
 * 자리의 브라우저를 연다. `open` 을 주면 열고 나서 그 주소로 간다.
 * ⚠ 같은 세션 · 같은 주소의 열기가 아직 답을 기다리면 그 답을 함께 받는다. 처음 열기는 샌드박스에 브라우저를 까는 일이라 두 번 보내지 않는다.
 */
export const openBrowser = (sessionId: string, open?: string): Promise<Sent<BrowserOpening>> =>
    opening(`${sessionId}\n${open ?? ""}`, () => send(BrowserOpening, paths.browserApi(sessionId), json("POST", open === undefined ? {} : { open })));

/** 사이드 패널이 자리의 브라우저에 시키는 일. 창구가 커널의 `BrowserAction` 으로 받는다 */
export type BrowserAction =
    | { readonly kind: "back" }
    | { readonly kind: "forward" }
    | { readonly kind: "tab-new"; readonly url?: string }
    | { readonly kind: "tab-select"; readonly tabId: string }
    | { readonly kind: "tab-close"; readonly tabId: string };

/**
 * 자리의 브라우저에 뒤로 · 앞으로 · 탭 일을 시킨다. 보기 키를 함께 받지만 이미 이어진 사이드 패널은 쓰지 않는다.
 * ⚠ 열기와 같은 창구라 데몬 · 스트림 · 문지기가 없으면 함께 띄운다.
 */
export const browserAction = (sessionId: string, action: BrowserAction): Promise<Sent<BrowserOpening>> =>
    send(BrowserOpening, paths.browserApi(sessionId), json("POST", { action }));
