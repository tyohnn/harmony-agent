#!/usr/bin/env node
// e2e 의 가짜 브라우저 스트림(13b). 프레임은 실물 샌드박스의 agent-browser 가 낸 example.com 한 장이다(2026-11-08).
// 자리의 샌드박스에 선 문지기 + agent-browser 스트림 위치에 서서, 셸의 「브라우저」 사이드 패널이 그리고 보내는 것을 확인한다.
//
//   node e2e/browser-stream.mjs          # E2E_BROWSER_STREAM_PORT(기본 3824)에서 실행된다
//
// | 경로 | 무엇 |
// |---|---|
// | WebSocket `/` | 첫 메시지가 `{"type":"viewer"}` 이면 상태 · 탭 · 프레임 하나를 낸다. 아니면 문지기처럼 4401 로 닫는다 |
// | `GET /received` | 지금까지 받은 말(JSON 배열). e2e 가 클릭이 `input_mouse` 로 왔는지 여기서 확인한다 |
// | `GET /health` | 떠 있는지 |
//
// ⚠ 키는 확인하지 않는다. 키의 검증은 커널의 `browser-gate.test.ts` 가 맡는다. 여기서는 셸이 첫 메시지로 키를 보내는지만 본다.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

import { WebSocketServer } from "ws";

const port = Number(process.env.E2E_BROWSER_STREAM_PORT ?? String(Number(process.env.E2E_PORT ?? "3801") + 23));
const frame = readFileSync(new URL("./fixtures/browser-frame.jpg", import.meta.url)).toString("base64");
const received = [];

const server = createServer((request, response) =>
{
    if (request.url === "/received")
    {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(received));

        return;
    }

    response.writeHead(request.url === "/health" ? 200 : 404);
    response.end();
});
const sockets = new WebSocketServer({ server });

sockets.on("connection", (socket) =>
{
    let seq = 0;

    socket.once("message", (data) =>
    {
        const hello = String(data);

        received.push(hello);

        if (!hello.includes("\"type\":\"viewer\""))
        {
            socket.close(4401, "no viewer");

            return;
        }

        socket.send(JSON.stringify({ type: "status", connected: true, screencasting: true, viewportWidth: 1280, viewportHeight: 720 }));
        // ⚠ 실물은 연결하자마자 `url` 이 아니라 `tabs` 를 낸다(2026-11-08)
        socket.send(JSON.stringify({ type: "tabs", tabs: [{ active: true, label: null, tabId: "t1", title: "시작", type: "page", url: "https://docs.example.com/start" }], timestamp: Date.now() }));
        seq += 1;
        // 콘솔은 agent-browser 의 꼴(`level` 은 CDP 의 것, `args` 는 날 CDP 값)이다
        socket.send(JSON.stringify({ type: "console", level: "warning", text: "느린 요청이 있어요", timestamp: Date.now(), args: [{ type: "string", value: "느린 요청이 있어요" }] }));
        socket.send(JSON.stringify({ type: "frame", seq, data: frame, metadata: { deviceWidth: 1280, deviceHeight: 720, pageScaleFactor: 1, offsetTop: 0, scrollOffsetX: 0, scrollOffsetY: 0, timestamp: Date.now() } }));
        socket.on("message", (next) => received.push(String(next)));
    });
});

server.listen(port, "127.0.0.1", () => console.log(`가짜 브라우저 스트림 ws://127.0.0.1:${port}`));
