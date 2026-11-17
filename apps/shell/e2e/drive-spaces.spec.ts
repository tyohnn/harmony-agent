import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";
import { deploy, driveReady } from "./helpers";

/**
 * 드라이브의 에이전트 공간과 다이렉트 메시지 공간(2026-11-06). 「나」(소유자)와 「동료」(구성원)로 잰다.
 *
 * - 드라이브 겹의 「에이전트 공간」 패키지에 배포마다 그 공간이, 「다이렉트 메시지」 패키지에 배포마다 나와 그 배포의 공간이 선다.
 * - 에이전트 공간은 조직의 누구나 읽고 쓰는 것은 소유자뿐이다. 동료에게는 만들기 단추가 없고 읽기 전용이라고 알린다.
 * - 다이렉트 메시지 공간은 그 사람만 본다. 소유자도 남의 DM 공간 번호로 호출하면 없는 공간(404)으로 답한다.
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

const userIdOf = async (page: Page): Promise<string> => ((await (await page.request.get("/api/me")).json()) as { user: { id: string } }).user.id;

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

test.describe("드라이브의 에이전트 · DM 공간", () =>
{
    test("에이전트 공간은 누구나 읽고 소유자만 쓰며, 다이렉트 메시지 공간은 그 사람만 보고 남의 DM 번호로 호출하면 없는 공간이다", async ({ page, browser }) =>
    {
        const stamp = Date.now();
        const name = `기록봇 ${stamp}`;
        const deploymentId = await deploy(page.request, name);

        // 1. 소유자: 드라이브 겹의 「에이전트 공간」에서 그 배포의 공간을 열고 핵심 메모리를 쓴다
        await page.goto("/drive");
        await page.getByRole("list", { name: "에이전트 공간", exact: true }).getByRole("link", { name }).click();
        await expect(page).toHaveURL(new RegExp(`/drive/agents/${deploymentId}$`));
        await writeIndex(page, `- 보고는 짧게 ${stamp}`);
        await expect(page.getByRole("navigation", { name: "파일" }).getByRole("button", { name: "메모리" })).toBeVisible();

        // 2. 소유자: 「다이렉트 메시지」에서 나와 그 배포의 공간을 열고 나만 볼 메모리를 쓴다
        await page.getByRole("list", { name: "다이렉트 메시지", exact: true }).getByRole("link", { name }).click();
        await expect(page).toHaveURL(new RegExp(`/drive/agents/${deploymentId}/dm$`));
        await expect(page.getByRole("heading", { name: `${name} · 다이렉트 메시지`, exact: true })).toBeVisible();
        await writeIndex(page, `- 나만 보는 메모 ${stamp}`);

        // 3. 동료: 에이전트 공간은 읽기만 하고, 제 DM 공간에는 소유자의 메모가 없다
        const colleague = await signedIn(browser, COLLEAGUE.email);

        await colleague.goto(`/drive/agents/${deploymentId}`);
        await expect(colleague.getByText("조직 소유자만 파일을 업로드하고 만들 수 있어요.")).toBeVisible();
        await colleague.getByRole("navigation", { name: "파일" }).getByRole("button", { name: "메모리" }).click();
        await colleague.getByRole("button", { name: "MEMORY.md" }).click();
        await expect(colleague.getByRole("region", { name: "memory/MEMORY.md" }).getByLabel("파일 내용")).toHaveText(`- 보고는 짧게 ${stamp}`);
        await expect(colleague.getByRole("button", { name: "새 파일" })).toHaveCount(0);
        await expect(colleague.getByRole("button", { name: "고치기" })).toHaveCount(0);

        await colleague.goto(`/drive/agents/${deploymentId}/dm`);
        await expect(colleague.getByText("아직 파일이 없어요")).toBeVisible();

        // 4. 남의 DM 공간 번호로 호출하면 소유자도 동료도 없는 공간으로 답한다
        const mine = await userIdOf(page);
        const theirs = await userIdOf(colleague);
        const dm = (userId: string): string => `/api/drive?space=${encodeURIComponent(`dm:${deploymentId}:${userId}`)}`;

        expect((await colleague.request.get(dm(mine))).status()).toBe(404);
        expect((await colleague.request.get(`/api/drive/file?space=${encodeURIComponent(`dm:${deploymentId}:${mine}`)}&path=memory%2FMEMORY.md`)).status()).toBe(404);
        expect((await page.request.get(dm(theirs))).status()).toBe(404);
        expect((await page.request.get(dm(mine))).status()).toBe(200);
        expect((await colleague.request.put(`/api/drive/file?space=${encodeURIComponent(`agent:${deploymentId}`)}`, { data: { path: "memory/MEMORY.md", content: "덮기", baseVersion: 1 } })).status()).toBe(403);

        await colleague.context().close();
    });
});
