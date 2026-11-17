import { describe, expect, it } from "vitest";

import { decodeManifest, hasPermission, validAppId, type AppManifest } from "./manifest";

const sample = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: "http://127.0.0.1:3820/mcp" },
    webhook: { url: "http://127.0.0.1:3820/webhooks", events: ["session.turn_finished", "app.tool_called"] },
    permissions: ["conversation.read", "memory.read"],
};

describe("앱 매니페스트", () =>
{
    it("MCP 서버 주소와 웹훅 구독과 권한을 갖춘 매니페스트를 읽는다", () =>
    {
        const result = decodeManifest(sample);

        expect(result.ok).toBe(true);
        expect(result.ok ? result.manifest.webhook?.events : []).toEqual(["session.turn_finished", "app.tool_called"]);
    });

    it("OAuth 로 지켜지는 서버는 인가 서버에 미리 등록한 클라이언트 번호를 적을 수 있다", () =>
    {
        const result = decodeManifest({ ...sample, oauth: { clientId: "os-playground" } });

        expect(result.ok ? result.manifest.oauth : undefined).toEqual({ clientId: "os-playground" });
        expect(decodeManifest({ ...sample, oauth: { clientSecret: "x" } }).ok).toBe(false);
    });

    it("에이전트의 계정을 받는 앱은 등록을 허락하는 범위와 에이전트의 권한을 정하는 화면의 주소를 적고, 그 주소는 http 나 https 여야 한다", () =>
    {
        const result = decodeManifest({ ...sample, agents: { scope: "agents.write", manageUrl: "http://127.0.0.1:3820/secure/agents" } });

        expect(result.ok ? result.manifest.agents : undefined).toEqual({ scope: "agents.write", manageUrl: "http://127.0.0.1:3820/secure/agents" });
        expect(decodeManifest({ ...sample, agents: { scope: "agents.write" } }).ok).toBe(true);
        expect(decodeManifest({ ...sample, agents: { scope: "agents.write", manageUrl: "javascript:alert(1)" } })).toEqual({ ok: false, reason: "에이전트 권한 화면의 주소는 http 나 https 로 시작해야 해요." });
        expect(decodeManifest({ ...sample, agents: {} }).ok).toBe(false);
    });

    it("웹훅이 없어도 앱이 선다. 화면과 도구만 쓰는 앱이다", () =>
    {
        const { webhook: _webhook, ...rest } = sample;

        expect(decodeManifest(rest).ok).toBe(true);
    });

    it("모르는 웹훅 종류나 모르는 권한이 있으면 읽지 않는다", () =>
    {
        expect(decodeManifest({ ...sample, webhook: { url: sample.webhook.url, events: ["PreToolUse"] } }).ok).toBe(false);
        expect(decodeManifest({ ...sample, permissions: ["everything"] }).ok).toBe(false);
    });

    it("앱 번호는 MCP 도구 이름(mcp__<번호>__<도구>)에 그대로 들어가므로 소문자 · 숫자 · 하이픈만 받는다", () =>
    {
        expect(decodeManifest({ ...sample, id: "Sample_Todo" })).toEqual({ ok: false, reason: "앱 번호는 영문 소문자로 시작하고 소문자 · 숫자 · 하이픈만 써요." });
        expect(decodeManifest({ ...sample, id: "a" }).ok).toBe(false);
        expect(["search-console", "cms"].every(validAppId)).toBe(true);
        expect(["Sample_Todo", "a", "double--dash", "9lives"].some(validAppId)).toBe(false);
    });

    it("창의 /apps 아래에 따로 선 주소 이름(mine · review · installed …)은 앱 번호로 받지 않는다 — 스토어 앱의 상세가 /apps/<앱 번호> 라서 그 이름의 앱은 상세를 열 수 없다", () =>
    {
        expect(["mine", "review", "installed", "org", "connectors", "skills", "store", "open", "defaults", "connections"].some(validAppId)).toBe(false);
        expect(decodeManifest({ ...sample, id: "mine" })).toEqual({ ok: false, reason: "「mine」은 앱 화면의 주소에 쓰는 이름이라 앱 번호로 쓸 수 없어요. 다른 번호를 적어 주세요." });
        expect(["my-mine", "reviewer"].every(validAppId)).toBe(true);
    });

    it("서버와 웹훅의 주소는 http 나 https 여야 한다", () =>
    {
        expect(decodeManifest({ ...sample, server: { url: "file:///etc/passwd" } })).toEqual({ ok: false, reason: "서버 주소는 http 나 https 로 시작해야 해요." });
        expect(decodeManifest({ ...sample, webhook: { url: "javascript:alert(1)", events: [] } }).ok).toBe(false);
    });

    it("권한은 매니페스트에 적힌 것만 있다", () =>
    {
        const result = decodeManifest({ ...sample, permissions: ["conversation.read"] });
        const manifest: AppManifest | undefined = result.ok ? result.manifest : undefined;

        expect(manifest !== undefined && hasPermission(manifest, "conversation.read")).toBe(true);
        expect(manifest !== undefined && hasPermission(manifest, "memory.read")).toBe(false);
    });

    it("배포를 실행하는 일(agent.wake)은 설치할 때 동의받는 권한이고, 적지 않은 앱은 갖지 않는다", () =>
    {
        const result = decodeManifest({ ...sample, permissions: ["agent.wake"] });
        const manifest: AppManifest | undefined = result.ok ? result.manifest : undefined;

        expect(manifest !== undefined && hasPermission(manifest, "agent.wake")).toBe(true);
        expect(hasPermission({ permissions: ["conversation.read"] }, "agent.wake")).toBe(false);
    });

    it("링크를 여는 앱은 opens 에 열 수 있는 주소의 패턴과 화면을 세우는 도구를 적고, 그 일은 설치할 때 동의받는 drive.open 이다", () =>
    {
        const result = decodeManifest({ ...sample, permissions: ["drive.open"], opens: [{ urls: ["https://www.notion.so/*", "https://*.notion.site/*"], tool: "open_page" }] });

        expect(result.ok ? result.manifest.opens : undefined).toEqual([{ urls: ["https://www.notion.so/*", "https://*.notion.site/*"], tool: "open_page" }]);
        expect(result.ok && hasPermission(result.manifest, "drive.open")).toBe(true);
    });

    it("opens 의 패턴이 틀렸거나 비었거나 도구가 없으면 이유와 함께 읽지 않는다", () =>
    {
        expect(decodeManifest({ ...sample, opens: [{ urls: ["*://www.notion.so/*"], tool: "open_page" }] })).toEqual({ ok: false, reason: "열 수 있는 주소 「*://www.notion.so/*」의 형식이 맞지 않아요. 예: https://www.notion.so/*" });
        expect(decodeManifest({ ...sample, opens: [{ urls: [], tool: "open_page" }] }).ok).toBe(false);
        expect(decodeManifest({ ...sample, opens: [{ urls: ["https://www.notion.so/*"] }] }).ok).toBe(false);
    });

    it("파일을 여는 앱은 opens 에 mediaTypes 를 적고, 틀린 형식이나 주소도 형식도 없는 줄은 이유와 함께 읽지 않는다", () =>
    {
        const ok = decodeManifest({ ...sample, permissions: ["drive.open"], opens: [{ mediaTypes: ["application/pdf", "image/*"], tool: "show" }, { urls: ["https://www.notion.so/*"], tool: "open_page" }] });

        expect(ok.ok).toBe(true);
        expect(decodeManifest({ ...sample, opens: [{ mediaTypes: ["*/*"], tool: "show" }] })).toEqual({ ok: false, reason: "열 수 있는 파일 형식 「*/*」의 형식이 맞지 않아요. 예: application/pdf, image/*" });
        expect(decodeManifest({ ...sample, opens: [{ tool: "show" }] })).toEqual({ ok: false, reason: "opens 의 한 줄에는 열 수 있는 주소(urls)나 파일 형식(mediaTypes)을 적어 주세요." });
        expect(decodeManifest({ ...sample, opens: [{ mediaTypes: [], tool: "show" }] }).ok).toBe(false);
    });

    it("예전 권한 message.send · context.add 를 적은 매니페스트도 읽되, 그 권한은 버린다. 말 보내기와 문맥 붙이기는 권한 없이 된다", () =>
    {
        const result = decodeManifest({ ...sample, permissions: ["message.send", "conversation.read", "context.add"] });

        expect(result.ok ? result.manifest.permissions : []).toEqual(["conversation.read"]);
    });
});
