import { expect, test } from "@playwright/test";

import { ledTeam } from "./helpers";

/**
 * 채널의 목적(2026-11-06). 없앤 캔버스의 역할을 맡는 짧은 문구다. 팀을 만들 때 적고 팀 설정에서 고치며, 프로젝트는 채널 ⋮ 메뉴의
 * 「프로젝트 설정」에서 고친다.
 */
test.describe("채널의 목적", () =>
{
    test("팀을 만들 때 적은 목적이 팀 정보 다이얼로그의 「정보」 탭에 서고 고쳐 저장하면 남으며, 프로젝트의 목적은 「프로젝트 설정」에서 고친다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const team = `목적 팀 ${stamp}`;
        const project = `목적 프로젝트 ${stamp}`;

        await page.goto("/sessions");
        await page.getByRole("button", { name: "팀 만들기" }).click();
        await page.getByRole("textbox", { name: "팀 이름" }).fill(team);
        await page.getByRole("textbox", { name: "목적 (선택)" }).fill("20대 캠퍼에게 가을 캠핑을 알려요");
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}$/);
        await expect(page.getByRole("tab")).toHaveText(["메시지", "계획", "메모리", "파일 및 링크"]);

        // 팀 정보 다이얼로그의 목적: 적은 그대로 서고, 고쳐 저장하면 다시 열어도 남는다
        await page.locator('[data-slot="channel-header"] [aria-haspopup="dialog"]').click();

        const purpose = page.getByRole("form", { name: "목적" });

        await expect(purpose.getByRole("textbox", { name: "목적" })).toHaveValue("20대 캠퍼에게 가을 캠핑을 알려요");
        await expect(purpose.getByRole("button", { name: "목적 저장" })).toBeDisabled();
        await purpose.getByRole("textbox", { name: "목적" }).fill("11월 첫 주까지 가을 캠핑 광고를 내요");
        // ⚠ 저장은 Server Action 이고 실행되는 동안에도 버튼이 꺼진다. 액션의 답을 기다린 뒤 다시 읽는다
        const savedTeam = page.waitForResponse((response) => response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined);

        await purpose.getByRole("button", { name: "목적 저장" }).click();
        await savedTeam;
        await expect(purpose.getByRole("button", { name: "목적 저장" })).toBeDisabled();
        // 다이얼로그는 주소(`?details=info`)에 있어 새로고침해도 열린 채로 서고, 서버가 저장한 목적을 읽어 넘긴다
        await expect(page).toHaveURL(/\?details=info$/);
        await page.reload();
        await expect(page.getByRole("form", { name: "목적" }).getByRole("textbox", { name: "목적" })).toHaveValue("11월 첫 주까지 가을 캠핑 광고를 내요");

        // 프로젝트 화면에서 팀장이 있는 팀과 함께 연 프로젝트의 목적을 「프로젝트 설정」에서 고친다
        const { teamId } = await ledTeam(request, `목적 연 팀 ${stamp}`);

        await page.goto("/projects");
        await page.getByRole("button", { name: "새 프로젝트" }).click();

        const creating = page.getByRole("dialog", { name: "새 프로젝트" });

        await creating.getByRole("combobox", { name: "팀", exact: true }).selectOption(teamId);
        await creating.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(project);
        await creating.getByRole("textbox", { name: "목적 (선택)" }).fill("행사 일정을 모아요");
        await creating.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        await page.getByRole("button", { name: "채널 메뉴" }).click();
        await page.getByRole("menuitem", { name: "프로젝트 설정" }).click();

        const dialog = page.getByRole("dialog", { name: "프로젝트 설정" });

        await expect(dialog.getByRole("textbox", { name: "목적" })).toHaveValue("행사 일정을 모아요");
        await dialog.getByRole("textbox", { name: "목적" }).fill("");

        const savedProject = page.waitForResponse((response) => response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined);

        await dialog.getByRole("button", { name: "목적 저장" }).click();
        await savedProject;
        await expect(dialog.getByRole("button", { name: "목적 저장" })).toBeDisabled();
        await dialog.getByRole("button", { name: "닫기" }).first().click();
        await expect(page).not.toHaveURL(/settings=1/);
        await page.getByRole("button", { name: "채널 메뉴" }).click();
        await page.getByRole("menuitem", { name: "프로젝트 설정" }).click();
        await expect(page.getByRole("dialog", { name: "프로젝트 설정" }).getByRole("textbox", { name: "목적" })).toHaveValue("");
    });
});
