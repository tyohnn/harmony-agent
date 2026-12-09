import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { SAMPLE_APP_URL } from "./ports";
import { driveReady } from "./helpers";

/**
 * 드라이브의 링크(2026-11-06, `docs/decisions/2026-11-06-드라이브의-링크는-앱의-화면으로-열고-앱이-없으면-창-안에서-연다.md`). 사람이 공용 공간에 링크를
 * 붙여 넣으면, 그 주소를 열 수 있는 앱이 여럿일 때 처음에 선택하게 하고 선택한 앱의 화면(대화 안의 앱 화면과 같은 샌드박스 프록시)으로 열며, 다음에는 선택하지
 * 않고 연다. 열 수 있는 앱이 없는 링크는 창 안의 패널(샌드박스 iframe)과 「새 탭으로 열기」로 연다.
 *
 * ⚠ 본보기 앱의 매니페스트(`/manifest.json`)를 번호만 바꿔 둘로 설치한다. 공유 앱 `sample-todo` 의 동의를 바꾸지 않으려는 것이다.
 * ⚠ 파일의 기억은 사람 × 형식이라 실행마다 쌓인다. PDF 테스트는 시작할 때 「다른 앱으로 열기」(`ask`)로 그 형식의 기억을 삭제해 첫 열기가 늘 선택가 되게 한다.
 * ⚠ 기억은 사람 × 호스트라 실행마다 쌓인다. 링크의 호스트에 실행의 표지를 넣어 첫 열기가 늘 선택가 되게 한다.
 */
const install = async (page: Page, id: string, name: string): Promise<void> =>
{
    const manifest = (await (await page.request.get(`${SAMPLE_APP_URL}/manifest.json`)).json()) as { readonly server: unknown; readonly opens: ReadonlyArray<{ readonly urls?: ReadonlyArray<string> }> };
    const installed = await page.request.post("/api/apps", { data: { manifest: { id, name, server: manifest.server, permissions: ["drive.open"], opens: manifest.opens.filter((rule) => rule.urls !== undefined) }, granted: ["drive.open"] } });

    expect(installed.status()).toBe(201);
};

const pasteLink = async (page: Page, url: string, title?: string): Promise<Locator> =>
{
    await driveReady(page);
    await page.getByRole("button", { name: "링크 붙여 넣기" }).click();

    const form = page.getByRole("form", { name: "링크 붙여 넣기" });

    await form.getByRole("textbox", { name: "주소" }).fill(url);

    if (title !== undefined)
    {
        await form.getByRole("textbox", { name: "제목(선택)" }).fill(title);
    }

    await form.getByRole("button", { name: "저장하기" }).click();

    return page.getByRole("region", { name: `${title ?? new URL(url).hostname}.link` });
};

/** 앱 화면의 문서. 다른 출처의 샌드박스 프록시(바깥 iframe) 안의 안쪽 iframe 이다 */
const viewOf = (file: Locator): FrameLocator => file.locator('[data-slot="app-widget"] iframe').contentFrame().locator("iframe").contentFrame();

test.describe("드라이브의 링크", () =>
{
    test("링크를 붙여 넣으면 열 앱을 처음에 선택하고 그 앱의 화면으로 열리며, 다음에는 선택하지 않고 열린다", async ({ page }) =>
    {
        const stamp = Date.now();
        const url = `https://board-${stamp}.sample-todo.example.com/cards`;
        const title = `카드 보드 ${stamp}`;

        await install(page, "link-board", "링크 보드");
        await install(page, "link-notes", "링크 노트");
        await page.goto("/drive");

        // 1. 붙여 넣으면 링크 파일이 서고, 열 수 있는 앱이 둘이라 선택하게 한다
        const file = await pasteLink(page, url, title);
        const choose = file.getByRole("group", { name: "앱 선택" });

        await expect(choose.getByRole("button", { name: "링크 보드" })).toBeVisible();
        await expect(choose.getByRole("button", { name: "링크 노트" })).toBeVisible();
        await expect(choose.getByRole("checkbox")).toBeChecked();
        await expect(file.getByRole("link", { name: "새 탭으로 열기" })).toHaveAttribute("href", url);
        await page.screenshot({ path: test.info().outputPath("choose.png") });

        // 2. 선택하면 그 앱의 화면이 { url } 로 서고, 화면이 그 링크를 카드로 보인다
        await choose.getByRole("button", { name: "링크 보드" }).click();
        await expect(viewOf(file).getByRole("listitem").filter({ hasText: url })).toBeVisible();
        await expect(file.getByRole("button", { name: "다른 앱으로 열기" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("opened.png") });

        // 3. 다시 열면 선택하지 않고 그 앱으로 열린다
        await page.reload();
        await page.getByRole("navigation", { name: "파일" }).getByRole("button", { name: `${title}.link` }).click();
        await expect(viewOf(file).getByRole("listitem").filter({ hasText: url })).toBeVisible();
        await expect(file.getByRole("group", { name: "앱 선택" })).toHaveCount(0);

        // 4. 「다른 앱으로 열기」는 다시 선택하게 한다
        await file.getByRole("button", { name: "다른 앱으로 열기" }).click();
        await expect(file.getByRole("group", { name: "앱 선택" }).getByRole("button", { name: "링크 노트" })).toBeVisible();
    });

    test("「항상 이 앱으로 열기」로 선택한 앱은 기본 앱에서 모아 보이고, 삭제하면 다음에 열 때 다시 선택하게 한다", async ({ page }) =>
    {
        const stamp = Date.now();
        const host = `defaults-${stamp}.sample-todo.example.com`;
        const title = `기본 앱 ${stamp}`;

        await install(page, "link-board", "링크 보드");
        await install(page, "link-notes", "링크 노트");
        await page.goto("/drive");

        // 1. 선택하면서 「항상 이 앱으로 열기」를 켠다
        const file = await pasteLink(page, `https://${host}/cards`, title);

        await file.getByRole("group", { name: "앱 선택" }).getByRole("button", { name: "링크 보드" }).click();
        await expect(viewOf(file).getByRole("listitem").filter({ hasText: host })).toBeVisible();

        // 2. 기본 앱 화면에 그 호스트의 줄이 서고, 어느 앱으로 여는지 적힌다
        await page.goto("/customize/defaults");

        const row = page.getByRole("list", { name: "기본 앱" }).getByRole("listitem").filter({ hasText: `${host} 링크` });

        await expect(row).toContainText("여는 앱: 링크 보드");
        await expect(row.getByText("지금은 쓸 수 없어요")).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("defaults.png") });

        // 3. 삭제하면 줄이 빠지고, 다시 열 때 선택하게 한다
        await row.getByRole("button", { name: `${host} 링크 기본 앱 삭제` }).click();
        await expect(row).toHaveCount(0);
        await page.goto("/drive");
        await page.getByRole("navigation", { name: "파일" }).getByRole("button", { name: `${title}.link` }).click();
        await expect(page.getByRole("region", { name: `${title}.link` }).getByRole("group", { name: "앱 선택" })).toBeVisible();
    });

    test("열 수 있는 앱이 없는 링크는 창 안의 패널에 열리고 「새 탭으로 열기」가 늘 함께 선다", async ({ page }) =>
    {
        const stamp = Date.now();
        const url = `https://example.org/os-playground-${stamp}`;

        await page.goto("/drive");

        const file = await pasteLink(page, url, `바깥 문서 ${stamp}`);
        const frame = file.locator(`iframe[title="바깥 문서 ${stamp} 미리 보기"]`);

        await expect(frame).toHaveAttribute("src", url);
        await expect(frame).toHaveAttribute("sandbox", /allow-scripts/);
        await expect(file.getByRole("link", { name: "새 탭으로 열기" })).toHaveAttribute("href", url);
        await expect(file.getByRole("group", { name: "앱 선택" })).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("panel.png") });
    });

    test("PDF 를 올리고 「앱으로 열기」로 열면 형식이 맞는 앱을 선택하게 하고, 그 앱의 화면이 서며, 앱에 넘긴 서명한 주소로 그 버전의 바이트를 받는다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `계약-${stamp}.pdf`;
        const pdf = readFileSync(join(__dirname, "fixtures", "preview.pdf"));
        const manifest = (await (await page.request.get(`${SAMPLE_APP_URL}/manifest.json`)).json()) as { readonly server: unknown; readonly opens: ReadonlyArray<{ readonly mediaTypes?: ReadonlyArray<string> }> };
        const installed = await page.request.post("/api/apps", {
            data: { manifest: { id: "pdf-board", name: "PDF 보드", server: manifest.server, permissions: ["drive.open"], opens: manifest.opens.filter((rule) => rule.mediaTypes !== undefined) }, granted: ["drive.open"] },
        });

        expect(installed.status()).toBe(201);

        await page.goto("/drive");
        await driveReady(page);
        await page.getByLabel("업로드할 파일").setInputFiles({ name, mimeType: "application/pdf", buffer: pdf });

        const file = page.getByRole("region", { name });

        // 1. 미리 보기가 먼저 서고, 「앱으로 열기」를 누르면 열 수 있는 앱을 선택하게 한다
        await expect(file.locator(`iframe[title="${name} 미리 보기"]`)).toHaveAttribute("data-state", "shown");
        expect((await page.request.post(`/api/drive/open?space=org&path=${encodeURIComponent(name)}`, { data: { ask: true } })).ok()).toBe(true);
        await file.getByRole("button", { name: "앱으로 열기" }).click();

        const choose = file.getByRole("group", { name: "앱 선택" });

        await expect(choose.getByRole("button", { name: "PDF 보드" }).first()).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("file-choose.png") });

        // 2. 선택하면 그 앱의 화면이 서고, 화면은 파일의 이름과 형식을 카드로 보인다
        await choose.getByRole("button", { name: "PDF 보드" }).first().click();
        await expect(viewOf(file).getByRole("listitem").filter({ hasText: `${name} · application/pdf · ${pdf.length}바이트 받음` })).toBeVisible();
        await expect(file.getByRole("link", { name: "새 탭으로 열기" })).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("file-opened.png") });

        // 3. 앱에 넘긴 서명한 주소는 쿠키 없이 그 버전의 바이트를 다운로드로 주고, 주소를 고치면 거절한다
        // ⚠ 선택하는 일은 Server Action 이라 브라우저가 창구를 호출하지 않는다. 같은 창구를 같은 선택으로 호출해 서명한 주소를 받는다
        const opened = (await (await page.request.post(`/api/drive/open?space=org&path=${encodeURIComponent(name)}`, { data: { appId: "pdf-board" } })).json()) as { readonly widget: { readonly input: { readonly url: string; readonly name: string; readonly mediaType: string } } };
        const signed = opened.widget.input.url;
        const received = await request.get(signed, { headers: { cookie: "" } });

        expect(received.status()).toBe(200);
        expect(received.headers()["content-disposition"]).toMatch(/^attachment;/);
        expect(received.headers()["x-content-type-options"]).toBe("nosniff");
        expect(Buffer.compare(await received.body(), pdf)).toBe(0);
        expect([...new URL(signed).searchParams.keys()]).toEqual(["token"]);
        expect(signed).not.toContain(encodeURIComponent(name));
        expect((await request.get(signed.replace(/token=[^&]*/, "token=abcdefghijklmnopqrstuvwxyz"))).status()).toBe(403);
        expect((await request.get(signed.replace(/token=[^&]*/, "token=abc"))).status()).toBe(403);
    });

    test("열 수 있는 앱이 없는 형식의 파일은 「앱으로 열기」를 눌러도 그렇다고 알리고 미리 보기를 지킨다", async ({ page }) =>
    {
        const name = `메모-${Date.now()}.md`;

        await page.goto("/drive");
        await driveReady(page);
        await page.getByLabel("업로드할 파일").setInputFiles({ name, mimeType: "text/markdown", buffer: Buffer.from("# 안녕") });

        const file = page.getByRole("region", { name });

        await file.getByRole("button", { name: "앱으로 열기" }).click();
        await expect(file.getByRole("note").filter({ hasText: "이 파일을 열 수 있는 앱이 없어요." })).toBeVisible();
        await file.getByRole("button", { name: "미리 보기" }).click();
        await expect(file.getByLabel("파일 내용")).toContainText("안녕");
    });

    test("http · https 가 아닌 주소는 링크로 두지 않는다", async ({ page }) =>
    {
        await page.goto("/drive");
        await driveReady(page);
        await page.getByRole("button", { name: "링크 붙여 넣기" }).click();

        const form = page.getByRole("form", { name: "링크 붙여 넣기" });

        await form.getByRole("textbox", { name: "주소" }).fill("javascript:alert(1)");
        await form.getByRole("button", { name: "저장하기" }).click();
        await expect(page.getByRole("alert").filter({ hasText: "http나 https로 시작하는 주소를 넣어 주세요." })).toBeVisible();
    });
});
