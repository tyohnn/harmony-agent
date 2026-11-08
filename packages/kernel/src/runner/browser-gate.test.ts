import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer, type RawData } from "ws";

import { startGate, viewerExpiry, viewerHash, viewersFileWith, type Gate } from "./browser-gate";

/**
 * 브라우저 스트림의 문지기(13b). 진짜 agent-browser 대신 받은 말을 적어 두고 프레임 하나를 내는 가짜 스트림을 세워, 열쇠의 확인과 이어 넘기기를 잰다.
 */
const temp = mkdtempSync(join(tmpdir(), "os-playground-gate-"));
const viewers = join(temp, "viewers.json");
const open: Array<{ close: () => Promise<void> | void }> = [];

afterEach(async () =>
{
    for (const item of open.splice(0))
    {
        await item.close();
    }
});
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const asText = (data: RawData): string => (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");

/** 가짜 스트림. 연결되면 상태 한 줄을 내고, 받은 말을 모은다. 출처가 localhost 가 아니면 403 처럼 끊는다 */
const fakeStream = async (): Promise<{ readonly url: string; readonly received: Array<string>; readonly origins: Array<string | undefined>; readonly connections: () => number }> =>
{
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    const received: Array<string> = [];
    const origins: Array<string | undefined> = [];
    let connections = 0;

    server.on("connection", (socket, request) =>
    {
        connections += 1;
        origins.push(request.headers.origin);
        socket.send(JSON.stringify({ type: "status", connected: true }));
        socket.on("message", (data) => received.push(asText(data)));
    });
    await new Promise<void>((resolve) => server.on("listening", resolve));

    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;

    open.push({
        close: () => new Promise<void>((done) =>
        {
            for (const socket of server.clients)
            {
                socket.terminate();
            }

            server.close(() => done());
        }),
    });

    return { url: `ws://127.0.0.1:${port}`, received, origins, connections: () => connections };
};

const gateFor = async (upstream: string, idleMs = 60_000, now?: () => number): Promise<Gate> =>
{
    const gate = await startGate({ port: 0, upstream, viewersFile: viewers, idleMs, ...(now === undefined ? {} : { now }) });

    open.push(gate);

    return gate;
};

/** 창 쪽 연결. 닫힌 코드와 받은 말을 모은다 */
const connect = (port: number): Promise<{ readonly socket: WebSocket; readonly messages: Array<string>; readonly closed: Promise<number> }> =>
    new Promise((resolve, reject) =>
    {
        const socket = new WebSocket(`ws://127.0.0.1:${port}`);
        const messages: Array<string> = [];
        const closed = new Promise<number>((done) => socket.on("close", (code) => done(code)));

        socket.on("message", (data) => messages.push(asText(data)));
        socket.on("open", () => resolve({ socket, messages, closed }));
        socket.on("error", reject);
        open.push({ close: () => socket.terminate() });
    });

const until = async (check: () => boolean): Promise<void> =>
{
    for (let round = 0; round < 200 && !check(); round += 1)
    {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
};

const allow = (token: string, expiresAt: number, now = Date.now()): void => writeFileSync(viewers, viewersFileWith(undefined, { hash: viewerHash(token), expiresAt }, now));

describe("브라우저 스트림의 문지기", () =>
{
    it("첫 말이 맞는 열쇠가 아니면 연결을 닫고 스트림에 아무것도 넘기지 않는다", async () =>
    {
        const stream = await fakeStream();
        const gate = await gateFor(stream.url);

        allow("맞는-열쇠", Date.now() + 60_000);

        const wrong = await connect(gate.port);

        wrong.socket.send(JSON.stringify({ type: "viewer", token: "틀린-열쇠" }));
        expect(await wrong.closed).toBe(4401);

        const noHello = await connect(gate.port);

        noHello.socket.send(JSON.stringify({ type: "input_mouse", eventType: "mousePressed", x: 1, y: 1 }));
        expect(await noHello.closed).toBe(4401);
        expect(stream.connections()).toBe(0);
        expect(stream.received).toEqual([]);
    });

    it("맞는 열쇠는 127.0.0.1 의 스트림으로 이어지고 양쪽의 말을 바꾸지 않는다", async () =>
    {
        const stream = await fakeStream();
        const gate = await gateFor(stream.url);

        allow("맞는-열쇠", Date.now() + 60_000);

        const viewer = await connect(gate.port);
        const input = JSON.stringify({ type: "input_mouse", eventType: "mousePressed", x: 40, y: 40, button: "left", clickCount: 1 });

        viewer.socket.send(JSON.stringify({ type: "viewer", token: "맞는-열쇠" }));
        viewer.socket.send(input);
        await until(() => viewer.messages.length > 0 && stream.received.length > 0);

        expect(viewer.messages).toEqual([JSON.stringify({ type: "status", connected: true })]);
        expect(stream.received).toEqual([input]);
        expect(stream.origins).toEqual(["http://127.0.0.1"]);
    });

    it("열쇠가 만료되면 이어진 연결도 끊는다", async () =>
    {
        const stream = await fakeStream();
        let clock = 1_000_000;
        const gate = await gateFor(stream.url, 60_000, () => clock);

        allow("짧은-열쇠", clock + 50, clock);

        const viewer = await connect(gate.port);

        viewer.socket.send(JSON.stringify({ type: "viewer", token: "짧은-열쇠" }));
        clock += 50;
        expect(await viewer.closed).toBe(4401);
    });

    it("사람의 입력이 없는 연결은 유휴 시간이 지나면 끊고, 입력(ack 가 아니라)이 그 시간을 되돌린다", async () =>
    {
        const stream = await fakeStream();
        const gate = await gateFor(stream.url, 120);

        allow("맞는-열쇠", Date.now() + 60_000);

        const viewer = await connect(gate.port);

        viewer.socket.send(JSON.stringify({ type: "viewer", token: "맞는-열쇠" }));
        await until(() => viewer.messages.length > 0);

        for (let round = 0; round < 3; round += 1)
        {
            await new Promise((resolve) => setTimeout(resolve, 70));
            viewer.socket.send(JSON.stringify({ type: "input_keyboard", eventType: "keyDown", key: "a" }));
        }

        expect(viewer.socket.readyState).toBe(WebSocket.OPEN);

        for (let round = 0; round < 3; round += 1)
        {
            await new Promise((resolve) => setTimeout(resolve, 70));
            viewer.socket.send(JSON.stringify({ type: "ack", seq: round }));
        }

        expect(await viewer.closed).toBe(4408);
    });

    it("보기 목록에는 열쇠의 해시와 만료만 있고 원문은 없으며, 만료된 줄은 다음에 쓸 때 걷는다", () =>
    {
        const first = viewersFileWith(undefined, { hash: viewerHash("열쇠-하나"), expiresAt: 2_000 }, 1_000);
        const second = viewersFileWith(first, { hash: viewerHash("열쇠-둘"), expiresAt: 5_000 }, 3_000);

        expect(first).not.toContain("열쇠-하나");
        expect(viewerExpiry(first, "열쇠-하나", 1_500)).toBe(2_000);
        expect(viewerExpiry(first, "열쇠-하나", 2_000)).toBeUndefined();
        expect(viewerExpiry(second, "열쇠-하나", 3_000)).toBeUndefined();
        expect(viewerExpiry(second, "열쇠-둘", 3_000)).toBe(5_000);
        expect(viewerExpiry("깨진 글", "열쇠-둘", 3_000)).toBeUndefined();
        expect(JSON.parse(second)).toEqual({ viewers: [{ hash: viewerHash("열쇠-둘"), expiresAt: 5_000 }] });
    });
});
