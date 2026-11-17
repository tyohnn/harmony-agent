import { SANDBOX_PROXY_READY, SANDBOX_RESOURCE_READY, VIEW_SANDBOX } from "@os-playground/apps";

/**
 * 화면의 샌드박스 프록시 문서. 화면의 출처에서 서버가 CSP 헤더와 함께 내고(`app/sandbox/route.ts`), 셸이 그 문서를 iframe 으로 연다.
 *
 * ⚠ **프록시는 안쪽 iframe 하나를 만들어 셸이 보낸 HTML 을 `document.write` 로 넣는다.** 안쪽 문서는 프록시의 출처와 CSP 를 물려받아
 *    `allow-same-origin` 으로 제 출처의 저장소를 쓴다(MCP Apps 명세의 이중 iframe, 참조 구현 `ext-apps/examples/basic-host`).
 * ⚠ **HTML 은 처음 한 번만 받는다.** 화면이 제 프록시를 다시 열거나 같은 알림을 다시 보내도 문서를 바꿔 넣지 않는다.
 * ⚠ 셸에서 온 메시지는 부모의 출처일 때만 받고, 안쪽에서 온 메시지는 이 출처일 때만 부모에게 그 출처로 건넨다. `sandbox-` 로 시작하는
 *    알림은 건네지 않는다(명세가 프록시 몫으로 잡아 둔 이름이다).
 * ⚠ 몸은 문자열이다. 서버가 응답에 넣으므로 번들러가 손대지 않게 함수가 아니라 문자열로 둔다.
 */
export const SANDBOX_PROXY = String.raw`
"use strict";
var inner = document.createElement("iframe");
var loaded = false;
var own = window.location.origin;

inner.setAttribute("sandbox", ${JSON.stringify(VIEW_SANDBOX)});
inner.setAttribute("title", "app");

if (allow !== "")
{
    inner.setAttribute("allow", allow);
}

document.body.appendChild(inner);

window.addEventListener("message", function (event)
{
    var data = event.data;

    if (event.source === window.parent)
    {
        if (event.origin !== parent)
        {
            return;
        }

        if (data && data.method === ${JSON.stringify(SANDBOX_RESOURCE_READY)})
        {
            if (loaded)
            {
                return;
            }

            loaded = true;

            var doc = inner.contentDocument;

            doc.open();
            doc.write(String((data.params && data.params.html) || ""));
            doc.close();

            return;
        }

        if (inner.contentWindow)
        {
            inner.contentWindow.postMessage(data, own);
        }

        return;
    }

    if (event.source === inner.contentWindow && event.origin === own)
    {
        if (data && typeof data.method === "string" && data.method.indexOf("ui/notifications/sandbox-") === 0)
        {
            return;
        }

        window.parent.postMessage(data, parent);
    }
});

window.parent.postMessage({ jsonrpc: "2.0", method: ${JSON.stringify(SANDBOX_PROXY_READY)}, params: {} }, parent);
`;

/** `<script>` 안에 넣을 JSON. `</script>` 가 문서를 깨지 않게 한다 */
const scriptJson = (value: string): string => JSON.stringify(value).replace(/</g, "\\u003c");

/** 프록시 문서. `parent` 는 셸의 출처, `allow` 는 안쪽 iframe 에 줄 권한이다 */
export const sandboxDocument = (parent: string, allow: string): string => [
    "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"color-scheme\" content=\"light dark\"><title>app</title>",
    "<style>html,body{margin:0;height:100%;background:transparent}body{display:flex}iframe{flex:1;width:100%;height:100%;border:0;background:transparent;color-scheme:inherit}</style>",
    `</head><body><script>(function (parent, allow) {${SANDBOX_PROXY}})(${scriptJson(parent)}, ${scriptJson(allow)});</script></body></html>`,
].join("");
