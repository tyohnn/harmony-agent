import { expect, test } from "@playwright/test";

import { NEIGHBOR, SEED_PASSWORD } from "./auth";

/**
 * 독립 스킬의 스토어 게시(2026-11-10). 조직 소유자가 스킬을 올리면 심사 대기에 서고, 심사자(개발에서는 소유자)가 게시하면 다른 조직의 탐색에 서며,
 * 그 조직의 소유자가 「추가」하면 그 조직의 독립 스킬로 복사된다. 「나」(김지수)는 Playground 와 이웃 조직 모두의 구성원이라
 * 조직 쿠키를 새 문맥에 두지 않고, 이웃(박민준)의 문맥으로 추가를 잰다.
 */
test("스킬을 올려 심사자가 게시하면 이웃 조직이 탐색에서 열어 추가한다", async ({ page, browser }) =>
{
    const name = `store-skill-${Date.now().toString(36)}`;
    const body = `---\nname: ${name}\ndescription: 주간 보고를 쓴다\n---\n\n# 주간 보고\n`;
    const made = await page.request.post("/api/skills", { data: { name, content: body } });

    expect(made.status()).toBe(201);

    const skill = (await made.json()) as { id: string };
    const published = await page.request.post(`/api/skills/${skill.id}/publish`, { data: { categories: ["글쓰기", "없는 것"] } });

    expect(published.status()).toBe(201);
    expect((await page.request.post(`/api/skills/${skill.id}/publish`, { data: {} })).status()).toBe(409);

    // 심사 대기에 서고, 게시하기 전에는 탐색에 서지 않는다
    await page.goto("/customize/skills");
    await expect(page.getByRole("list", { name: "심사 대기 목록" }).locator(`[data-review-skill="${name}"]`)).toBeVisible();
    await page.goto("/customize/skills?view=store");
    await expect(page.getByRole("list", { name: "새 Skills 목록" }).locator(`[data-store-skill="${name}"]`)).toHaveCount(0);

    await page.goto("/customize/skills");
    await page.locator(`[data-review-skill="${name}"]`).getByRole("button", { name: "게시" }).click();
    await expect(page.locator(`[data-review-skill="${name}"]`)).toHaveCount(0);

    const neighbor = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();

    expect((await neighbor.request.post("/api/auth/login", { data: { email: NEIGHBOR.email, password: SEED_PASSWORD } })).status()).toBe(200);

    // 이웃 조직의 탐색에 카드로 서고, 카드를 열어 「추가」하면 그 조직의 스킬 상세로 간다
    await neighbor.goto("/customize/skills?view=store");
    await neighbor.getByRole("link", { name, exact: true }).first().click();
    await expect(neighbor).toHaveURL(/\/customize\/skills\/store\//);
    await expect(neighbor.getByRole("heading", { name })).toBeVisible();
    await neighbor.getByRole("button", { name: "추가", exact: true }).click();
    await expect(neighbor).toHaveURL(/\/customize\/skills\/(?!store)[0-9a-f-]{36}$/);
    await expect(neighbor.getByRole("heading", { name })).toBeVisible();

    // 추가한 뒤의 상세는 「추가됨」이다
    await neighbor.goto("/customize/skills?view=store");
    await neighbor.getByRole("link", { name, exact: true }).first().click();
    await expect(neighbor.getByText("추가됨")).toBeVisible();
});
