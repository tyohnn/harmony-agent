import { describe, expect, it } from "vitest";

import { acceptedModes, DISPLAY_MODES, initializeResult, navigate, nextMode, progress, readAction, switchModes, teardown, toolCancelled, toolInput, toolInputPartial, toolResult } from "./bridge";

const request = (id: number | string, method: string, params?: unknown) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });

const notification = (method: string, params?: unknown) => ({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });

describe("호스트 다리", () =>
{
    it("ui/initialize 는 화면이 받는 표시 방식과 함께 초기화가 된다", () =>
    {
        expect(readAction(request(1, "ui/initialize", { appInfo: { name: "todo", version: "1" }, appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] }, protocolVersion: "2026-01-26" })))
            .toEqual({ kind: "initialize", id: 1, displayModes: ["inline", "fullscreen"] });
        expect(readAction(notification("ui/notifications/initialized"))).toEqual({ kind: "initialized" });
    });

    it("tools/call 은 도구 부르기가 된다. MCP Apps 화면과 window.openai.callTool 이 같은 요청을 보낸다", () =>
    {
        expect(readAction(request("openai:1", "tools/call", { name: "complete_card", arguments: { id: "c1" } }))).toEqual({ kind: "call-tool", id: "openai:1", name: "complete_card", arguments: { id: "c1" } });
        expect(readAction(request(2, "tools/call", { name: "list_cards" }))).toEqual({ kind: "call-tool", id: 2, name: "list_cards", arguments: {} });
    });

    it("ui/message 의 글 블록은 사람 대신 보내는 말이 된다. 블록이 배열이든 하나든 읽는다", () =>
    {
        expect(readAction(request(3, "ui/message", { role: "user", content: [{ type: "text", text: "남은 할 일을" }, { type: "text", text: "정리해 줘" }] }))).toEqual({ kind: "send-message", id: 3, text: "남은 할 일을\n정리해 줘" });
        expect(readAction(request(4, "ui/message", { role: "user", content: { type: "text", text: "정리해 줘" } }))).toEqual({ kind: "send-message", id: 4, text: "정리해 줘" });
    });

    it("글이 없는 말은 보내지 않고 잘못된 요청으로 답한다", () =>
    {
        expect(readAction(request(5, "ui/message", { role: "user", content: [{ type: "image", data: "…" }] }))).toEqual({ kind: "invalid", id: 5, message: "Invalid message format" });
    });

    it("ui/update-model-context 는 글 블록과 structuredContent 를 다음 차례의 문맥 글로 옮긴다", () =>
    {
        expect(readAction(request(6, "ui/update-model-context", { content: [{ type: "text", text: "고른 카드: 우유 사기" }], structuredContent: { selected: "c1" } })))
            .toEqual({ kind: "model-context", id: 6, text: "고른 카드: 우유 사기\n{\"selected\":\"c1\"}" });
        expect(readAction(request(7, "ui/update-model-context", {}))).toEqual({ kind: "model-context", id: 7, text: "" });
    });

    it("표시 방식과 링크 열기를 읽고, http 가 아닌 링크는 잘못된 요청이다", () =>
    {
        expect(readAction(request(8, "ui/request-display-mode", { mode: "fullscreen" }))).toEqual({ kind: "display-mode", id: 8, mode: "fullscreen" });
        expect(readAction(request(9, "ui/request-display-mode", { mode: "theater" }))).toEqual({ kind: "invalid", id: 9, message: "Invalid display mode" });
        expect(readAction(request(10, "ui/open-link", { url: "https://example.com" }))).toEqual({ kind: "open-link", id: 10, url: "https://example.com" });
        expect(readAction(request(11, "ui/open-link", { url: "javascript:alert(1)" }))).toEqual({ kind: "invalid", id: 11, message: "Invalid URL" });
    });

    it("window.openai 만의 것(화면 상태 저장 · 닫기)은 openai/ 이름으로 오고 같은 다리를 지난다", () =>
    {
        expect(readAction(notification("openai/setWidgetState", { state: { selected: "c1" } }))).toEqual({ kind: "set-state", state: { selected: "c1" } });
        expect(readAction(request(12, "openai/requestClose", {}))).toEqual({ kind: "close", id: 12 });
    });

    it("크기 알림은 높이를 읽고, 모르는 요청은 모르는 것으로 답하며, 응답과 다른 메시지는 동작이 아니다", () =>
    {
        expect(readAction(notification("ui/notifications/size-changed", { width: 320, height: 240 }))).toEqual({ kind: "size", height: 240 });
        expect(readAction(request(13, "sampling/createMessage", {}))).toEqual({ kind: "unknown", id: 13, method: "sampling/createMessage" });
        expect(readAction({ jsonrpc: "2.0", id: 14, result: {} })).toBeUndefined();
        expect(readAction("hello")).toBeUndefined();
    });

    it("화면이 받지 않는다고 한 표시 방식으로는 바꾸지 않고 지금 방식을 돌려준다", () =>
    {
        expect(nextMode("fullscreen", ["inline", "fullscreen"], "inline")).toBe("fullscreen");
        expect(nextMode("pip", ["inline", "fullscreen"], "inline")).toBe("inline");
        expect(nextMode("pip", [], "inline")).toBe("pip");
    });

    it("화면이 받는 표시 방식은 ui/initialize 에서 적은 것을 먼저 보고, 없으면 리소스의 openai/ui.availableDisplayModes 를 본다", () =>
    {
        const meta = { "openai/ui": { availableDisplayModes: ["inline", "pip", "theater"] } };

        expect(acceptedModes(["inline", "fullscreen"], meta)).toEqual(["inline", "fullscreen"]);
        expect(acceptedModes(undefined, meta)).toEqual(["inline", "pip"]);
        expect(acceptedModes([], meta)).toEqual(["inline", "pip"]);
        expect(acceptedModes(undefined, undefined)).toEqual([]);
    });

    it("사람이 누르는 표시 방식 단추는 화면이 받는다고 적은 방식만 세운다. 적지 않았으면 대화로 돌리기만 남는다", () =>
    {
        expect(switchModes(["inline", "fullscreen", "pip"], "fullscreen")).toEqual(["pip"]);
        expect(switchModes(["inline", "fullscreen"], "fullscreen")).toEqual([]);
        expect(switchModes(["inline", "pip"], "inline")).toEqual(["pip"]);
        expect(switchModes([], "pip")).toEqual([]);
    });

    it("초기화의 답에 호스트가 하는 일과 도구 호출의 맥락과 표시 방식 셋을 싣는다", () =>
    {
        const result = initializeResult({ toolUseId: "t1", tool: { name: "add_card" }, theme: "dark", displayMode: "inline", maxHeight: 560, locale: "ko-KR" });

        expect(result.protocolVersion).toBe("2026-01-26");
        expect(result.hostCapabilities).toMatchObject({ openLinks: {}, serverTools: {}, serverResources: {} });
        expect(result.hostContext).toMatchObject({ toolInfo: { id: "t1", tool: { name: "add_card" } }, displayMode: "inline", availableDisplayModes: DISPLAY_MODES, containerDimensions: { maxHeight: 560 } });
        expect(initializeResult({ toolUseId: "t1", tool: { name: "add_card" }, theme: "dark", displayMode: "fullscreen", maxHeight: 700, width: 520, locale: "ko-KR" }).hostContext).toMatchObject({ displayMode: "fullscreen", containerDimensions: { width: 520, height: 700 } });
    });

    it("화면을 내리기 전에 ui/resource-teardown 요청을 보내고, 화면의 답은 동작이 아니다", () =>
    {
        expect(teardown("teardown:t1")).toEqual({ jsonrpc: "2.0", id: "teardown:t1", method: "ui/resource-teardown", params: {} });
        expect(readAction({ jsonrpc: "2.0", id: "teardown:t1", result: {} })).toBeUndefined();
    });

    it("도구의 넣은 값과 답은 MCP Apps 의 알림 모양으로 보낸다", () =>
    {
        expect(toolInput({ title: "우유 사기" })).toEqual({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { title: "우유 사기" } } });
        expect(toolResult({ content: [] })).toEqual({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: [] } });
    });

    it("쓰는 중인 넣은 값 · 취소 · 진행은 MCP Apps 와 MCP 의 알림 모양으로 보낸다", () =>
    {
        expect(toolInputPartial({ title: "우유" })).toEqual({ jsonrpc: "2.0", method: "ui/notifications/tool-input-partial", params: { arguments: { title: "우유" } } });
        expect(toolCancelled("turn interrupted")).toEqual({ jsonrpc: "2.0", method: "ui/notifications/tool-cancelled", params: { reason: "turn interrupted" } });
        expect(progress("p1", 2, 5, "카드 읽는 중")).toEqual({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: "p1", progress: 2, total: 5, message: "카드 읽는 중" } });
        expect(progress(7, 1)).toEqual({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: 7, progress: 1 } });
    });

    it("화면의 tools/call 은 _meta.progressToken 을 함께 읽고, notifications/cancelled 는 그 요청을 멈추는 일이 된다", () =>
    {
        expect(readAction(request(5, "tools/call", { name: "slow", arguments: {}, _meta: { progressToken: 5 } }))).toEqual({ kind: "call-tool", id: 5, name: "slow", arguments: {}, progressToken: 5 });
        expect(readAction(notification("notifications/cancelled", { requestId: 5, reason: "그만" }))).toEqual({ kind: "cancel", requestId: 5 });
    });

    it("화면이 묻는 목록(tools/list · resources/list · resources/templates/list)은 그 앱 서버의 목록을 읽는 일이 된다", () =>
    {
        expect(readAction(request(6, "tools/list", {}))).toEqual({ kind: "list-tools", id: 6 });
        expect(readAction(request(7, "resources/list"))).toEqual({ kind: "list-resources", id: 7 });
        expect(readAction(request(8, "resources/templates/list"))).toEqual({ kind: "list-templates", id: 8 });
    });

    it("window.openai 의 파일과 모달은 openai/ 이름의 요청으로 오고, 모양이 틀리면 잘못된 요청이다", () =>
    {
        expect(readAction(request("openai:2", "openai/uploadFile", { name: "memo.txt", mimeType: "text/plain", data: "aGk=" }))).toEqual({ kind: "upload-file", id: "openai:2", name: "memo.txt", mimeType: "text/plain", data: "aGk=" });
        expect(readAction(request("openai:3", "openai/uploadFile", { name: "memo.txt" }))).toEqual({ kind: "invalid", id: "openai:3", message: "Invalid file" });
        expect(readAction(request("openai:4", "openai/getFileDownloadUrl", { fileId: "file_1" }))).toEqual({ kind: "file-url", id: "openai:4", fileId: "file_1" });
        expect(readAction(request("openai:5", "openai/selectFiles", {}))).toEqual({ kind: "select-files", id: "openai:5" });
        expect(readAction(request("openai:6", "openai/requestModal", { template: "ui://todo/detail.html", params: { id: "c1" } }))).toEqual({ kind: "request-modal", id: "openai:6", template: "ui://todo/detail.html", params: { id: "c1" } });
        expect(readAction(request("openai:7", "openai/requestModal", { template: "https://evil.example" }))).toEqual({ kind: "invalid", id: "openai:7", message: "Invalid template" });
    });

    it("화면이 내려 달라는 알림(ui/notifications/request-teardown)은 닫기가 된다", () =>
    {
        expect(readAction(notification("ui/notifications/request-teardown", {}))).toEqual({ kind: "close" });
    });

    it("초기화의 답은 문맥 붙이기 · 말 보내기가 받는 글의 종류와, 준 권한을 함께 적는다", () =>
    {
        const result = initializeResult({ toolUseId: "t1", tool: { name: "add_card" }, theme: "dark", displayMode: "inline", maxHeight: 560, locale: "ko-KR", permissions: { camera: {} } });

        expect(result.hostCapabilities).toMatchObject({ updateModelContext: { text: {}, structuredContent: {} }, message: { text: {} }, sandbox: { permissions: { camera: {} } } });
    });

    it("window.openai.openExternal 의 링크는 ui/open-link 로 오고, _meta 의 openai/redirectUrl 이 true 일 때만 되돌아올 곳을 붙이라는 표시가 선다", () =>
    {
        expect(readAction(request(1, "ui/open-link", { url: "https://example.com", _meta: { "openai/redirectUrl": true } }))).toEqual({ kind: "open-link", id: 1, url: "https://example.com", redirect: true });
        expect(readAction(request(2, "ui/open-link", { url: "https://example.com", _meta: { "openai/redirectUrl": false } }))).toEqual({ kind: "open-link", id: 2, url: "https://example.com" });
    });

    it("setOpenInAppUrl 은 http(s) 주소일 때만 앱에서 열기의 주소가 되고, 빈 값은 지운다", () =>
    {
        expect(readAction(notification("openai/setOpenInAppUrl", { href: "https://todo.example/board" }))).toEqual({ kind: "open-in-app", href: "https://todo.example/board" });
        expect(readAction(notification("openai/setOpenInAppUrl", { href: "javascript:alert(1)" }))).toEqual({ kind: "open-in-app" });
        expect(readAction(notification("openai/setOpenInAppUrl", {}))).toEqual({ kind: "open-in-app" });
    });

    it("화면 안의 주소 이동은 openai/navigation 으로 오고 깊이(0 이상의 정수)를 읽으며, 호스트는 openai/navigate 로 화면을 그 깊이로 옮긴다", () =>
    {
        expect(readAction(notification("openai/navigation", { depth: 2 }))).toEqual({ kind: "navigation", depth: 2 });
        expect(readAction(notification("openai/navigation", { depth: -1 }))).toEqual({ kind: "unknown", method: "openai/navigation" });
        expect(navigate(0)).toEqual({ jsonrpc: "2.0", method: "openai/navigate", params: { depth: 0 } });
    });
});
