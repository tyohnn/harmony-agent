import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 자리의 데스크톱 화면을 여는 창구의 답(2026-11-23). 열리면 문지기 주소 · 보기 키 · 만료 · 누를 수 있는지이고, 볼 수 없는 컴퓨터면 그 이유이다.
 * 볼 수 없거나 실패한 것은 `Sent` 의 상태 번호와 이유로 온다(404 · 502).
 */
export const DesktopOpening = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("ready"), url: Schema.String, token: Schema.String, expiresAt: Schema.Number, control: Schema.Boolean }),
    Schema.Struct({ kind: Schema.Literal("unavailable"), reason: Schema.String }),
]);

export type DesktopOpening = typeof DesktopOpening.Type;

/** 자리의 데스크톱 화면을 연다 */
export const openDesktop = (sessionId: string): Promise<Sent<DesktopOpening>> => send(DesktopOpening, paths.desktopApi(sessionId), json("POST", {}));

/**
 * 화면 연결이 닫힌 이유(문지기의 닫는 코드). 입력이 없어 닫았으면(4408) · 키가 만료됐으면(4401) 그렇다고 알리고, 나머지는 끊겼다고만 한다.
 */
export const desktopClosedReason = (code: number | undefined): string =>
{
    switch (code)
    {
        case 4408:
            return "한동안 입력이 없어 연결을 닫았어요.";
        case 4401:
            return "연결한 지 오래되어 닫았어요.";
        default:
            return "화면 연결이 끊겼어요.";
    }
};

/** 문지기에게 보내는 첫 메시지. 키는 주소가 아니라 이 메시지에 싣는다 */
export const desktopHello = (token: string): string => JSON.stringify({ type: "viewer", token, target: "desktop" });
