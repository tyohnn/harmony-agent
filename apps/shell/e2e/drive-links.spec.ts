import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { SAMPLE_APP_URL } from "./ports";

/**
 * 드라이브의 링크(2026-11-06, `docs/decisions/2026-11-06-드라이브의-링크는-앱의-화면으로-열고-앱이-없으면-창-안에서-연다.md`). 사람이 공용 공간에 링크를
 * 붙여 넣으면, 그 주소를 열 수 있는 앱이 여럿일 때 처음에 고르게 하고 고른 앱의 화면(대화 안의 앱 화면과 같은 샌드박스 프록시)으로 열며, 다음에는 고르지
 * 않고 연다. 열 수 있는 앱이 없는 링크는 창 안의 패널(샌드박스 iframe)과 「새 탭으로 열기」로 연다.
 *
 * ⚠ 본보기 앱의 매니페스트(`/manifest.json`)를 번호만 바꿔 둘로 설치한다. 공유 앱 `sample-todo` 의 동의를 바꾸지 않으려는 것이다.
 * ⚠ 기억은 사람 × 호스트라 실행마다 쌓인다. 링크의 호스트에 실행의 표지를 넣어 첫 열기가 늘 고르기가 되게 한다.
 */
const install = async (page: Page, id: string, name: string): Promise<void> =>
{
    const manifest = (await (await page.request.get(`${SAMPLE_APP_URL}/manifest.json`)).json()) as Record<string, unknown>;
    const installed = await page.request.post("/api/apps", { data: { manifest: { id, name, server: manifest.server, permissions: ["drive.open"], opens: manifest.opens }, granted: ["drive.open"] } });

    expect(installed.status()).toBe(201);
};

const pasteLink = async (page: Page, url: string, title?: string): Promise<Locator> =>
{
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
    test("링크를 붙여 넣으면 열 앱을 처음에 고르고 그 앱의 화면으로 열리며, 다음에는 고르지 않고 열린다", async ({ page }) =>
    {
        const stamp = Date.now();
        const url = `https://board-${stamp}.sample-todo.example.com/cards`;
        const title = `카드 보드 ${stamp}`;

        await install(page, "link-board", "링크 보드");
        await install(page, "link-notes", "링크 노트");
        await page.goto("/drive");

        // 1. 붙여 넣으면 링크 파일이 서고, 열 수 있는 앱이 둘이라 고르게 한다
        const file = await pasteLink(page, url, title);
        const choose = file.getByRole("group", { name: "앱 고르기" });

        await expect(choose.getByRole("button", { name: "링크 보드" })).toBeVisible();
        await expect(choose.getByRole("button", { name: "링크 노트" })).toBeVisible();
        await expect(choose.getByRole("checkbox")).toBeChecked();
        await expect(file.getByRole("link", { name: "새 탭으로 열기" })).toHaveAttribute("href", url);
        await page.screenshot({ path: test.info().outputPath("choose.png") });

        // 2. 고르면 그 앱의 화면이 { url } 로 서고, 화면이 그 링크를 카드로 보인다
        await choose.getByRole("button", { name: "링크 보드" }).click();
        await expect(viewOf(file).getByRole("listitem").filter({ hasText: url })).toBeVisible();
        await expect(file.getByRole("button", { name: "다른 앱으로 열기" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("opened.png") });

        // 3. 다시 열면 고르지 않고 그 앱으로 열린다
        await page.reload();
        await page.getByRole("navigation", { name: "파일" }).getByRole("button", { name: `${title}.link` }).click();
        await expect(viewOf(file).getByRole("listitem").filter({ hasText: url })).toBeVisible();
        await expect(file.getByRole("group", { name: "앱 고르기" })).toHaveCount(0);

        // 4. 「다른 앱으로 열기」는 다시 고르게 한다
        await file.getByRole("button", { name: "다른 앱으로 열기" }).click();
        await expect(file.getByRole("group", { name: "앱 고르기" }).getByRole("button", { name: "링크 노트" })).toBeVisible();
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
        await expect(file.getByRole("group", { name: "앱 고르기" })).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("panel.png") });
    });

    test("http · https 가 아닌 주소는 링크로 두지 않는다", async ({ page }) =>
    {
        await page.goto("/drive");
        await page.getByRole("button", { name: "링크 붙여 넣기" }).click();

        const form = page.getByRole("form", { name: "링크 붙여 넣기" });

        await form.getByRole("textbox", { name: "주소" }).fill("javascript:alert(1)");
        await form.getByRole("button", { name: "저장하기" }).click();
        await expect(page.getByRole("alert").filter({ hasText: "http나 https로 시작하는 주소를 넣어 주세요." })).toBeVisible();
    });
});
