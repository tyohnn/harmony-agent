import { expect, test } from "@playwright/test";

import { ME } from "./auth";
import { composer, README } from "./helpers";

/**
 * 프로젝트 채널. 팀 없이 연 프로젝트에는 에이전트 진행 담당이 없어 코디네이터 v0(배포 없는 세션)가 아무도 부르지 않은 말을 스레드로 받는다.
 *
 * ⚠ 팀과 함께 연 프로젝트 · 멘션 · 파일 및 링크는 `teams.spec.ts` 가 잰다.
 */
test.describe("프로젝트 채널", () =>
{
    test("팀 없이 연 프로젝트는 공개 채널로 서고 연 사람이 구성원이며, 남긴 말은 코디네이터가 그 메시지 아래 스레드로 받으며, 스레드 칸에서 승인하면 답글이 선다", async ({ page }) =>
    {
        const name = `프로젝트 ${Date.now()}`;

        await page.goto("/projects");
        await page.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(name);
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="channel-header"]').getByRole("heading", { name })).toBeVisible();
        await expect(page.getByRole("list", { name: "채널", exact: true }).getByRole("link", { name })).toBeVisible();

        await composer(page).fill(README);
        await composer(page).press("Enter");

        const message = page.getByRole("article", { name: `${ME.name} 님의 메시지` }).filter({ hasText: README });
        const thread = page.getByRole("region", { name: "스레드" });

        await expect(message).toBeVisible();
        await expect(thread.getByRole("button", { name: /진행 담당/ })).toBeVisible();
        await expect(message.getByRole("button", { name: "스레드 보기" })).toContainText("진행 담당 답하는 중");

        await thread.getByRole("button", { name: "허용", exact: true }).click();
        await expect(thread.getByText("의 오타를 고쳤습니다", { exact: false })).toBeVisible();
        await expect(message.getByRole("button", { name: /답글 1개/ })).toBeVisible({ timeout: 15_000 });
        await expect(message.getByLabel("반응")).toContainText("✅");
    });
});
