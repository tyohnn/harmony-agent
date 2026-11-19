import { describe, expect, it } from "vitest";

import { allowOf, VIEW_SANDBOX } from "./sandbox";
import { canManageShare, canSetSharePolicy, publishVerdict, publicShareView, readSnapshot, SHARED_VIEW_SANDBOX, SNAPSHOT_MAX, shareNeedsConfirm, sharedViewAllows, snapshotOf, type SharedWidget } from "./share";
import { cspOf } from "./widget";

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
    it("공유는 그때의 화면(도구 입력 · 결과 · 화면 상태 · 프레임의 HTML)을 복사해 둔다 — 원래 세션이 바뀌거나 삭제돼도 공유한 모습 그대로다", () =>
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

    it("공유한 화면은 바깥과 주고받지 못한다 — 복사본의 프레임은 연결 · 프레임 도메인과 권한(카메라 등)을 걷어 fetch · iframe 을 막는다. 화면이 그려지도록 자산 도메인(스크립트 · 이미지)은 남긴다", () =>
    {
        const meta = {
            ui: { domain: "https://sample-todo.example.com", csp: { connectDomains: ["https://api.example.com"], resourceDomains: ["https://cdn.example.com"], frameDomains: ["https://embed.example.com"] }, permissions: { camera: {} } },
            "openai/widgetCSP": { connect_domains: ["https://legacy.example.com"], resource_domains: ["https://legacy-cdn.example.com"], redirect_domains: ["https://back.example.com"] },
        };
        const made = snapshotOf(widget, undefined, { html: "<p>보드</p>", meta }, "할 일 카드");
        const shared = made.ok ? made.snapshot.resource.meta : undefined;

        expect(cspOf(shared)).toContain("connect-src 'none'");
        expect(cspOf(shared)).toContain("frame-src 'none'");
        expect(cspOf(shared)).toContain("https://cdn.example.com");
        expect(cspOf(shared)).toContain("https://legacy-cdn.example.com");
        expect(allowOf(shared)).toBe("");
        expect(shared).toMatchObject({ ui: { domain: "https://sample-todo.example.com" } });
    });

    it("공유한 화면은 양식을 보내지 못한다 — sandbox 에서 폼 제출만 빼고 대화 안의 화면과 같게 둔다", () =>
    {
        expect(SHARED_VIEW_SANDBOX.split(" ")).not.toContain("allow-forms");
        expect(VIEW_SANDBOX.split(" ").filter((flag) => flag !== "allow-forms")).toEqual(SHARED_VIEW_SANDBOX.split(" "));
    });

    it("DB 에서 읽은 복사본은 Effect Schema 로 다시 읽고, 모양이 틀리면 없는 것으로 본다", () =>
    {
        const made = snapshotOf(widget, { selected: "milk" }, resource, "할 일 카드");
        const snapshot = made.ok ? made.snapshot : undefined;

        expect(readSnapshot(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
        expect(readSnapshot({ ...snapshot, flavor: "chatgpt" })).toBeUndefined();
        expect(readSnapshot({ ...snapshot, resource: {} })).toBeUndefined();
        expect(readSnapshot("보드")).toBeUndefined();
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
    it("세션의 청중이 조직보다 좁으면(DM · 비공개 채널) 조직 공유에 확인이 필요하다. 공개 채널과 고용한 에이전트의 조직 세션은 확인 없이 공유한다", () =>
    {
        expect(shareNeedsConfirm("person")).toBe(true);
        expect(shareNeedsConfirm("private-channel")).toBe(true);
        expect(shareNeedsConfirm("public-channel")).toBe(false);
        expect(shareNeedsConfirm("org")).toBe(false);
    });

    it("공유를 끝내고 공개 링크를 켜고 끌 수 있는 사람은 만든 사람과 조직 소유자다. 다른 구성원은 하지 못한다", () =>
    {
        expect(canManageShare({ createdBy: "u1" }, { userId: "u1", owner: false })).toBe(true);
        expect(canManageShare({ createdBy: "u1" }, { userId: "u2", owner: true })).toBe(true);
        expect(canManageShare({ createdBy: "u1" }, { userId: "u2", owner: false })).toBe(false);
    });

    it("공개 링크로 보는 화면에는 앱 이름 · 공유한 때 · 복사본만 실리고 공유 번호 · 만든 사람 · 세션 · 화면 번호는 실리지 않는다 — 조직 밖 사람에게 조직 안의 식별자를 흘리지 않는다", () =>
    {
        const made = snapshotOf(widget, { done: [] }, resource, "할 일 카드");

        if (!made.ok)
        {
            throw new Error("복사본을 짓지 못했다");
        }

        const share = { id: "share-1", sessionId: "session-1", toolUseId: "toolu_board", createdBy: "u1", createdAt: "2026-11-09T00:00:00.000Z", updatedAt: "2026-11-10T00:00:00.000Z", snapshot: made.snapshot };
        const shown = publicShareView(share);

        expect(shown).toEqual({ appName: "할 일 카드", sharedAt: "2026-11-10T00:00:00.000Z", snapshot: made.snapshot });
        expect(JSON.stringify(shown)).not.toMatch(/share-1|session-1|u1"/);
    });

    it("공유한 화면은 도구 호출 · 상태 저장 · 말 보내기 · 파일 업로드 · 표시 방식 바꾸기를 거절하고, 바깥 링크 열기만 사람에게 묻는다 — 보기만 하는 화면이다", () =>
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

describe("공개 링크의 조직 설정", () =>
{
    it("조직이 공개 링크를 막았으면 만든 사람 · 조직 소유자도 공개 링크를 켜지 못한다 — 조직 설정이 사람의 권한보다 먼저다", () =>
    {
        const share = { createdBy: "u1" };

        expect(publishVerdict(share, { userId: "u1", owner: false }, { publicLinks: true })).toBe("ok");
        expect(publishVerdict(share, { userId: "u2", owner: true }, { publicLinks: false })).toBe("public-links-off");
        expect(publishVerdict(share, { userId: "u1", owner: false }, { publicLinks: false })).toBe("public-links-off");
        expect(publishVerdict(share, { userId: "u2", owner: false }, { publicLinks: true })).toBe("forbidden");
    });

    it("조직 설정을 바꿀 수 있는 사람은 조직 소유자뿐이다", () =>
    {
        expect(canSetSharePolicy({ owner: true })).toBe(true);
        expect(canSetSharePolicy({ owner: false })).toBe(false);
    });
});

