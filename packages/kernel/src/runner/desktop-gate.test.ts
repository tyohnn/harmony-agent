import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";
import { WebSocket, type RawData } from "ws";

import { startGate, viewerHash, viewersFileWith, type ViewerEntry } from "./browser-gate";

/**
 * 데스크톱의 문지기(2026-11-23). 진짜 x11vnc 대신 판(`RFB 003.008`)을 먼저 내고 받은 바이트를 모으는 가짜 VNC 를 세워, 키의 확인 · 자리 · 입력 거르기를 잰다.
 */
const temp = mkdtempSync(join(tmpdir(), "os-playground-desktop-gate-"));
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

const bytes = (data: RawData): Buffer => (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data));

const VERSION = Buffer.from("RFB 003.008\n");
const HANDSHAKE = Buffer.concat([VERSION, Buffer.from([1, 1])]);
const KEY = Buffer.from([4, 1, 0, 0, 0, 0, 0, 0x61]);
const POINTER = Buffer.from([5, 1, 0, 10, 0, 20]);
const UPDATE = Buffer.from([3, 1, 0, 0, 0, 0, 5, 0, 3, 32]);

/** 가짜 VNC. 이어지면 판을 내고 받은 바이트를 모은다 */
const fakeVnc = async (): Promise<{ readonly port: number; readonly received: () => Buffer; readonly connections: () => number }> =>
{
    const chunks: Array<Buffer> = [];
    const sockets: Array<Socket> = [];
    let connections = 0;
    const server = createServer((socket) =>
    {
        connections += 1;
        sockets.push(socket);
        socket.write(VERSION);
        socket.on("data", (data: Buffer) => chunks.push(data));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;

    open.push({
        close: () => new Promise<void>((done) =>
        {
            for (const socket of sockets)
            {
                socket.destroy();
            }

            server.close(() => done());
        }),
    });

    return { port, received: () => Buffer.concat(chunks), connections: () => connections };
};

const gateFor = async (vncPort: number, idleMs = 60_000, vncViewPort = vncPort): Promise<number> =>
{
    // ⚠ 브라우저의 스트림은 쓰지 않는다. 데스크톱의 키가 브라우저로 가면 닿지 않는 주소에서 실패한다
    const gate = await startGate({ port: 0, upstream: "ws://127.0.0.1:1", viewersFile: viewers, idleMs, vncPort, vncViewPort });

    open.push(gate);

    return gate.port;
};

const connect = (port: number): Promise<{ readonly socket: WebSocket; readonly received: Array<Buffer>; readonly closed: Promise<number> }> =>
    new Promise((resolve, reject) =>
    {
        const socket = new WebSocket(`ws://127.0.0.1:${port}`);
        const received: Array<Buffer> = [];
        const closed = new Promise<number>((done) => socket.on("close", (code) => done(code)));

        socket.on("message", (data) => received.push(bytes(data)));
        socket.on("open", () => resolve({ socket, received, closed }));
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

const allow = (entries: ReadonlyArray<{ readonly token: string } & Omit<ViewerEntry, "hash">>): void =>
{
    const now = Date.now();

    writeFileSync(viewers, entries.reduce<string | undefined>((file, { token, ...entry }) => viewersFileWith(file, { hash: viewerHash(token), ...entry }, now), undefined) ?? "");
};

const hello = (token: string, target?: "desktop"): string => JSON.stringify({ type: "viewer", token, ...(target === undefined ? {} : { target }) });

describe("데스크톱의 문지기", () =>
{
    it("첫 메시지가 데스크톱을 고르면 키를 확인한 뒤 VNC 의 TCP 포트로 바이트를 그대로 잇는다", async () =>
    {
        const vnc = await fakeVnc();
        const port = await gateFor(vnc.port);

        allow([{ token: "조작-키", expiresAt: Date.now() + 60_000, target: "desktop", control: true }]);

        const viewer = await connect(port);

        viewer.socket.send(hello("조작-키", "desktop"));
        await until(() => viewer.received.length > 0);
        viewer.socket.send(Buffer.concat([HANDSHAKE, KEY, POINTER]));
        await until(() => vnc.received().length >= HANDSHAKE.length + KEY.length + POINTER.length);

        expect(Buffer.concat(viewer.received)).toEqual(VERSION);
        expect(vnc.received()).toEqual(Buffer.concat([HANDSHAKE, KEY, POINTER]));
    });

    it("키가 맞지 않으면 데스크톱도 VNC 에 잇지 않고 4401 로 닫는다", async () =>
    {
        const vnc = await fakeVnc();
        const port = await gateFor(vnc.port);

        allow([{ token: "맞는-키", expiresAt: Date.now() + 60_000, target: "desktop", control: true }]);

        const viewer = await connect(port);

        viewer.socket.send(hello("틀린-키", "desktop"));

        expect(await viewer.closed).toBe(4401);
        expect(vnc.connections()).toBe(0);
    });

    it("브라우저의 키로 데스크톱을 열지 못하고, 데스크톱의 키로 브라우저를 열지 못한다", async () =>
    {
        const vnc = await fakeVnc();
        const port = await gateFor(vnc.port);

        allow([
            { token: "브라우저-키", expiresAt: Date.now() + 60_000 },
            { token: "데스크톱-키", expiresAt: Date.now() + 60_000, target: "desktop", control: true },
        ]);

        const asDesktop = await connect(port);

        asDesktop.socket.send(hello("브라우저-키", "desktop"));
        expect(await asDesktop.closed).toBe(4401);

        const asBrowser = await connect(port);

        asBrowser.socket.send(hello("데스크톱-키"));
        expect(await asBrowser.closed).toBe(4401);
        expect(vnc.connections()).toBe(0);
    });

    it("보기만 하는 키의 데스크톱 연결은 키보드 · 마우스 · 클립보드 입력을 VNC 로 넘기지 않는다", async () =>
    {
        const vnc = await fakeVnc();
        const port = await gateFor(vnc.port);

        allow([{ token: "보기-키", expiresAt: Date.now() + 60_000, target: "desktop", control: false }]);

        const viewer = await connect(port);

        viewer.socket.send(hello("보기-키", "desktop"));
        await until(() => viewer.received.length > 0);
        viewer.socket.send(Buffer.concat([HANDSHAKE, KEY, UPDATE, POINTER]));
        await until(() => vnc.received().length >= HANDSHAKE.length + UPDATE.length);
        await new Promise((resolve) => setTimeout(resolve, 30));

        expect(vnc.received()).toEqual(Buffer.concat([HANDSHAKE, UPDATE]));
    });

    it("데스크톱 연결은 키보드 · 마우스 입력만 유휴 시간을 되돌리고, 화면을 달라는 요청은 되돌리지 않는다", async () =>
    {
        const vnc = await fakeVnc();
        const port = await gateFor(vnc.port, 120);

        allow([{ token: "조작-키", expiresAt: Date.now() + 60_000, target: "desktop", control: true }]);

        const viewer = await connect(port);

        viewer.socket.send(hello("조작-키", "desktop"));
        viewer.socket.send(HANDSHAKE);

        for (let round = 0; round < 3; round += 1)
        {
            await new Promise((resolve) => setTimeout(resolve, 70));
            viewer.socket.send(POINTER);
        }

        expect(viewer.socket.readyState).toBe(WebSocket.OPEN);

        for (let round = 0; round < 3; round += 1)
        {
            await new Promise((resolve) => setTimeout(resolve, 70));
            viewer.socket.send(UPDATE);
        }

        expect(await viewer.closed).toBe(4408);
    });

    it("보기만 하는 키는 보기 전용 VNC 에, 누를 수 있는 키는 누르는 VNC 에 잇는다 — 거르개에 구멍이 나도 서버가 입력을 버리게", async () =>
    {
        const control = await fakeVnc();
        const viewOnly = await fakeVnc();
        const port = await gateFor(control.port, 60_000, viewOnly.port);

        allow([
            { token: "보기-키", expiresAt: Date.now() + 60_000, target: "desktop", control: false },
            { token: "조작-키", expiresAt: Date.now() + 60_000, target: "desktop", control: true },
        ]);

        const watcher = await connect(port);

        watcher.socket.send(hello("보기-키", "desktop"));
        await until(() => viewOnly.connections() === 1);

        expect(control.connections()).toBe(0);

        const operator = await connect(port);

        operator.socket.send(hello("조작-키", "desktop"));
        await until(() => control.connections() === 1);

        expect(viewOnly.connections()).toBe(1);
    });
});
