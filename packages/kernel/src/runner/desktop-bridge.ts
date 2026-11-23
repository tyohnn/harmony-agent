import { connect } from "node:net";

import { WebSocket, type RawData } from "ws";

import { rfbClientFilter } from "./rfb-filter";

/**
 * 데스크톱 문지기의 다리(2026-11-23). 키를 확인한 WebSocket 을 자리의 VNC(`127.0.0.1` 의 TCP)에 잇는다. 창의 noVNC 가 이 연결로 RFB 를 그대로 말한다.
 *
 * ⚠ 클라이언트 → VNC 쪽은 `rfbClientFilter` 를 지난다. 보기만 하는 키(`control: false`)는 키보드 · 마우스 · 클립보드를 넘기지 못하고, 모르는 메시지는 닫는다(1008).
 * ⚠ 유휴 시간은 키보드 · 마우스 · 클립보드 입력만 되돌린다. 화면을 달라는 요청은 쉬지 않고 오므로 세지 않는다. 키가 만료되어도 끊는다.
 *    끊어야 샌드박스의 유휴 시간이 흘러 멈춘다.
 */
export interface DesktopBridge
{
    readonly port: number;
    readonly expiresAt: number;
    readonly control: boolean;
    readonly idleMs: number;
    readonly now: () => number;
}

const bytes = (data: RawData): Buffer => (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data));

export const bridgeDesktop = (client: WebSocket, options: DesktopBridge): void =>
{
    const vnc = connect({ host: "127.0.0.1", port: options.port });
    const filter = rfbClientFilter({ control: options.control });
    let idle: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const closeBoth = (code: number, reason: string): void =>
    {
        if (done)
        {
            return;
        }

        done = true;

        if (idle !== undefined)
        {
            clearTimeout(idle);
        }

        clearTimeout(expiry);
        vnc.destroy();

        if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING)
        {
            client.close(code, reason);
        }
    };

    const touch = (): void =>
    {
        if (idle !== undefined)
        {
            clearTimeout(idle);
        }

        idle = setTimeout(() => closeBoth(4408, "입력이 없어 닫았어요"), options.idleMs);
    };

    const expiry = setTimeout(() => closeBoth(4401, "보기 키가 만료됐어요"), Math.max(0, options.expiresAt - options.now()));

    touch();

    vnc.on("data", (data) =>
    {
        if (client.readyState === WebSocket.OPEN)
        {
            client.send(data);
        }
    });
    vnc.on("close", () => closeBoth(1011, "데스크톱의 화면이 닫혔어요"));
    vnc.on("error", () => closeBoth(1011, "데스크톱의 화면에 닿지 못했어요"));

    client.on("message", (data) =>
    {
        const out = filter(bytes(data));

        if (out.forward.length > 0)
        {
            // ⚠ 잇는 중이면 소켓이 쌓아 두었다가 이어진 뒤에 보낸다
            vnc.write(out.forward);
        }

        if (out.input)
        {
            touch();
        }

        if (out.broken)
        {
            closeBoth(1008, "알 수 없는 입력이라 닫았어요");
        }
    });
    client.on("close", () => closeBoth(1000, ""));
    client.on("error", () => closeBoth(1011, ""));
};
