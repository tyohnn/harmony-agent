import { COMMENT_SHIM } from "./commentShim";

/**
 * ChatGPT 화면이 기대하는 `window.openai` 를 흉내 내 화면의 문서에 심는다.
 *
 * ⚠ **흉내는 MCP Apps 다리 위에 선다.** `callTool` 은 `tools/call`, `sendFollowUpMessage` 는 `ui/message`, `requestDisplayMode` 는
 *    `ui/request-display-mode`, `openExternal` 은 `ui/open-link`, `notifyIntrinsicHeight` 는 `ui/notifications/size-changed` 로
 *    보낸다. 호스트는 다리 하나만 듣는다(`@os-playground/apps` 의 `readAction`). MCP Apps 에 없는 화면 상태 저장과 닫기만
 *    `openai/setWidgetState` · `openai/requestClose` 로 보낸다.
 * ⚠ **흉내의 몸은 문자열이다.** 문서에 `<script>` 로 넣으므로 번들러가 손대지 않게 함수가 아니라 문자열로 둔다. 테스트는 같은 문자열을
 *    `new Function` 으로 가짜 window 에서 실행한다.
 * ⚠ MCP Apps 화면에도 심는다. ChatGPT 도 MCP Apps 화면에 `window.openai` 를 확장으로 준다. 응답의 번호는 `openai:` 로 시작해
 *    화면 자신의 MCP 클라이언트가 보낸 요청과 섞이지 않는다.
 * ⚠ 값이 바뀌면 호스트가 `openai/set_globals` 알림을 보내고, 흉내는 값을 담고 `openai:set_globals` 이벤트(`detail.globals`)를 낸다.
 * ⚠ ChatGPT 의 파일과 모달(`uploadFile` · `selectFiles` · `getFileDownloadUrl` · `requestModal`)은 `openai/` 이름의 요청으로 보낸다(7b).
 *    `uploadFile` 은 파일을 base64 로 읽어 담는다. 다리의 메시지를 항상 JSON 으로 두려는 것이다. 결제(`requestCheckout`)는 두지 않는다.
 * ⚠ `openExternal({ href, redirectUrl })` 은 `ui/open-link` 의 `_meta["openai/redirectUrl"]` 로 되돌아올 곳을 붙일지 알린다. 어디를 바로 열지는
 *    호스트가 리소스의 `redirect_domains` 로 정한다. `setOpenInAppUrl` 은 `openai/setOpenInAppUrl` 알림이다.
 * ⚠ **화면 안의 주소 이동은 흉내가 기록을 들고, 셸이 그 기록을 제 기록에 비춘다.** 프록시가 `document.write` 로 넣은 문서는 브라우저의 기록을
 *    거슬러 돌아오면 같은 문서 안의 이동이 아니라 빈 문서(`about:blank`)나 프록시를 다시 연다(`docs/findings.md`). 그래서 `pushState` 는 진짜
 *    `replaceState` 로 주소만 바꾸고 기록은 흉내의 목록에 둔다. `back` · `forward` · `go` 도 그 목록 안에서 옮기고 `popstate` 를 낸다. 깊이가
 *    바뀌면 `openai/navigation` 을 보내고, 셸은 앞으로 간 만큼 제 기록에 항목을 더해 브라우저의 뒤로 · 앞으로가 화면을 옮기게 한다. 셸이 보내는
 *    `openai/navigate` 는 옮길 깊이(절대값)이고, 그 이동은 다시 알리지 않는다.
 * ⚠ `callTool` 의 답 모양은 문서에 없다. CallToolResult 에 텍스트를 모은 `result` 를 더해 돌려준다(`docs/findings.md`).
 */
export const OPENAI_SHIM = String.raw`
"use strict";
var host = window.parent;
var pending = {};
var seq = 0;
var openai = {};

function post(message) { host.postMessage(message, "*"); }

function request(method, params)
{
    seq += 1;
    var id = "openai:" + seq;

    return new Promise(function (resolve, reject)
    {
        pending[id] = { resolve: resolve, reject: reject };
        post({ jsonrpc: "2.0", id: id, method: method, params: params });
    });
}

function notify(method, params) { post({ jsonrpc: "2.0", method: method, params: params }); }

function announce(globals) { window.dispatchEvent(new window.CustomEvent("openai:set_globals", { detail: { globals: globals } })); }

function textOf(result)
{
    var content = result && Array.isArray(result.content) ? result.content : [];

    return content.filter(function (block) { return block && block.type === "text"; }).map(function (block) { return block.text; }).join("\n");
}

Object.keys(initial).forEach(function (key) { openai[key] = initial[key]; });

openai.callTool = function (name, args)
{
    return request("tools/call", { name: name, arguments: args || {} }).then(function (result) { return Object.assign({}, result, { result: textOf(result) }); });
};

openai.sendFollowUpMessage = function (options)
{
    var prompt = typeof options === "string" ? options : options && options.prompt;

    return request("ui/message", { role: "user", content: [{ type: "text", text: String(prompt || "") }] }).then(function () { return undefined; });
};

openai.setWidgetState = function (state)
{
    openai.widgetState = state;
    notify("openai/setWidgetState", { state: state });
    announce({ widgetState: state });

    return Promise.resolve();
};

openai.requestDisplayMode = function (options) { return request("ui/request-display-mode", { mode: options && options.mode }); };

openai.openExternal = function (options)
{
    var href = typeof options === "string" ? options : options && options.href;
    var redirect = !(options && typeof options === "object" && options.redirectUrl === false);

    request("ui/open-link", { url: String(href || ""), _meta: { "openai/redirectUrl": redirect } }).catch(function () { return undefined; });
};

openai.notifyIntrinsicHeight = function (height) { notify("ui/notifications/size-changed", { height: Number(height) }); };

openai.requestClose = function () { return request("openai/requestClose", {}).then(function () { return undefined; }); };

openai.setOpenInAppUrl = function (options)
{
    var href = typeof options === "string" ? options : options && options.href;

    notify("openai/setOpenInAppUrl", { href: typeof href === "string" ? href : "" });
};

if (window.history && typeof window.history.replaceState === "function")
{
    var history = window.history;
    var replace = history.replaceState.bind(history);
    var stack = [{ state: history.state, url: window.location.href }];
    var at = 0;

    var moveTo = function (target, quiet)
    {
        if (target < 0 || target >= stack.length || target === at) { return; }

        at = target;
        replace(stack[at].state, "", stack[at].url);
        window.dispatchEvent(new window.PopStateEvent("popstate", { state: stack[at].state }));

        if (!quiet) { notify("openai/navigation", { depth: at }); }
    };

    history.pushState = function (state, title, url)
    {
        replace(state, title, url);
        stack = stack.slice(0, at + 1).concat([{ state: history.state, url: window.location.href }]);
        at += 1;
        notify("openai/navigation", { depth: at });
    };

    history.replaceState = function (state, title, url)
    {
        replace(state, title, url);
        stack[at] = { state: history.state, url: window.location.href };
    };

    history.back = function () { moveTo(at - 1, false); };
    history.forward = function () { moveTo(at + 1, false); };
    history.go = function (delta) { if (Number(delta)) { moveTo(at + Number(delta), false); } };

    openai.navigateTo = function (depth) { moveTo(depth, true); };
}

function readBase64(file)
{
    return new Promise(function (resolve, reject)
    {
        var reader = new window.FileReader();

        reader.onload = function () { var text = String(reader.result || ""); resolve(text.slice(text.indexOf(",") + 1)); };
        reader.onerror = function () { reject(new Error("File read failed")); };
        reader.readAsDataURL(file);
    });
}

openai.uploadFile = function (file)
{
    if (!file || typeof file.name !== "string")
    {
        return Promise.reject(new Error("Invalid file"));
    }

    return readBase64(file).then(function (data)
    {
        return request("openai/uploadFile", { name: file.name, mimeType: file.type || "application/octet-stream", data: data });
    }).then(function (result) { return { fileId: result && result.fileId }; });
};

openai.selectFiles = function () { return request("openai/selectFiles", {}); };

openai.getFileDownloadUrl = function (options)
{
    return request("openai/getFileDownloadUrl", { fileId: String((options && options.fileId) || "") }).then(function (result) { return { downloadUrl: result && result.downloadUrl }; });
};

openai.requestModal = function (options)
{
    var given = options || {};

    return request("openai/requestModal", Object.assign({}, given.template === undefined ? {} : { template: given.template }, given.params === undefined ? {} : { params: given.params })).then(function () { return undefined; });
};

window.openai = openai;

window.addEventListener("message", function (event)
{
    var message = event.data;

    if (event.source !== host || !message || message.jsonrpc !== "2.0")
    {
        return;
    }

    if (message.method === "openai/navigate")
    {
        var depth = message.params && Number(message.params.depth);

        if (typeof openai.navigateTo === "function" && depth >= 0) { openai.navigateTo(depth); }

        return;
    }

    if (message.method === "openai/set_globals")
    {
        var globals = (message.params && message.params.globals) || {};

        Object.keys(globals).forEach(function (key) { openai[key] = globals[key]; });
        announce(globals);

        return;
    }

    if (typeof message.id === "string" && pending[message.id] && message.method === undefined)
    {
        var waiter = pending[message.id];

        delete pending[message.id];

        if (message.error) { waiter.reject(new Error(message.error.message)); } else { waiter.resolve(message.result); }
    }
});

if (typeof window.ResizeObserver === "function")
{
    var last = 0;
    var observer = new window.ResizeObserver(function ()
    {
        var height = Math.ceil(window.document.documentElement.getBoundingClientRect().height);

        if (height !== last)
        {
            last = height;
            notify("ui/notifications/size-changed", { height: height });
        }
    });

    observer.observe(window.document.documentElement);
}
`;

/** `<script>` 안에 넣을 JSON. 텍스트 안의 `</script>` 와 줄 구분 문자가 문서를 깨지 않게 한다 */
const scriptJson = (value: unknown): string =>
    JSON.stringify(value).replace(/</g, "\\u003c").split(String.fromCharCode(0x2028)).join("\\u2028").split(String.fromCharCode(0x2029)).join("\\u2029");

const attribute = (value: string): string => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/**
 * 화면의 HTML 에 CSP 와 `window.openai` 흉내를 심는다. 문서의 `<head>` 맨 앞에 넣어 화면의 스크립트보다 먼저 실행된다.
 */
export const widgetDocument = (html: string, csp: string, globals: Readonly<Record<string, unknown>>): string =>
{
    // ⚠ 화면 댓글의 스크립트(`COMMENT_SHIM`)는 흉내와 같은 함수 안에서 실행되어 흉내의 `host` · `notify` 를 함께 쓴다
    const head = `<meta http-equiv="Content-Security-Policy" content="${attribute(csp)}"><script>(function (window, initial) {${OPENAI_SHIM}${COMMENT_SHIM}})(window, ${scriptJson(globals)});</script>`;
    const opening = /<head(\s[^>]*)?>/i.exec(html) ?? /<html(\s[^>]*)?>/i.exec(html);

    if (opening === null)
    {
        return `${head}${html}`;
    }

    const at = opening.index + opening[0].length;

    return `${html.slice(0, at)}${head}${html.slice(at)}`;
};
