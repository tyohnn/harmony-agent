import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { Option, Schema } from "effect";
import { WebSocket, WebSocketServer, type RawData } from "ws";

import { bridgeDesktop } from "./desktop-bridge";

/**
 * 브라우저 스트림의 문지기(13b). 자리의 샌드박스에서 agent-browser 의 스트림(`127.0.0.1:9223`, localhost 출처만 받는다) 앞에 서서,
 * 바깥(창)에서 들어온 WebSocket 의 첫 메시지에 실린 보기 키를 확인한 뒤 스트림으로 잇는다. 샌드박스의 포트 하나(`9224`)가 이 문지기로 열린다
 * (`docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md`).
 *
 * ⚠ **판정하지 않는다.** 누가 이 자리의 브라우저를 볼 수 있는지는 서버가 정하고, 서버는 허락한 키의 **해시**와 만료만 보기 목록(`viewers.json`)에 적는다.
 *    문지기는 그 목록에 있는 열쇠인지만 본다. 샌드박스의 셸이 목록을 읽어도 키 원문은 나오지 않는다.
 * ⚠ 키는 첫 메시지(`{"type":"viewer","token":…}`)로만 받고 주소에 싣지 않는다. 주소는 Vercel 의 라우트 로그에 남는다.
 * ⚠ 이어진 뒤에는 양쪽의 말을 바꾸지 않고 그대로 넘긴다. 사람이 보내는 입력(`input_*`)이 없는 채로 `idleMs` 가 지나면 끊고, 키가 만료되어도 끊는다.
 *    끊어야 샌드박스의 유휴 시간이 실행되어 멈춘다.
 * ⚠ 스트림에 이을 때 `Origin` 을 `http://127.0.0.1` 로 보낸다. agent-browser 의 스트림은 그 출처만 받는다.
 * ⚠ **데스크톱(2026-11-23)도 같은 포트로 받는다.** 첫 메시지가 `target: "desktop"` 이면 VNC(`127.0.0.1:5900`)의 TCP 로 잇는다(`desktop-bridge.ts`).
 *    키는 자리(브라우저 · 데스크톱)에 묶여 있어 한쪽의 키로 다른 쪽을 열지 못하고, 데스크톱의 키는 조작할 수 있는지(`control`)를 함께 든다.
 */
export const GATE_PORT = 9224;

export const STREAM_PORT = 9223;

/** 자리의 VNC 서버(x11vnc)가 `127.0.0.1` 에서 듣는 포트. 누를 수 있는 키가 잇는다 */
export const VNC_PORT = 5900;

/** 보기 전용 VNC 서버(`x11vnc -viewonly`)의 포트. 보기만 하는 키가 잇는다. 거르개에 구멍이 나도 서버가 입력을 버린다(보안 리뷰 2026-11-23) */
export const VNC_VIEW_PORT = 5901;

/** 첫 메시지를 기다리는 시간 */
const HELLO_MS = 5000;

/** 키가 여는 자리. 없으면 브라우저다(데스크톱 전에 적힌 줄과 같다) */
const Target = Schema.optionalKey(Schema.Literal("desktop"));

const Viewers = Schema.Struct({ viewers: Schema.Array(Schema.Struct({ hash: Schema.String, expiresAt: Schema.Number, target: Target, control: Schema.optionalKey(Schema.Boolean) })) });

const Hello = Schema.Struct({ type: Schema.Literal("viewer"), token: Schema.String, target: Target });

/** 보기 목록의 한 줄. 데스크톱의 줄은 `target` 과 조작할 수 있는지(`control`)를 든다 */
export interface ViewerEntry
{
    readonly hash: string;
    readonly expiresAt: number;
    readonly target?: "desktop";
    readonly control?: boolean;
}

const decodeViewers = Schema.decodeUnknownOption(Schema.fromJsonString(Viewers));

const decodeHello = Schema.decodeUnknownOption(Schema.fromJsonString(Hello));

/** 보기 키의 해시. 서버가 목록에 적는 것과 문지기가 견주는 것이 같다 */
export const viewerHash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** 보기 목록의 글. 만료된 줄은 걷고 새 줄을 더한다. 읽지 못하는 글이면 새 줄만 둔다 */
export const viewersFileWith = (existing: string | undefined, viewer: ViewerEntry, now: number): string =>
{
    const current = existing === undefined ? undefined : Option.getOrUndefined(decodeViewers(existing));
    const kept = current === undefined ? [] : current.viewers.filter((entry) => entry.expiresAt > now && entry.hash !== viewer.hash);

    return `${JSON.stringify({ viewers: [...kept, viewer] })}\n`;
};

/** 키가 그 자리(`target`, 없으면 브라우저)의 줄로 목록에 있고 아직 살아 있으면 그 줄, 아니면 `undefined` */
export const viewerEntry = (file: string | undefined, token: string, now: number, target?: "desktop"): ViewerEntry | undefined =>
{
    const parsed = file === undefined ? undefined : Option.getOrUndefined(decodeViewers(file));

    if (parsed === undefined)
    {
        return undefined;
    }

    const hash = viewerHash(token);

    return parsed.viewers.find((entry) => entry.hash === hash && entry.expiresAt > now && entry.target === target);
};

/** 브라우저의 키가 목록에 있고 아직 살아 있으면 그 만료 시각, 아니면 `undefined` */
export const viewerExpiry = (file: string | undefined, token: string, now: number): number | undefined => viewerEntry(file, token, now)?.expiresAt;

const text = (data: RawData): string => (Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)).toString("utf8");

/** 사람의 입력인지. 입력만 유휴 시간을 되돌린다(`ack` · `config` 는 아니다) */
const isInput = (message: string): boolean => /^\s*\{\s*"type"\s*:\s*"input_/u.test(message);

export interface GateOptions
{
    readonly port: number;
    /** 잇는 스트림의 주소(`ws://127.0.0.1:9223`) */
    readonly upstream: string;
    /** 보기 목록의 경로. 연결마다 다시 읽는다 */
    readonly viewersFile: string;
    readonly idleMs: number;
    /** 데스크톱의 VNC 포트(`127.0.0.1`). 주지 않으면 `VNC_PORT` 다 */
    readonly vncPort?: number;
    /** 보기 전용 VNC 포트(`127.0.0.1`). 주지 않으면 `VNC_VIEW_PORT` 다 */
    readonly vncViewPort?: number;
    readonly now?: () => number;
}

export interface Gate
{
    readonly port: number;
    readonly close: () => Promise<void>;
}

/** 문지기를 띄운다. 돌려주는 포트는 `0` 을 주었을 때 OS 가 선택한 것이다(테스트) */
export const startGate = (options: GateOptions): Promise<Gate> =>
    new Promise((resolve, reject) =>
    {
        const now = options.now ?? Date.now;
        const server = new WebSocketServer({ host: "0.0.0.0", port: options.port });

        server.on("error", reject);
        server.on("connection", (client) =>
        {
            const hello = setTimeout(() => client.close(4401, "보기 키가 없어요"), HELLO_MS);

            client.once("message", (data) =>
            {
                clearTimeout(hello);

                const greeting = Option.getOrUndefined(decodeHello(text(data)));
                const entry = greeting === undefined ? undefined : viewerEntry(readFile(options.viewersFile), greeting.token, now(), greeting.target);

                if (entry === undefined)
                {
                    client.close(4401, "보기 키가 맞지 않아요");

                    return;
                }

                if (entry.target === "desktop")
                {
                    const control = entry.control === true;

                    bridgeDesktop(client, { port: control ? options.vncPort ?? VNC_PORT : options.vncViewPort ?? VNC_VIEW_PORT, expiresAt: entry.expiresAt, control, idleMs: options.idleMs, now });

                    return;
                }

                bridge(client, options.upstream, entry.expiresAt, options.idleMs, now);
            });
        });
        server.on("listening", () =>
        {
            const address = server.address();
            const port = typeof address === "object" && address !== null ? address.port : options.port;

            resolve({
                port,
                close: () => new Promise<void>((done) =>
                {
                    for (const client of server.clients)
                    {
                        client.terminate();
                    }

                    server.close(() => done());
                }),
            });
        });
    });

const readFile = (path: string): string | undefined =>
{
    try
    {
        return readFileSync(path, "utf8");
    }
    catch
    {
        return undefined;
    }
};

/** 확인한 연결을 스트림에 잇는다. 양쪽의 말을 그대로 넘기고, 유휴 · 만료 · 어느 한쪽의 끊김에 둘 다 닫는다 */
const bridge = (client: WebSocket, upstreamUrl: string, expiresAt: number, idleMs: number, now: () => number): void =>
{
    const upstream = new WebSocket(upstreamUrl, { headers: { origin: "http://127.0.0.1" } });
    const queued: Array<string> = [];
    let idle: ReturnType<typeof setTimeout> | undefined;

    const closeBoth = (code: number, reason: string): void =>
    {
        if (idle !== undefined)
        {
            clearTimeout(idle);
        }

        clearTimeout(expiry);

        if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING)
        {
            client.close(code, reason);
        }

        if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING)
        {
            upstream.close();
        }
    };

    const touch = (): void =>
    {
        if (idle !== undefined)
        {
            clearTimeout(idle);
        }

        idle = setTimeout(() => closeBoth(4408, "입력이 없어 닫았어요"), idleMs);
    };

    const expiry = setTimeout(() => closeBoth(4401, "보기 키가 만료됐어요"), Math.max(0, expiresAt - now()));

    touch();

    upstream.on("open", () =>
    {
        for (const message of queued.splice(0))
        {
            upstream.send(message);
        }
    });
    upstream.on("message", (data) =>
    {
        if (client.readyState === WebSocket.OPEN)
        {
            client.send(text(data));
        }
    });
    upstream.on("close", () => closeBoth(1011, "브라우저의 스트림이 닫혔어요"));
    upstream.on("error", () => closeBoth(1011, "브라우저의 스트림에 닿지 못했어요"));

    client.on("message", (data) =>
    {
        const message = text(data);

        if (isInput(message))
        {
            touch();
        }

        if (upstream.readyState === WebSocket.OPEN)
        {
            upstream.send(message);
        }
        else if (upstream.readyState === WebSocket.CONNECTING)
        {
            queued.push(message);
        }
    });
    client.on("close", () => closeBoth(1000, ""));
    client.on("error", () => closeBoth(1011, ""));
};

/** 문지기 프로세스의 입구. `runner.mjs browser-gate` 로 띄운다(`main.ts`). 환경에서 포트와 목록의 경로를 읽는다 */
export const runGate = async (env: Readonly<Record<string, string | undefined>>): Promise<Gate> =>
    startGate({
        port: Number(env.OS_BROWSER_GATE_PORT ?? String(GATE_PORT)),
        upstream: `ws://127.0.0.1:${env.OS_BROWSER_STREAM_PORT ?? String(STREAM_PORT)}`,
        viewersFile: env.OS_BROWSER_VIEWERS ?? "/vercel/sandbox/.browser/viewers.json",
        vncPort: Number(env.OS_DESKTOP_VNC_PORT ?? String(VNC_PORT)),
        vncViewPort: Number(env.OS_DESKTOP_VNC_VIEW_PORT ?? String(VNC_VIEW_PORT)),
        idleMs: Number(env.OS_BROWSER_IDLE_MS ?? String(5 * 60 * 1000)),
    });
