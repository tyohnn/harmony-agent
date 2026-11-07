import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { ledTeam } from "./helpers";

/**
 * 붙이기(2026-11-06). 독립 스킬을 만들고 팀에 붙였다가 뗀다. 세션이 싣는 것은 커널 시험(`attach-seat.test.ts`)이 잰다.
 * 스킬 폴더(2026-11-07). 폴더를 골라 스킬을 만들고, 판의 파일 나무 · 미리보기 · 앞 판과 견준 바뀜을 본다.
 */
const skillFolder = (name: string, script: string): string =>
{
    const root = join(mkdtempSync(join(tmpdir(), "e2e-skill-")), name);

    mkdirSync(join(root, "scripts"), { recursive: true });
    writeFileSync(join(root, "SKILL.md"), `---\nname: ${name}\ndescription: 폴더로 올린 스킬\n---\n\nscripts/run.sh 를 돌린다\n`);
    writeFileSync(join(root, "scripts", "run.sh"), script);
    writeFileSync(join(root, ".DS_Store"), "x");

    return root;
};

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

    test("폴더를 골라 스킬을 만들고, 새 버전의 파일 나무에서 바뀐 파일과 내용을 본다", async ({ page }) =>
    {
        const name = `e2e-folder-${Date.now()}`;

        await page.goto("/apps/skills");
        await page.getByRole("button", { name: "스킬 만들기" }).first().click();
        await page.getByLabel("이름").fill(name);
        await page.getByLabel("스킬 폴더").setInputFiles(skillFolder(name, "echo 첫 판"));
        await expect(page.getByText("파일 2개 · ")).toBeVisible();
        await expect(page.getByText("숨김 파일 1개는 빼고 올려요.")).toBeVisible();
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page.getByRole("heading", { name })).toBeVisible();

        const first = page.getByRole("navigation", { name: "v1 파일" });

        await first.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 첫 판");

        await page.getByLabel("새 버전 폴더").setInputFiles(skillFolder(name, "echo 둘째 판"));
        await page.getByRole("button", { name: "버전 올리기" }).click();

        const second = page.getByRole("navigation", { name: "v2 파일" });

        await expect(second).toBeVisible();
        await expect(second.locator("[data-change=changed]")).toHaveCount(1);
        await second.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 둘째 판");
        await page.screenshot({ path: test.info().outputPath("skill-folder.png"), fullPage: true });
    });
});
