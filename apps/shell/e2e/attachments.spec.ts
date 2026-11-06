import { expect, test } from "@playwright/test";

import { ledTeam } from "./helpers";

/**
 * 붙이기(2026-11-06). 독립 스킬을 만들고 팀에 붙였다가 뗀다. 세션이 붙은 것만 싣는 배선은 아직 없어 이 시험은 싣기를 재지 않는다.
 */
test.describe("스킬 붙이기", () =>
{
    test("스킬을 만들어 팀의 「앱 · 스킬」에 붙이고 뗀다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `e2e-skill-${stamp}`;
        const { teamId } = await ledTeam(request, `붙이기 팀 ${stamp}`);

        await page.goto("/apps/skills");
        await page.getByRole("button", { name: "스킬 만들기" }).first().click();
        await page.getByLabel("이름").fill(name);
        await page.getByLabel("SKILL.md").fill(`---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n\n본문\n`);
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page.getByRole("heading", { name })).toBeVisible();
        await expect(page.getByText("지금 버전", { exact: true })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skill.png") });

        await page.goto("/apps/skills");
        await expect(page.getByRole("list", { name: "스킬" }).getByText(name)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skills.png") });

        await page.goto(`/teams/${teamId}/settings`);
        await page.getByRole("tab", { name: "앱 · 스킬" }).click();
        await expect(page.getByText("붙인 것이 없어요")).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("attached-empty.png") });

        await page.getByRole("button", { name: "붙이기" }).click();
        await page.getByRole("menuitem", { name }).click();

        const attached = page.getByRole("list", { name: "붙인 앱과 스킬" });

        await expect(attached.getByText(name)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("attached.png") });

        await page.getByRole("button", { name: `${name} 떼기` }).click();
        await expect(page.getByText("붙인 것이 없어요")).toBeVisible();
    });
});
