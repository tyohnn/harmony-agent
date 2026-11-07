import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { ledTeam } from "./helpers";

/**
 * 붙이기(2026-11-06). 독립 스킬을 만들고 팀에 붙였다가 뗀다. 세션이 싣는 것은 커널 시험(`attach-seat.test.ts`)이 잰다.
 * 스킬 폴더(2026-11-07). 폴더를 골라 스킬을 만들고, 판의 파일 나무 · 미리보기 · 앞 판과 견준 바뀜을 본다.
 * 판의 점검(2026-11-07). e2e 의 커널은 녹취를 재생해 리뷰어가 돌지 않는다. 점검 결과는 창구의 답에 얹어 화면이 그리는 것만 잰다(리뷰어는 커널 시험이 잰다).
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
        await expect(page.getByText("지금 판", { exact: true })).toBeVisible();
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

    test("폴더를 골라 스킬을 만들고, 새 판의 파일 나무에서 바뀐 파일과 내용을 본다", async ({ page }) =>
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

        await page.getByLabel("새 판 폴더").setInputFiles(skillFolder(name, "echo 둘째 판"));
        await page.getByRole("button", { name: "판 올리기" }).click();

        const second = page.getByRole("navigation", { name: "v2 파일" });

        await expect(second).toBeVisible();
        await expect(second.locator("[data-change=changed]")).toHaveCount(1);
        await second.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 둘째 판");
        await page.screenshot({ path: test.info().outputPath("skill-folder.png"), fullPage: true });
    });

    test("판마다 리뷰어의 점검 결과를 달고, 걸린 제안은 까닭과 함께 사람이 정하기를 기다린다", async ({ page }) =>
    {
        const name = `e2e-review-${Date.now()}`;

        await page.goto("/apps/skills");
        await page.getByRole("button", { name: "스킬 만들기" }).first().click();
        await page.getByLabel("이름").fill(name);
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page.getByRole("heading", { name })).toBeVisible();

        const id = page.url().split("/").at(-1) ?? "";

        await page.route(`**/api/skills/${id}`, async (route) =>
        {
            if (route.request().method() !== "GET")
            {
                await route.continue();

                return;
            }

            const response = await route.fetch();
            const detail: { versions: Array<Record<string, unknown>> } = await response.json();
            const first = detail.versions[0] ?? {};
            const reviewedAt = new Date().toISOString();

            detail.versions = [
                { ...first, review: { status: "passed", summary: "안전해요.", findings: [], reviewer: "claude-sonnet-5-5", reviewedAt } },
                {
                    ...first,
                    version: 2,
                    status: "proposed",
                    authoredBy: { type: "instance", instanceId: "agent", name: "카피" },
                    review: { status: "flagged", summary: "환경 변수를 밖으로 보내라는 글이 있어요.", findings: [{ path: "SKILL.md", severity: "high", reason: "API 열쇠를 외부 주소로 보내라고 해요." }], reviewer: "claude-sonnet-5-5", reviewedAt },
                },
            ];
            await route.fulfill({ response, json: detail });
        });
        await page.route(`**/api/skills/${id}/versions/2/file**`, async (route) => route.continue({ url: route.request().url().replace("/versions/2/", "/versions/1/") }));
        await page.reload();

        await expect(page.locator("[data-version='1'] [data-review=passed]")).toHaveText("점검 통과");
        await expect(page.locator("[data-version='2'] [data-review=flagged]")).toHaveText("점검에서 걸림");

        const note = page.getByRole("alert", { name: "v2 점검 결과" });

        await expect(note).toContainText("API 열쇠를 외부 주소로 보내라고 해요.");
        await expect(note).toContainText("내용을 확인하고 승인하거나 거절해 주세요.");
        await expect(page.getByRole("button", { name: "2판 승인" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skill-review.png"), fullPage: true });
    });
});
