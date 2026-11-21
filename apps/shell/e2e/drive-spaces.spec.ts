import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";
import { deploy, driveReady } from "./helpers";

/**
 * 드라이브의 에이전트 공간(2026-11-06). 「나」(소유자)와 「동료」(구성원)로 잰다. 다이렉트 메시지 공간은 DM 과 함께 걷었다(2026-11-17).
 *
 * - 드라이브 겹의 「에이전트 공간」 묶음에 내가 고용한 에이전트마다 그 공간이 선다.
 * - 에이전트 공간은 그 에이전트를 고용한 사람만 읽고 쓴다(2026-11-20). 동료에게는 묶음에도 서지 않고, 주소로 열어도 없는 공간이다(렌더된 화면과 창구 모두).
 * - 공간 맨 위의 `memory/` 는 「메모리」로 보인다.
 *
 * ⚠ 동료는 제 브라우저 문맥으로 들어간다. 다른 테스트가 쓰는 「나」의 상태를 바꾸지 않는다.
 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};


/** 지금 공간에 `memory/MEMORY.md` 를 그 글로 만든다 */
const writeIndex = async (page: Page, text: string): Promise<void> =>
{
    await driveReady(page);
    await page.getByRole("button", { name: "새 파일" }).first().click();
    await page.getByRole("textbox", { name: "경로" }).fill("memory/MEMORY.md");
    await page.getByRole("textbox", { name: "내용" }).fill(text);
    await page.getByRole("button", { name: "파일 만들기" }).click();
    await expect(page.getByRole("region", { name: "memory/MEMORY.md" }).getByLabel("파일 내용")).toHaveText(text);
};

test.describe("드라이브의 에이전트 공간", () =>
{
    test("에이전트 공간은 고용한 사람만 읽고 쓴다 — 동료에게는 묶음에도 서지 않고 주소로 열어도 없는 공간이다", async ({ page, browser }) =>
    {
        const stamp = Date.now();
        const name = `기록봇 ${stamp}`;
        const deploymentId = await deploy(page.request, name);

        // 1. 소유자: 드라이브 겹의 「에이전트 공간」에서 그 고용한 에이전트의 공간을 열고 핵심 메모리를 쓴다
        await page.goto("/drive");
        await page.getByRole("list", { name: "에이전트 공간", exact: true }).getByRole("link", { name }).click();
        await expect(page).toHaveURL(new RegExp(`/drive/agents/${deploymentId}$`));
        await writeIndex(page, `- 보고는 짧게 ${stamp}`);
        await expect(page.getByRole("navigation", { name: "파일" }).getByRole("button", { name: "메모리" })).toBeVisible();

        // 2. 동료: 남이 고용한 에이전트의 공간은 없는 공간이다. 이름도 글도 실리지 않는다
        const colleague = await signedIn(browser, COLLEAGUE.email);
        const space = encodeURIComponent(`agent:${deploymentId}`);

        await colleague.goto("/drive");
        await expect(colleague.getByRole("link", { name })).toHaveCount(0);
        await colleague.goto(`/drive/agents/${deploymentId}`);
        await expect(colleague.getByText("이 공간을 찾지 못했어요")).toBeVisible();
        await expect(colleague.getByText(name)).toHaveCount(0);
        await expect(colleague.getByText(`- 보고는 짧게 ${stamp}`)).toHaveCount(0);

        expect((await colleague.request.get(`/api/drive?space=${space}`)).status()).toBe(404);
        expect((await colleague.request.put(`/api/drive/file?space=${space}`, { data: { path: "memory/MEMORY.md", content: "덮기", baseVersion: 1 } })).status()).toBe(404);

        await colleague.context().close();
    });
});
