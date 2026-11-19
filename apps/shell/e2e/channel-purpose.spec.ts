import { expect, test } from "@playwright/test";

/**
 * 채널의 목적(2026-11-06). 걷은 캔버스의 자리를 맡는 짧은 글이다. 팀을 만들 때 적고 팀 설정에서 고치며, 프로젝트는 프로젝트 화면
 * 오른쪽 「설정」 탭에서 고친다(2026-11-18).
 */
test.describe("채널의 목적", () =>
{
    test("팀을 만들 때 적은 목적이 팀 정보 창의 「정보」 탭에 서고 고쳐 저장하면 남으며, 프로젝트의 목적은 오른쪽 「설정」 탭에서 고치고 탭은 주소에 남는다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const team = `목적 팀 ${stamp}`;
        const project = `목적 프로젝트 ${stamp}`;

        // 사이드바에 팀 묶음이 없어(2026-11-17) 팀은 창구로 만든다
        const created = await (await request.post("/api/teams", { data: { name: team, purpose: "20대 캠퍼에게 가을 캠핑을 알려요" } })).json() as { readonly id: string };

        await page.goto(`/teams/${created.id}`);
        await expect(page.getByRole("tab")).toHaveText(["메시지", "계획", "메모리", "파일 및 링크"]);

        // 팀 정보 창의 목적: 적은 그대로 서고, 고쳐 저장하면 다시 열어도 남는다
        await page.locator('[data-slot="channel-header"] [aria-haspopup="dialog"]').click();

        const purpose = page.getByRole("form", { name: "목적" });

        await expect(purpose.getByRole("textbox", { name: "목적" })).toHaveValue("20대 캠퍼에게 가을 캠핑을 알려요");
        await expect(purpose.getByRole("button", { name: "목적 저장" })).toBeDisabled();
        await purpose.getByRole("textbox", { name: "목적" }).fill("11월 첫 주까지 가을 캠핑 광고를 내요");
        // ⚠ 저장은 Server Action 이고 실행되는 동안에도 단추가 꺼진다. 액션의 답을 기다린 뒤 다시 읽는다
        const savedTeam = page.waitForResponse((response) => response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined);

        await purpose.getByRole("button", { name: "목적 저장" }).click();
        await savedTeam;
        await expect(purpose.getByRole("button", { name: "목적 저장" })).toBeDisabled();
        // 창은 주소(`?details=info`)에 있어 새로고침해도 열린 채로 서고, 서버가 저장한 목적을 읽어 넘긴다
        await expect(page).toHaveURL(/\?details=info$/);
        await page.reload();
        await expect(page.getByRole("form", { name: "목적" }).getByRole("textbox", { name: "목적" })).toHaveValue("11월 첫 주까지 가을 캠핑 광고를 내요");

        // 프로젝트 화면에서 연 프로젝트의 목적을 오른쪽 「설정」 탭에서 고친다(만들 때 팀은 선택하지 않는다, 2026-11-17)
        await page.goto("/projects");
        await page.getByRole("button", { name: "새 프로젝트" }).click();

        const creating = page.getByRole("dialog", { name: "새 프로젝트" });

        await creating.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(project);
        await creating.getByRole("textbox", { name: "목적 (선택)" }).fill("행사 일정을 모아요");
        await creating.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        // ⚠ 화면이 깨어나기 전에 누르면 놓친다. 눌림이 설 때까지 다시 누른다
        const settingsTab = page.getByRole("toolbar", { name: "사이드 패널" }).getByRole("button", { name: "설정" });

        await expect(async () =>
        {
            await settingsTab.click();
            await expect(settingsTab).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
        }).toPass();
        await expect(page).toHaveURL(/\?tab=settings$/);

        const dialog = page.getByRole("region", { name: "설정" });

        await expect(dialog.getByRole("textbox", { name: "목적" })).toHaveValue("행사 일정을 모아요");
        await dialog.getByRole("textbox", { name: "목적" }).fill("");

        const savedProject = page.waitForResponse((response) => response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined);

        await dialog.getByRole("button", { name: "목적 저장" }).click();
        await savedProject;
        await expect(dialog.getByRole("button", { name: "목적 저장" })).toBeDisabled();
        // 다른 탭으로 옮기면 주소에서 걷히고, 새로고침해도 「설정」 탭은 주소로 열려 서버가 저장한 목적을 읽는다
        await page.getByRole("toolbar", { name: "사이드 패널" }).getByRole("button", { name: /^세션/ }).click();
        await expect(page).not.toHaveURL(/tab=settings/);
        await page.goto(`${new URL(page.url()).pathname}?tab=settings`);
        await expect(page.getByRole("region", { name: "설정" }).getByRole("textbox", { name: "목적" })).toHaveValue("");
    });
});
