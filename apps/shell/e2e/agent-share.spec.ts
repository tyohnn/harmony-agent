import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";

/**
 * 에이전트의 조직 공유(2026-11-23). 「나」가 내 에이전트를 조직에 공유하고, 같은 조직의 「동료」가 탐색의 「우리 조직」에서 고용한 뒤,
 * 「나」가 새 버전을 공유하면 동료의 고용한 에이전트에 「새 버전」이 서고 「업데이트」로 옮겨 간다.
 *
 * ⚠ 판정과 흐름의 규칙은 아래층이 잰다: 도메인의 `agent-listing.test.ts`, 커널의 `agent-listings.test.ts` 「새 버전을 게시하면 그 게시본으로 고용한 에이전트에
 *    새 버전 알림이 서고, 업데이트해야 옮겨 간다」, 화면의 단추 고르기는 `lib/agentShare.test.ts`. 여기서는 두 사람의 브라우저가 ⋯ 메뉴 · 탐색 칩 · 고용 화면 ·
 *    상세의 배지를 거쳐 이어지는 긴 흐름만 잰다.
 * ⚠ 동료는 제 브라우저 문맥으로 들어간다. 이름은 테스트마다 새로 지어 다른 스펙과 부딪히지 않는다.
 */
const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }],
    hooks: [],
};

const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

const shareFromMenu = async (page: Page, agentId: string, item: string): Promise<void> =>
{
    await page.goto(`/agents/${agentId}`);
    await page.getByRole("button", { name: "더 보기" }).click();
    await page.getByRole("menuitem", { name: item }).click();
};

test.describe("에이전트의 조직 공유", () =>
{
    test("두 사람: 내가 조직에 공유한 에이전트를 동료가 우리 조직에서 고용하고, 새 버전을 공유하면 동료가 업데이트해서 옮겨 간다", async ({ page, browser }) =>
    {
        // ⚠ 두 사람의 브라우저가 화면 여섯을 지나므로 한 테스트의 기본 시간보다 길다
        test.setTimeout(120_000);

        const name = `공유 조사 ${crypto.randomUUID().slice(0, 8)}`;
        const created = await page.request.post("/api/agents", { data: { ...BLANK, name, system: "처음 지침" } });

        expect(created.status()).toBe(201);

        const agentId = ((await created.json()) as { readonly id: string }).id;

        await shareFromMenu(page, agentId, "조직에 공유");
        await expect(page.getByText("조직에 공유 중 · v1")).toBeVisible();

        const colleague = await signedIn(browser, COLLEAGUE.email);

        await colleague.goto("/agents");
        await colleague.getByRole("group", { name: "분류" }).getByRole("button", { name: "우리 조직" }).click();
        await colleague.getByLabel(`${name} 고용하기`).click();
        await expect(colleague).toHaveURL(/\/agents\/shared\/[0-9a-f-]{36}$/);
        await expect(colleague.getByRole("heading", { name })).toBeVisible();
        await colleague.getByRole("button", { name: "고용하기", exact: true }).click();
        await expect(colleague).toHaveURL(/\/agents\/hired\/[0-9a-f-]{36}$/);
        await expect(colleague.getByText("다른 사람이 공유한 에이전트예요. 구성은 공유한 사람만 고칠 수 있어요.")).toBeVisible();
        await expect(colleague.getByRole("button", { name: "업데이트" })).toHaveCount(0);

        // 원본을 고치고 새 버전을 공유한다
        expect((await page.request.patch(`/api/agents/${agentId}`, { data: { config: { ...BLANK, name, system: "새 지침" }, version: 1 } })).ok()).toBe(true);
        await shareFromMenu(page, agentId, "새 버전 공유");
        await expect(page.getByText("조직에 공유 중 · v2")).toBeVisible();

        await colleague.reload();
        await expect(colleague.getByRole("button", { name: "업데이트" })).toBeVisible();
        await colleague.getByRole("button", { name: "업데이트" }).click();
        await expect(colleague.getByRole("button", { name: "업데이트" })).toHaveCount(0);
        await expect(colleague.getByText("v2", { exact: true })).toBeVisible();

        await colleague.context().close();
    });
});
