import { describe, expect, it } from "vitest";

import { bundleIssueText, bundleManifest, frontmatter, normalizePaths, readBundle } from "./bundle";

/**
 * 앱 패키지(7c-2)의 읽기와 검사. 패키지는 Agent Plugins 포터블 형식이고 우리 칸은 `extensions["os-playground"]` 다.
 */
const plugin = (extra: Record<string, unknown> = {}): string => JSON.stringify({
    name: "todo-cards",
    version: "1.2.0",
    description: "뿌리 설명",
    author: { name: "임팩터스" },
    extensions: {
        "com.openai": { interface: { displayName: "Todo Cards", shortDescription: "OpenAI 설명", privacyPolicyURL: "https://example.com/privacy", defaultPrompt: ["카드 만들어 줘", "목록 보여 줘", "끝낸 것 삭제해 줘", "넷째"], logo: "./assets/logo.png" } },
        "os-playground": { displayName: "할 일 카드", permissions: ["conversation.read", "agent.wake"], webhook: { events: ["session.turn_finished"] }, supportEmail: "help@example.com" },
    },
    ...extra,
});

const mcp = (servers: Record<string, unknown> = { todo: { type: "streamable-http", url: "https://todo.example.com/mcp" } }): string => JSON.stringify({ mcpServers: servers });

const skill = (name: string, description = "카드를 정리해요."): string => `---\nname: ${name}\ndescription: "${description}"\n---\n\n카드를 정리하는 법.\n`;

const files = (entries: Record<string, string>): ReadonlyMap<string, string> => new Map(Object.entries(entries));

describe("패키지 읽기", () =>
{
    it("plugin.json 의 name 이 앱 번호가 되고, 이름 · 설명은 우리 칸 → OpenAI 칸 → 뿌리 차례로 읽는다", () =>
    {
        const read = readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp(), "skills/tidy/SKILL.md": skill("tidy"), "assets/logo.png": "" }));

        expect(read).toEqual({
            ok: true,
            bundle: {
                appId: "todo-cards",
                version: "1.2.0",
                displayName: "할 일 카드",
                description: "OpenAI 설명",
                developerName: "임팩터스",
                privacyPolicyUrl: "https://example.com/privacy",
                supportEmail: "help@example.com",
                prompts: ["카드 만들어 줘", "목록 보여 줘", "끝낸 것 삭제해 줘"],
                server: { name: "todo", url: "https://todo.example.com/mcp" },
                permissions: ["conversation.read", "agent.wake"],
                webhookEvents: ["session.turn_finished"],
                skills: [{ name: "tidy", description: "카드를 정리해요.", path: "skills/tidy/SKILL.md" }],
                logo: "assets/logo.png",
                review: { positive: [], negative: [] },
                publication: { countries: [], translations: {} },
            },
        });
    });

    it("우리 칸이 없으면 권한이 비어 있고 이름은 OpenAI 칸의 것이다(ChatGPT 용 패키지가 고치지 않고 올라온다)", () =>
    {
        const read = readBundle(files({ "plugin.json": JSON.stringify({ name: "todo-cards", version: "0.1.0", extensions: { "com.openai": { interface: { displayName: "Todo Cards" } } } }), ".mcp.json": mcp() }));

        expect(read).toMatchObject({ ok: true, bundle: { displayName: "Todo Cards", permissions: [], webhookEvents: [], skills: [] } });
    });

    it("ZIP 이 폴더 하나를 통째로 담았으면 그 폴더를 뿌리로 보고, 맥의 찌꺼기는 버린다", () =>
    {
        const normalized = normalizePaths(files({ "todo/plugin.json": "{}", "todo/mcp.json": "{}", "__MACOSX/todo/._plugin.json": "", "todo/.DS_Store": "" }));

        expect([...normalized.keys()]).toEqual(["plugin.json", "mcp.json"]);
    });

    it("미리 받은 클라이언트 번호는 provided 일 때만 읽는다", () =>
    {
        const servers = { todo: { type: "streamable-http", url: "https://todo.example.com/mcp", extensions: { "com.openai": { auth: { type: "oauth", client: { mode: "provided", clientId: "c-1" } } } } } };

        expect(readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp(servers) }))).toMatchObject({ ok: true, bundle: { server: { clientId: "c-1" } } });
    });
});

describe("패키지 검사", () =>
{
    it("plugin.json 과 mcp.json 이 없으면 둘 다 든다", () =>
    {
        expect(readBundle(files({}))).toEqual({ ok: false, issues: [{ kind: "missing-file", path: "plugin.json" }, { kind: "missing-file", path: "mcp.json" }] });
    });

    it("mcp.json 에 서버가 둘이면 거절한다", () =>
    {
        const servers = { a: { type: "streamable-http", url: "https://a.example.com/mcp" }, b: { type: "streamable-http", url: "https://b.example.com/mcp" } };

        expect(readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp(servers) }))).toEqual({ ok: false, issues: [{ kind: "server-count", count: 2 }] });
    });

    it("hooks 가 있으면 거절한다", () =>
    {
        expect(readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp(), "hooks/hooks.json": "{}" }))).toMatchObject({ ok: false, issues: [{ kind: "hooks" }] });
        expect(readBundle(files({ "plugin.json": plugin({ extensions: { "com.openai": { hooks: "./hooks/hooks.json" } } }), "mcp.json": mcp() }))).toMatchObject({ ok: false, issues: [{ kind: "hooks" }] });
    });

    it("로컬 서버 · 프레임 주소 · API 키 인증은 받지 않는다", () =>
    {
        expect(readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp({ local: { type: "stdio", command: "node" } }) }))).toMatchObject({ ok: false, issues: [{ kind: "server-transport" }] });
        expect(readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp({ t: { type: "streamable-http", url: "https://x.example.com/{org}/mcp" } }) }))).toMatchObject({ ok: false, issues: [{ kind: "server-url" }] });
        expect(readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp({ k: { type: "streamable-http", url: "https://x.example.com/mcp", extensions: { "com.openai": { auth: { type: "api_key", headerScheme: "bearer" } } } } }) }))).toMatchObject({ ok: false, issues: [{ kind: "api-key-auth" }] });
    });

    it("앱 번호 · 버전 · 모르는 권한 · https 가 아닌 처리방침을 함께 든다", () =>
    {
        const bad = plugin({ name: "Todo Cards", version: "v1", extensions: { "os-playground": { permissions: ["root"] }, "com.openai": { interface: { privacyPolicyURL: "http://x.example.com" } } } });
        const read = readBundle(files({ "plugin.json": bad, "mcp.json": mcp() }));

        expect(read.ok ? [] : read.issues.map((issue) => (issue.kind === "invalid-field" ? issue.field : issue.kind))).toEqual(["name", "version", "extensions.os-playground.permissions", "privacyPolicyUrl"]);
    });

    it("스킬은 프론트매터에 name 과 description 이 있고 name 이 폴더 이름과 같아야 한다", () =>
    {
        const read = readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp(), "skills/tidy/SKILL.md": skill("other"), "skills/bare/SKILL.md": "프론트매터 없음" }));

        expect(read).toEqual({
            ok: false,
            issues: [
                { kind: "skill", path: "skills/tidy/SKILL.md", reason: "name 은 폴더 이름과 같고 소문자 · 숫자 · 하이픈만 써요." },
                { kind: "skill", path: "skills/bare/SKILL.md", reason: "프론트매터(---)에 name 과 description 을 적어 주세요." },
            ],
        });
    });

    it("든 것을 사용자 메시지로 옮긴다", () =>
    {
        expect(bundleIssueText({ kind: "server-count", count: 2 })).toBe("mcp.json 에는 서버가 하나여야 해요(지금 2개).");
        expect(bundleIssueText({ kind: "hooks" })).toBe("훅은 업로드할 수 없어요. hooks 를 제거해 주세요.");
    });
});

describe("패키지로 지은 매니페스트", () =>
{
    it("권한 · 클라이언트 번호를 옮기고, 웹훅은 주소가 있고 이벤트를 선택했을 때만 담는다", () =>
    {
        const read = readBundle(files({ "plugin.json": plugin(), "mcp.json": mcp() }));

        if (!read.ok)
        {
            throw new Error("읽혀야 한다");
        }

        expect(bundleManifest(read.bundle)).toEqual({ id: "todo-cards", name: "할 일 카드", description: "OpenAI 설명", server: { url: "https://todo.example.com/mcp" }, permissions: ["conversation.read", "agent.wake"] });
        expect(bundleManifest(read.bundle, "https://todo.example.com/hooks").webhook).toEqual({ url: "https://todo.example.com/hooks", events: ["session.turn_finished"] });
    });
});

describe("SKILL.md 의 프론트매터", () =>
{
    it("키와 값을 읽고 따옴표를 벗기며, 프론트매터가 없으면 undefined 다", () =>
    {
        expect(frontmatter("---\nname: tidy\ndescription: '정리: 카드'\n---\n본문")).toEqual({ name: "tidy", description: "정리: 카드" });
        expect(frontmatter("본문만")).toBeUndefined();
    });
});

describe("패키지가 정하는 리뷰와 게시의 칸", () =>
{
    const withOpenai = (openai: Record<string, unknown>): ReadonlyMap<string, string> =>
        files({ "plugin.json": JSON.stringify({ name: "todo-cards", version: "1.0.0", extensions: { "com.openai": { interface: { displayName: "Todo Cards" }, ...openai } } }), "mcp.json": mcp() });

    it("com.openai.review.test_cases 에서 성공 · 실패 케이스를 읽는다 — ChatGPT 용 ZIP 을 고치지 않고 올린다", () =>
    {
        const read = readBundle(withOpenai({
            review: {
                test_cases: {
                    positive: [{ description: "카드 만들기", prompt: "장보기 카드 만들어 줘", tools_triggered: ["add_card", "list_cards"], expected_behavior: "새 카드가 보인다" }],
                    negative: [{ description: "송금", prompt: "100달러 보내 줘" }],
                },
            },
        }));

        expect(read).toMatchObject({
            ok: true,
            bundle: {
                review: {
                    positive: [{ description: "카드 만들기", prompt: "장보기 카드 만들어 줘", tool: "add_card, list_cards", expected: "새 카드가 보인다" }],
                    negative: [{ description: "송금", prompt: "100달러 보내 줘", expected: "" }],
                },
            },
        });
    });

    it("케이스가 모자라거나 칸이 비어도 ZIP 은 올라간다 — 막는 것은 제출이다", () =>
    {
        expect(readBundle(withOpenai({ review: { test_cases: { positive: [{ prompt: "" }] } } }))).toMatchObject({ ok: true, bundle: { review: { positive: [{ prompt: "", expected: "" }], negative: [] } } });
    });

    it("publication 의 나라 · 번역 · 릴리스 노트와 review 의 데모 영상을 읽는다. 나라가 없거나 [] 이면 나라 제한이 없다", () =>
    {
        const read = readBundle(withOpenai({
            review: { demo_recording_url: "https://v.example.com/demo" },
            publication: { countries: ["KR", "US", "KR"], translations: { "ko-KR": { subtitle: "할 일 카드", description: "카드로 할 일을 적어요." } }, release_notes: "첫 버전이에요." },
        }));

        expect(read).toMatchObject({ ok: true, bundle: { publication: { countries: ["KR", "US"], translations: { "ko-KR": { subtitle: "할 일 카드", description: "카드로 할 일을 적어요." } }, releaseNotes: "첫 버전이에요.", demoRecordingUrl: "https://v.example.com/demo" } } });
        expect(readBundle(withOpenai({}))).toMatchObject({ ok: true, bundle: { publication: { countries: [], translations: {} } } });
        expect(readBundle(withOpenai({ publication: { countries: [] } }))).toMatchObject({ ok: true, bundle: { publication: { countries: [] } } });
    });

    it("나라는 대문자 두 글자 코드만 받고 모르는 코드는 고칠 곳으로 돌려준다", () =>
    {
        const read = readBundle(withOpenai({ publication: { countries: ["KR", "kor"] } }));

        expect(read.ok).toBe(false);
        expect(read.ok ? [] : read.issues.map(bundleIssueText)).toEqual(["plugin.json 의 extensions.com.openai.publication.countries: 대문자 두 글자 나라 코드로 적어 주세요: kor"]);
    });

    it("번역의 부제가 한 줄 30자를, 설명이 4000자를 넘으면 고칠 곳이다", () =>
    {
        const read = readBundle(withOpenai({ publication: { translations: { "fr-FR": { subtitle: "가".repeat(31), description: "나".repeat(4001) } } } }));

        expect(read.ok ? [] : read.issues.map((issue) => (issue.kind === "invalid-field" ? issue.field : issue.kind))).toEqual([
            "extensions.com.openai.publication.translations.fr-FR.subtitle",
            "extensions.com.openai.publication.translations.fr-FR.description",
        ]);
    });

    it("test_credentials · reviewer_instructions 가 있으면 거절한다 — 리뷰 계정은 패키지에 두지 않는다", () =>
    {
        const read = readBundle(withOpenai({ review: { test_credentials: { email: "a@b.c" }, reviewer_instructions: "로그인하세요" } }));

        expect(read.ok ? [] : read.issues.map((issue) => (issue.kind === "invalid-field" ? issue.field : issue.kind))).toEqual([
            "extensions.com.openai.review.test_credentials",
            "extensions.com.openai.review.reviewer_instructions",
        ]);
    });

    it("데모 영상 주소가 https 가 아니면 고칠 곳이다", () =>
    {
        expect(readBundle(withOpenai({ review: { demo_recording_url: "http://v.example.com" } })).ok).toBe(false);
    });
});

describe("패키지의 카테고리", () =>
{
    const read = (extension: Record<string, unknown>) => readBundle(files({
        "plugin.json": plugin({ extensions: { "os-playground": { displayName: "할 일 카드", permissions: [], ...extension } } }),
        ".mcp.json": mcp(),
    }));

    it("category 문자열이나 categories 배열에서 표 안의 값만 categories 로 읽는다", () =>
    {
        const one = read({ category: "디자인" });
        const many = read({ categories: ["마케팅", "없는 것", "코드"] });

        expect(one.ok && one.bundle.categories).toEqual(["디자인"]);
        expect(many.ok && many.bundle.categories).toEqual(["마케팅", "코드"]);
    });

    it("표 밖의 값뿐이면 categories 는 두지 않는다", () =>
    {
        const none = read({ category: "Productivity" });

        expect(none.ok && none.bundle.categories).toBeUndefined();
    });
});
