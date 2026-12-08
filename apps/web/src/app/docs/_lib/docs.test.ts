import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { calloutOf, cardsOf, isInternalHref } from "./blocks";
import { anchorMaker, plainHeading, slugify, tocOf } from "./headings";
import { DOC_GROUPS, DOC_PAGES, docHref, HOME_SLUG, neighbours, pageOf } from "./nav";
import { remarkCallouts } from "./remarkCallouts";

const CONTENT = join(__dirname, "..", "..", "..", "..", "content", "docs");

describe("문서의 차례", () =>
{
    it("차례의 페이지마다 같은 이름의 본문이 있고 차례에 없는 본문은 없다", () =>
    {
        const files = readdirSync(CONTENT).filter((name) => name.endsWith(".md")).map((name) => name.replace(/\.md$/, ""));

        expect([...files].sort()).toEqual(DOC_PAGES.map((page) => page.slug).sort());
        expect(DOC_PAGES.every((page) => existsSync(join(CONTENT, `${page.slug}.md`)))).toBe(true);
    });

    it("페이지의 이름은 겹치지 않는다", () =>
    {
        expect(new Set(DOC_PAGES.map((page) => page.slug)).size).toBe(DOC_PAGES.length);
    });

    it("첫 페이지는 /docs 에 서고 그 이름의 주소로는 열리지 않는다", () =>
    {
        expect(docHref(HOME_SLUG)).toBe("/docs");
        expect(pageOf([])?.slug).toBe(HOME_SLUG);
        expect(pageOf(undefined)?.slug).toBe(HOME_SLUG);
        expect(pageOf([HOME_SLUG])).toBeUndefined();
        expect(docHref("board")).toBe("/docs/board");
    });

    it("모르는 이름이나 두 겹의 주소는 페이지가 아니다", () =>
    {
        expect(pageOf(["없는-페이지"])).toBeUndefined();
        expect(pageOf(["board", "more"])).toBeUndefined();
        expect(pageOf(["board"])?.group).toBe("핵심 개념");
    });

    it("퍼센트 인코딩이 깨진 주소는 던지지 않고 페이지가 아니다", () =>
    {
        expect(pageOf(["%E0%A4%A"])).toBeUndefined();
        expect(pageOf(["%"])).toBeUndefined();
    });

    it("앞뒤 페이지는 그룹을 넘어 이어지고 처음과 끝에는 한쪽이 없다", () =>
    {
        const first = DOC_PAGES[0];
        const last = DOC_PAGES[DOC_PAGES.length - 1];
        const lastOfFirstGroup = DOC_GROUPS[0]?.pages.at(-1);

        expect(neighbours(first?.slug ?? "").previous).toBeUndefined();
        expect(neighbours(last?.slug ?? "").next).toBeUndefined();
        expect(neighbours(lastOfFirstGroup?.slug ?? "").next?.slug).toBe(DOC_GROUPS[1]?.pages[0]?.slug);
        expect(neighbours("없는-페이지")).toEqual({});
    });
});

describe("제목과 목차", () =>
{
    it("앵커는 한글을 남기고 띄어쓰기를 - 로, 기호를 지운다", () =>
    {
        expect(slugify("작업의 상태와 전이")).toBe("작업의-상태와-전이");
        expect(slugify("`orbital.toml` 의 모양!")).toBe("orbitaltoml-의-모양");
        expect(slugify("  Turn → Commit  ")).toBe("turn-commit");
    });

    it("같은 제목이 다시 나오면 뒤에 -2 를 붙인다", () =>
    {
        const anchor = anchorMaker();

        expect([anchor("예시"), anchor("예시"), anchor("예시")]).toEqual(["예시", "예시-2", "예시-3"]);
    });

    it("제목의 링크 · 굵게 · 코드 표시는 걷는다", () =>
    {
        expect(plainHeading("[보드](/docs/board) 와 **작업**의 `state`")).toBe("보드 와 작업의 state");
    });

    it("목차는 ## 와 ### 만 담고 펜스 코드 안의 # 줄은 제목이 아니다", () =>
    {
        const markdown = ["# 큰 제목", "## 하나", "```bash", "## 주석", "```", "### 둘", "#### 넷", "## 하나"].join("\n");

        expect(tocOf(markdown)).toEqual([
            { id: "하나", text: "하나", depth: 2 },
            { id: "둘", text: "둘", depth: 3 },
            { id: "하나-2", text: "하나", depth: 2 },
        ]);
    });
});

describe("안내 상자와 카드", () =>
{
    it("인용의 첫 줄이 [!NOTE] 같은 표시면 안내 상자다", () =>
    {
        expect(calloutOf("[!WARNING]\n지우면 되돌릴 수 없습니다")).toEqual({ kind: "warning", rest: "지우면 되돌릴 수 없습니다" });
        expect(calloutOf("[!tip] 짧게")).toEqual({ kind: "tip", rest: "짧게" });
        expect(calloutOf("[!DANGER] 모르는 표시")).toBeUndefined();
        expect(calloutOf("그냥 인용")).toBeUndefined();
    });

    it("remark 플러그인은 표시를 걷고 인용을 aside 로 바꾼다", () =>
    {
        const text = { type: "text", value: "[!NOTE]\n본문" };
        const quote = { type: "blockquote", children: [{ type: "paragraph", children: [text] }] };
        const plain = { type: "blockquote", children: [{ type: "paragraph", children: [{ type: "text", value: "인용" }] }] };

        remarkCallouts()({ type: "root", children: [quote, plain] });

        expect(text.value).toBe("본문");
        expect(quote).toMatchObject({ data: { hName: "aside", hProperties: { dataCallout: "note" } } });
        expect(plain).not.toHaveProperty("data");
    });

    it("카드는 한 줄에 제목 | 설명 | 주소이고 칸이 모자란 줄은 건너뛴다", () =>
    {
        expect(cardsOf("보드 | 작업의 상태 | /docs/board\n\n모자란 줄 | 둘뿐\n")).toEqual([
            { title: "보드", description: "작업의 상태", href: "/docs/board" },
        ]);
    });

    it("/ 로 시작하는 주소만 사이트 안이다", () =>
    {
        expect(isInternalHref("/docs/board")).toBe(true);
        expect(isInternalHref("//evil.example")).toBe(false);
        expect(isInternalHref("https://claude.ai")).toBe(false);
    });
});
