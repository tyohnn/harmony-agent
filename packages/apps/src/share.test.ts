import { describe, expect, it } from "vitest";

import { SNAPSHOT_MAX, shareNeedsConfirm, sharedViewAllows, snapshotOf, type SharedWidget } from "./share";

const widget: SharedWidget = {
    appId: "sample-todo",
    toolUseId: "toolu_board",
    tool: "list_cards",
    resourceUri: "ui://sample-todo/board.html",
    flavor: "mcp-app",
    input: { filter: "all" },
    result: { structuredContent: { cards: [{ id: "milk", title: "우유 사기" }] } },
    toolMeta: { "openai/outputTemplate": "ui://sample-todo/board.html" },
};

const resource = { html: "<html><body>보드</body></html>", mimeType: "text/html;profile=mcp-app", meta: { ui: { domain: "https://sample-todo.example.com" } } };

describe("화면 공유의 복사본", () =>
{
    it("공유는 그때의 화면(도구 입력 · 결과 · 화면 상태 · 틀의 HTML)을 복사해 둔다 — 원래 세션이 바뀌거나 지워져도 공유한 모습 그대로다", () =>
    {
        const made = snapshotOf(widget, { selected: "milk" }, resource, "할 일 카드");

        expect(made).toEqual({
            ok: true,
            snapshot: {
                appId: "sample-todo",
                appName: "할 일 카드",
                tool: "list_cards",
                resourceUri: "ui://sample-todo/board.html",
                flavor: "mcp-app",
                input: { filter: "all" },
                result: widget.result,
                toolMeta: widget.toolMeta,
                state: { selected: "milk" },
                resource,
            },
        });
        expect(snapshotOf({ ...widget, toolMeta: undefined }, undefined, { html: "<p>보드</p>" }, "할 일 카드")).toEqual({
            ok: true,
            snapshot: { appId: "sample-todo", appName: "할 일 카드", tool: "list_cards", resourceUri: "ui://sample-todo/board.html", flavor: "mcp-app", input: { filter: "all" }, result: widget.result, resource: { html: "<p>보드</p>" } },
        });
    });

    it("복사본은 1MB 까지 받고 넘으면 공유하지 않는다 — 공유 표가 앱 결과의 창고가 되지 않게", () =>
    {
        // 「가」는 UTF-8 로 3바이트다
        const sized = (characters: number) => snapshotOf({ ...widget, result: "가".repeat(characters) }, undefined, { html: "" }, "할 일 카드");

        expect(SNAPSHOT_MAX).toBe(1_000_000);
        expect(sized(300_000)).toMatchObject({ ok: true });
        expect(sized(334_000)).toEqual({ ok: false, reason: "too-large" });
    });
});

describe("화면 공유의 판정", () =>
{
    it("세션의 청중이 조직보다 좁으면(DM · 비공개 채널) 조직 공유에 확인이 필요하다. 공개 채널과 배포의 조직 세션은 확인 없이 공유한다", () =>
    {
        expect(shareNeedsConfirm("person")).toBe(true);
        expect(shareNeedsConfirm("private-channel")).toBe(true);
        expect(shareNeedsConfirm("public-channel")).toBe(false);
        expect(shareNeedsConfirm("org")).toBe(false);
    });

    it("공유한 화면은 도구 부르기 · 상태 저장 · 말 보내기 · 파일 올리기 · 표시 방식 바꾸기를 거절하고, 바깥 링크 열기만 사람에게 묻는다 — 보기만 하는 화면이다", () =>
    {
        for (const kind of ["call-tool", "list-tools", "list-resources", "list-templates", "read-resource", "set-state", "send-message", "model-context", "upload-file", "file-url", "select-files", "request-modal", "display-mode", "open-in-app"] as const)
        {
            expect(sharedViewAllows(kind)).toBe("deny");
        }

        expect(sharedViewAllows("open-link")).toBe("ask");

        for (const kind of ["initialize", "initialized", "ping", "size", "log", "cancel", "navigation"] as const)
        {
            expect(sharedViewAllows(kind)).toBe("allow");
        }
    });
});
