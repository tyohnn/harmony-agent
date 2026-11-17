import { describe, expect, it } from "vitest";

import { chooseOpener, fileOpenersFor, isLinkFile, LINK_MEDIA_TYPE, linkFileName, linkOpenersFor, linkPreferenceKey, linkText, matchesMediaPattern, matchesOpenPattern, mediaPreferenceKey, preferenceSubject, readLink, validMediaPattern, validOpenPattern } from "./link";

describe("링크 패턴의 경로 맞추기", () =>
{
    it("`*` 가 겹친 패턴과 끝이 어긋난 긴 경로도 되짚기 폭발 없이 곧 답한다", () =>
    {
        const started = performance.now();

        expect(matchesOpenPattern(`https://www.notion.so/${"*a".repeat(8)}*b`, `https://www.notion.so/${"a".repeat(2000)}`)).toBe(false);
        expect(performance.now() - started).toBeLessThan(200);
        expect(matchesOpenPattern("https://www.notion.so/*/x*y", "https://www.notion.so/page/xzzy")).toBe(true);
        expect(matchesOpenPattern("https://www.notion.so/a.b", "https://www.notion.so/aXb")).toBe(false);
    });
});

describe("드라이브의 링크 파일", () =>
{
    it("링크 파일의 내용은 { url, title? } JSON 이고 http · https 주소만 받는다", () =>
    {
        expect(readLink('{"url":"https://www.notion.so/team/plan-1","title":"분기 계획"}')).toEqual({ ok: true, link: { url: "https://www.notion.so/team/plan-1", title: "분기 계획" } });
        expect(readLink('{"url":"http://127.0.0.1:3820/cards"}')).toEqual({ ok: true, link: { url: "http://127.0.0.1:3820/cards" } });
        expect(readLink('{"url":"javascript:alert(1)"}').ok).toBe(false);
        expect(readLink('{"url":"file:///etc/passwd"}').ok).toBe(false);
        expect(readLink('{"url":"notion.so/plan"}').ok).toBe(false);
        expect(readLink("https://www.notion.so/plan").ok).toBe(false);
        expect(readLink('{"title":"주소 없음"}').ok).toBe(false);
    });

    it("주소에 사용자 이름이나 비밀번호를 담은 링크는 받지 않는다", () =>
    {
        expect(readLink('{"url":"https://me:secret@www.notion.so/plan"}')).toEqual({ ok: false, reason: "아이디와 비밀번호를 뺀 주소를 넣어 주세요." });
    });

    it("제목은 앞뒤 빈칸을 제거하고, 비었으면 없는 것으로 읽으며, 200자를 넘으면 받지 않는다", () =>
    {
        expect(readLink('{"url":"https://a.example/","title":"  계획  "}')).toEqual({ ok: true, link: { url: "https://a.example/", title: "계획" } });
        expect(readLink('{"url":"https://a.example/","title":"   "}')).toEqual({ ok: true, link: { url: "https://a.example/" } });
        expect(readLink(JSON.stringify({ url: "https://a.example/", title: "가".repeat(201) })).ok).toBe(false);
    });

    it("주소는 정준 꼴로 읽어, 호스트는 소문자이고 경로가 비면 / 이다", () =>
    {
        expect(readLink('{"url":"HTTPS://WWW.Notion.SO"}')).toEqual({ ok: true, link: { url: "https://www.notion.so/" } });
    });

    it("링크를 쓴 텍스트는 다시 읽으면 같은 링크다", () =>
    {
        const link = { url: "https://www.notion.so/plan", title: "계획" };

        expect(readLink(linkText(link))).toEqual({ ok: true, link });
        expect(linkText({ url: "https://a.example/" })).toBe('{\n  "url": "https://a.example/"\n}\n');
    });

    it("경로가 .link 로 끝나거나 형식이 링크의 형식이면 링크 파일이다", () =>
    {
        expect(isLinkFile("자료/계획.link")).toBe(true);
        expect(isLinkFile("자료/계획.LINK")).toBe(true);
        expect(isLinkFile("자료/계획.md", LINK_MEDIA_TYPE)).toBe(true);
        expect(isLinkFile("자료/계획.md", `${LINK_MEDIA_TYPE}; charset=utf-8`)).toBe(true);
        expect(isLinkFile("자료/계획.md", "text/markdown")).toBe(false);
    });

    it("링크 파일의 이름은 제목, 없으면 주소의 호스트로 짓고 경로에 쓰지 못하는 글자를 제거한다", () =>
    {
        expect(linkFileName({ url: "https://www.notion.so/plan", title: "분기 계획" })).toBe("분기 계획.link");
        expect(linkFileName({ url: "https://www.notion.so/plan" })).toBe("www.notion.so.link");
        expect(linkFileName({ url: "https://a.example/", title: "a/b: c?" })).toBe("a b c.link");
        expect(linkFileName({ url: "https://a.example/", title: "///" })).toBe("a.example.link");
    });

    it("「항상 이 앱으로 열기」의 키는 주소의 호스트(소문자)다", () =>
    {
        expect(linkPreferenceKey("https://WWW.notion.so/team/plan?x=1")).toBe("www.notion.so");
        expect(linkPreferenceKey("http://127.0.0.1:3820/cards")).toBe("127.0.0.1:3820");
    });
});

describe("앱이 열 수 있는 주소의 패턴", () =>
{
    it("패턴은 http(s) 의 스킴 · 호스트 · 경로로 적고, 호스트 맨 앞의 *. 과 경로의 * 만 와일드카드다", () =>
    {
        expect(validOpenPattern("https://www.notion.so/*")).toBe(true);
        expect(validOpenPattern("https://*.notion.site/*")).toBe(true);
        expect(validOpenPattern("http://127.0.0.1:3820/cards/*")).toBe(true);
        expect(validOpenPattern("https://www.notion.so")).toBe(false);
        expect(validOpenPattern(`https://www.notion.so/${"a*".repeat(9)}`)).toBe(false);
        expect(validOpenPattern(`https://www.notion.so/${"a".repeat(600)}`)).toBe(false);
        expect(validOpenPattern("*://www.notion.so/*")).toBe(false);
        expect(validOpenPattern("https://*/*")).toBe(false);
        expect(validOpenPattern("https://www.*.so/*")).toBe(false);
        expect(validOpenPattern("ftp://files.example/*")).toBe(false);
        expect(validOpenPattern("https://www.notion.so/*?x=*")).toBe(false);
    });

    it("호스트 와일드카드 뒤가 공개 접미사뿐이거나 점이 없는 패턴은 받지 않는다(보안 리뷰 2026-11-06)", () =>
    {
        for (const wide of ["https://*.com/*", "http://*.co.kr/*", "https://*.io/*", "https://*.vercel.app/*", "https://*.example/*"])
        {
            expect(validOpenPattern(wide)).toBe(false);
        }

        expect(validOpenPattern("https://*.notion.site/*")).toBe(true);
        expect(validOpenPattern("https://*.impacters.co.kr/*")).toBe(true);
    });

    it("호스트 맨 앞의 *. 은 그 아래 이름만 덮고 그 이름 자체는 덮지 않는다", () =>
    {
        expect(matchesOpenPattern("https://*.notion.site/*", "https://team.notion.site/plan")).toBe(true);
        expect(matchesOpenPattern("https://*.notion.site/*", "https://a.b.notion.site/plan")).toBe(true);
        expect(matchesOpenPattern("https://*.notion.site/*", "https://notion.site/plan")).toBe(false);
        expect(matchesOpenPattern("https://*.notion.site/*", "https://evilnotion.site/plan")).toBe(false);
    });

    it("경로의 * 는 / 를 넘어 무엇이든 덮고, 쿼리와 조각은 비교하지 않는다", () =>
    {
        expect(matchesOpenPattern("https://www.notion.so/*", "https://www.notion.so/")).toBe(true);
        expect(matchesOpenPattern("https://www.notion.so/team/*", "https://www.notion.so/team/a/b?x=1#c")).toBe(true);
        expect(matchesOpenPattern("https://www.notion.so/team/*", "https://www.notion.so/other/a")).toBe(false);
        expect(matchesOpenPattern("https://www.notion.so/team", "https://www.notion.so/team/a")).toBe(false);
    });

    it("스킴이나 포트가 다르면 맞지 않고, 호스트는 대소문자를 가리지 않는다", () =>
    {
        expect(matchesOpenPattern("https://www.notion.so/*", "http://www.notion.so/plan")).toBe(false);
        expect(matchesOpenPattern("https://www.notion.so/*", "https://www.notion.so:8443/plan")).toBe(false);
        expect(matchesOpenPattern("https://www.notion.so/*", "https://www.notion.so:443/plan")).toBe(true);
        expect(matchesOpenPattern("http://127.0.0.1:3820/*", "http://127.0.0.1:3820/cards")).toBe(true);
        expect(matchesOpenPattern("https://WWW.Notion.so/*", "https://www.NOTION.so/plan")).toBe(true);
        expect(matchesOpenPattern("not a pattern", "https://www.notion.so/plan")).toBe(false);
    });
});

describe("링크를 열 앱 선택", () =>
{
    const notion = { id: "notion", name: "노션", permissions: ["drive.open"], opens: [{ urls: ["https://www.notion.so/*"], tool: "open_page" }] };
    const board = { id: "board", name: "보드", permissions: ["drive.read", "drive.open"], opens: [{ urls: ["https://*.example.com/*"], tool: "show" }, { urls: ["https://www.notion.so/*"], tool: "import_page" }] };
    const quiet = { id: "quiet", name: "조용한 앱", permissions: ["drive.read"], opens: [{ urls: ["https://www.notion.so/*"], tool: "open_page" }] };

    it("열 수 있는 앱은 「드라이브 링크 열기」를 가진 앱 가운데 주소가 맞는 첫 opens 줄의 도구이고, 앱마다 하나다", () =>
    {
        expect(linkOpenersFor([notion, board, quiet], "https://www.notion.so/plan")).toEqual([
            { appId: "notion", name: "노션", tool: "open_page" },
            { appId: "board", name: "보드", tool: "import_page" },
        ]);
        expect(linkOpenersFor([notion, board], "https://cards.example.com/x")).toEqual([{ appId: "board", name: "보드", tool: "show" }]);
        expect(linkOpenersFor([{ id: "plain", name: "평범한 앱", permissions: ["drive.open"] }], "https://www.notion.so/plan")).toEqual([]);
    });

    it("열 수 있는 앱이 하나여도 그 사람이 선택 전에는 열지 않는다(남이 설치한 앱에 주소가 가지 않게)", () =>
    {
        const only = [{ appId: "notion", name: "노션", tool: "open_page" }];

        expect(chooseOpener(only, undefined)).toEqual({ kind: "choose", openers: only });
        expect(chooseOpener(only, "notion")).toEqual({ kind: "open", opener: only[0], remembered: true });
    });

    it("열 수 있는 앱이 여럿이면 처음에는 선택하게 하고, 기억한 앱이 그 가운데 있으면 선택하지 않고 연다", () =>
    {
        const openers = [{ appId: "notion", name: "노션", tool: "open_page" }, { appId: "board", name: "보드", tool: "import_page" }];

        expect(chooseOpener(openers, undefined)).toEqual({ kind: "choose", openers });
        expect(chooseOpener(openers, "board")).toEqual({ kind: "open", opener: openers[1], remembered: true });
    });

    it("기억한 앱이 더는 열 수 없으면(삭제했거나 권한을 거뒀으면) 다시 선택하게 한다", () =>
    {
        const openers = [{ appId: "notion", name: "노션", tool: "open_page" }, { appId: "board", name: "보드", tool: "import_page" }];

        expect(chooseOpener(openers, "gone")).toEqual({ kind: "choose", openers });
    });

    it("열 수 있는 앱이 없으면 창 안에서 연다", () =>
    {
        expect(chooseOpener([], "notion")).toEqual({ kind: "none" });
    });
});

describe("파일 형식으로 여는 opens", () =>
{
    const viewer = { id: "viewer", name: "문서 보기", permissions: ["drive.open"], opens: [{ mediaTypes: ["application/pdf"], tool: "show_pdf" }] };
    const gallery = { id: "gallery", name: "갤러리", permissions: ["drive.open"], opens: [{ mediaTypes: ["image/*"], tool: "show_image" }, { urls: ["https://*.example.com/*"], tool: "show_link" }] };
    const quiet = { id: "quiet", name: "조용한 앱", permissions: ["drive.read"], opens: [{ mediaTypes: ["application/pdf"], tool: "show_pdf" }] };

    it("패턴은 정확한 형식이거나 종류 뒤의 `*` 뿐이고, 모든 형식을 덮는 `*/*` 와 종류 앞의 `*` 는 받지 않는다", () =>
    {
        expect(["application/pdf", "image/*", "application/vnd.ms-excel", "image/svg+xml"].map(validMediaPattern)).toEqual([true, true, true, true]);
        expect(["*/*", "*/pdf", "pdf", "image/", "image/*/x", "application pdf"].map(validMediaPattern)).toEqual([false, false, false, false, false, false]);
    });

    it("형식은 대소문자와 `;charset` 같은 부가 정보를 가리지 않고 맞추며, 종류가 다르면 맞지 않는다", () =>
    {
        expect(matchesMediaPattern("application/pdf", "Application/PDF; charset=binary")).toBe(true);
        expect(matchesMediaPattern("image/*", "image/png")).toBe(true);
        expect(matchesMediaPattern("image/*", "application/image")).toBe(false);
        expect(matchesMediaPattern("application/pdf", "application/pdfx")).toBe(false);
        expect(matchesMediaPattern("not a pattern", "application/pdf")).toBe(false);
    });

    it("열 수 있는 앱은 「드라이브 링크 열기」를 가진 앱 가운데 형식이 맞는 첫 줄의 도구이고, 링크의 주소 줄과 섞이지 않는다", () =>
    {
        expect(fileOpenersFor([viewer, gallery, quiet], "application/pdf")).toEqual([{ appId: "viewer", name: "문서 보기", tool: "show_pdf" }]);
        expect(fileOpenersFor([viewer, gallery], "image/png")).toEqual([{ appId: "gallery", name: "갤러리", tool: "show_image" }]);
        expect(fileOpenersFor([viewer, gallery], "text/plain")).toEqual([]);
        expect(linkOpenersFor([viewer, gallery], "https://cards.example.com/x")).toEqual([{ appId: "gallery", name: "갤러리", tool: "show_link" }]);
        expect(linkOpenersFor([viewer], "https://cards.example.com/x")).toEqual([]);
    });

    it("기억의 키는 형식이고, 호스트와 겹치지 않는다", () =>
    {
        expect(mediaPreferenceKey("Application/PDF; charset=x")).toBe("type/application/pdf");
        expect(linkPreferenceKey("https://type/application/pdf")).not.toBe(mediaPreferenceKey("application/pdf"));
    });

    it("기억의 키를 읽으면 호스트의 링크인지 파일 형식인지 알 수 있다", () =>
    {
        expect(preferenceSubject("www.notion.so")).toEqual({ kind: "host", host: "www.notion.so" });
        expect(preferenceSubject("127.0.0.1:3820")).toEqual({ kind: "host", host: "127.0.0.1:3820" });
        expect(preferenceSubject(mediaPreferenceKey("Application/PDF"))).toEqual({ kind: "type", mediaType: "application/pdf" });
    });
});
