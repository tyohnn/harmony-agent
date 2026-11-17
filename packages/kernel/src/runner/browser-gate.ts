import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { Option, Schema } from "effect";
import { WebSocket, WebSocketServer, type RawData } from "ws";

/**
 * 브라우저 스트림의 문지기(13b). 자리의 샌드박스에서 agent-browser 의 스트림(`127.0.0.1:9223`, localhost 출처만 받는다) 앞에 서서,
 * 바깥(셸)에서 들어온 WebSocket 의 첫 메시지에 담긴 보기 키를 확인한 뒤 스트림으로 잇는다. 샌드박스의 포트 하나(`9224`)가 이 문지기로 열린다
 * (`docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md`).
 *
 * ⚠ **판정하지 않는다.** 누가 이 자리의 브라우저를 볼 수 있는지는 서버가 정하고, 서버는 허락한 키의 **해시**와 만료만 보기 목록(`viewers.json`)에 적는다.
 *    문지기는 그 목록에 있는 열쇠인지만 본다. 샌드박스의 셸이 목록을 읽어도 키 원문은 나오지 않는다.
 * ⚠ 키는 첫 메시지(`{"type":"viewer","token":…}`)로만 받고 주소에 담지 않는다. 주소는 Vercel 의 라우트 로그에 남는다.
 * ⚠ 이어진 뒤에는 양쪽의 말을 바꾸지 않고 그대로 넘긴다. 사람이 보내는 입력(`input_*`)이 없는 채로 `idleMs` 가 지나면 끊고, 키가 만료되어도 끊는다.
 *    끊어야 샌드박스의 유휴 시간이 실행되어 멈춘다.
 * ⚠ 스트림에 이을 때 `Origin` 을 `http://127.0.0.1` 로 보낸다. agent-browser 의 스트림은 그 출처만 받는다.
 */
export const GATE_PORT = 9224;

export const STREAM_PORT = 9223;

/** 첫 메시지를 기다리는 시간 */
const HELLO_MS = 5000;

const Viewers = Schema.Struct({ viewers: Schema.Array(Schema.Struct({ hash: Schema.String, expiresAt: Schema.Number })) });

const Hello = Schema.Struct({ type: Schema.Literal("viewer"), token: Schema.String });

const decodeViewers = Schema.decodeUnknownOption(Schema.fromJsonString(Viewers));

const decodeHello = Schema.decodeUnknownOption(Schema.fromJsonString(Hello));

/** 보기 키의 해시. 서버가 목록에 적는 것과 문지기가 비교하는 것이 같다 */
export const viewerHash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** 보기 목록의 내용. 만료된 줄은 제거하고 새 줄을 더한다. 읽지 못하는 내용이면 새 줄만 둔다 */
export const viewersFileWith = (existing: string | undefined, viewer: { readonly hash: string; readonly expiresAt: number }, now: number): string =>
{
    const current = existing === undefined ? undefined : Option.getOrUndefined(decodeViewers(existing));
    const kept = current === undefined ? [] : current.viewers.filter((entry) => entry.expiresAt > now && entry.hash !== viewer.hash);

    return `${JSON.stringify({ viewers: [...kept, viewer] })}\n`;
};

/** 키가 목록에 있고 아직 살아 있으면 그 만료 시각, 아니면 `undefined` */
export const viewerExpiry = (file: string | undefined, token: string, now: number): number | undefined =>
{
    const parsed = file === undefined ? undefined : Option.getOrUndefined(decodeViewers(file));

    if (parsed === undefined)
    {
        return undefined;
    }

    const hash = viewerHash(token);
    const found = parsed.viewers.find((entry) => entry.hash === hash && entry.expiresAt > now);

    return found?.expiresAt;
};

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
    readonly now?: () => number;
}

export interface Gate
{
    readonly port: number;
    readonly close: () => Promise<void>;
}

/** 문지기를 실행한다. 돌려주는 포트는 `0` 을 주었을 때 OS 가 선택한 것이다(테스트) */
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
                const expiresAt = greeting === undefined ? undefined : viewerExpiry(readFile(options.viewersFile), greeting.token, now());

                if (expiresAt === undefined)
                {
                    client.close(4401, "보기 키가 맞지 않아요");

                    return;
                }

                bridge(client, options.upstream, expiresAt, options.idleMs, now);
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

/** 문지기 프로세스의 입구. `runner.mjs browser-gate` 로 실행한다(`main.ts`). 환경에서 포트와 목록의 경로를 읽는다 */
export const runGate = async (env: Readonly<Record<string, string | undefined>>): Promise<Gate> =>
    startGate({
        port: Number(env.OS_BROWSER_GATE_PORT ?? String(GATE_PORT)),
        upstream: `ws://127.0.0.1:${env.OS_BROWSER_STREAM_PORT ?? String(STREAM_PORT)}`,
        viewersFile: env.OS_BROWSER_VIEWERS ?? "/vercel/sandbox/.browser/viewers.json",
        idleMs: Number(env.OS_BROWSER_IDLE_MS ?? String(5 * 60 * 1000)),
    });
