import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, NEIGHBOR, PLAYGROUND, SEED_PASSWORD } from "./auth";

/**
 * 에이전트 마켓플레이스(2026-11-23). 「동료」가 제 에이전트를 마켓플레이스에 게시하고, 심사자(e2e 의 명부 `OS_REVIEWERS` 에 적힌 「나」)가 「심사」 화면에서
 * 통과시키면 이웃 조직의 「이웃」이 탐색에서 찾아 그대로 고용한다. 올린 사람은 제 게시본을 심사하지 못해(보안 리뷰) 올린 사람과 심사자를 다른 사람으로 둔다.
 *
 * ⚠ 판정과 흐름의 규칙은 아래층이 잰다: 도메인의 `agent-market.test.ts` 「마켓플레이스 게시본은 심사를 통과해야 모든 조직에 선다」, 커널의 `agent-market.test.ts`
 *    「두 조직: 마켓 게시본은 다른 조직 사람도 그대로 고용하고, …」, 화면의 단추 · 배지 고르기는 `lib/agentMarket.test.ts`. 여기서는 두 조직의 브라우저가 ⋯ 메뉴 ·
 *    갈래 창 · 심사 화면 · 탐색 검색 · 고용 화면을 거쳐 이어지는 긴 흐름과, 다른 조직의 화면에 올린 사람의 이름이 실리지 않는지(렌더된 DOM 의 경계)를 잰다.
 * ⚠ 이웃은 제 브라우저 문맥으로 들어간다. 이름은 테스트마다 새로 지어 다른 스펙과 부딪히지 않는다.
 */
const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }],
    hooks: [],
    apps: [],
};

const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

const search = async (page: Page, name: string): Promise<void> =>
{
    await page.goto("/agents");
    await page.getByRole("textbox", { name: "에이전트 찾기" }).fill(name);
};

test.describe("에이전트 마켓플레이스", () =>
{
    test("두 조직: 동료가 마켓플레이스에 게시한 에이전트는 심사를 통과해야 이웃 조직의 탐색에 서고, 이웃은 그대로 고용하며 그 화면에 올린 사람의 이름은 없다", async ({ page, browser }) =>
    {
        // ⚠ 두 조직의 브라우저가 화면 여섯을 지나므로 한 테스트의 기본 시간보다 길다
        test.setTimeout(120_000);

        const name = `마켓 조사 ${crypto.randomUUID().slice(0, 8)}`;
        const colleague = await signedIn(browser, COLLEAGUE.email);
        const created = await colleague.request.post("/api/agents", { data: { ...BLANK, name, system: "처음 지침" } });

        expect(created.status()).toBe(201);

        const agentId = ((await created.json()) as { readonly id: string }).id;

        await colleague.goto(`/agents/${agentId}`);
        await colleague.getByRole("button", { name: "더 보기" }).click();
        await colleague.getByRole("menuitem", { name: "마켓플레이스에 게시하기" }).click();
        await colleague.getByRole("dialog").getByRole("group", { name: "분류 (하나 이상)" }).getByRole("button", { name: "리서치" }).click();
        await colleague.getByRole("dialog").getByRole("button", { name: "게시하기" }).click();
        await expect(colleague.getByText("마켓 심사 중", { exact: true })).toBeVisible();

        const neighbor = await signedIn(browser, NEIGHBOR.email);

        await search(neighbor, name);
        await expect(neighbor.getByText("맞는 에이전트가 없어요.")).toBeVisible();

        await page.goto("/apps/review");
        await page.locator(`[data-review-agent="${name}"]`).getByRole("button", { name: "통과시키기" }).click();
        await expect(page.locator(`[data-review-agent="${name}"]`)).toHaveCount(0);

        await search(neighbor, name);
        await neighbor.getByLabel(`${name} 고용하기`).click();
        await expect(neighbor).toHaveURL(/\/agents\/market\/[0-9a-f-]{36}$/);
        await expect(neighbor.getByRole("heading", { name: new RegExp(name) })).toContainText(PLAYGROUND.name);
        await expect(neighbor.locator("body")).not.toContainText(COLLEAGUE.name);
        await neighbor.getByRole("button", { name: "고용하기", exact: true }).click();
        await expect(neighbor).toHaveURL(/\/agents\/hired\/[0-9a-f-]{36}$/);
        await expect(neighbor.getByText(`마켓플레이스에서 고용했어요. 구성은 ${PLAYGROUND.name}만 고칠 수 있어요.`)).toBeVisible();

        await neighbor.context().close();
        await colleague.context().close();
    });
});
