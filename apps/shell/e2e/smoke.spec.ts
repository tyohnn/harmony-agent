import { expect, test } from "@playwright/test";

import { composer, IDLE } from "./helpers";

/**
 * 스모크. 창이 뜨고 Slack 의 배치(맨 위 띠 · 조직 레일 · 아이콘 줄의 루트 메뉴 · 사이드바의 팀 · 채널 · DM)와 실물 앱과 같은 입력칸이
 * 서는지를 잰다. 조직 레일은 맨 위 띠의 단추와 ⌘⇧S 로 여닫고, 숨긴 것은 다시 열어도 남는다.
 */
test.describe("창", () =>
{
    test("뿌리 주소로 오면 새 세션 화면으로 가고, 조직 레일과 사이드바의 자리와 입력칸이 선다", async ({ page }) =>
    {
        await page.goto("/");

        await expect(page).toHaveURL(/\/sessions$/);

        const rail = page.getByRole("navigation", { name: "조직" });

        await expect(rail.getByRole("link", { name: /^Playground/ })).toHaveAttribute("aria-current", "true");
        await expect(rail.getByRole("button", { name: "조직 만들기" })).toBeEnabled();
        await expect(page.getByRole("link", { name: "새로 만들기" })).toBeVisible();
        await expect(page.getByRole("button", { name: /대화 찾기/ })).toBeVisible();
        await expect(page.getByRole("list", { name: "루트 메뉴" }).getByRole("link")).toHaveText(["에이전트", "팀", "앱", "스킬", "드라이브"]);

        for (const label of ["팀", "채널", "다이렉트 메시지"])
        {
            await expect(page.getByRole("list", { name: label, exact: true })).toBeAttached();
        }

        await expect(page.getByRole("link", { name: "예약됨" })).toHaveCount(0);
        await expect(composer(page)).toHaveAttribute("placeholder", IDLE);
        await expect(page.getByRole("button", { name: "모델과 노력" })).toHaveText(/Opus 5\.5\s*중간/);
        await expect(page.getByRole("button", { name: "권한 방식" })).toHaveText("자동");
    });

    test("조직 스위처는 맨 위 띠의 단추와 ⌘⇧S 로 여닫고, 숨긴 것은 다시 열어도 남으며, 숨겨도 조직 이름에서 조직을 고르고, 맨 위 띠의 검색칸은 검색 창을 띄운다", async ({ page }) =>
    {
        await page.goto("/sessions");

        const rail = page.getByRole("navigation", { name: "조직" });

        await expect(rail).toBeVisible();
        await page.getByRole("button", { name: "조직 스위처 숨기기" }).click();
        await expect(rail).toBeHidden();

        await page.reload();
        await expect(page.getByRole("button", { name: "조직 스위처 표시" })).toBeVisible();
        await expect(rail).toBeHidden();

        await page.getByRole("button", { name: "조직 고르기" }).click();
        await expect(page.getByRole("menuitem", { name: /Playground/ })).toBeVisible();
        await expect(page.getByRole("menuitem", { name: "조직 만들기" })).toBeVisible();
        await page.keyboard.press("Escape");

        await page.keyboard.press("ControlOrMeta+Shift+S");
        await expect(rail).toBeVisible();
        await expect(page.getByRole("button", { name: "조직 스위처 숨기기" })).toBeVisible();

        // ⚠ 서버가 구운 단추는 붙기 전에 누르면 아무 일도 없다. 붙을 때까지 다시 누른다
        await expect(async () =>
        {
            await page.getByRole("button", { name: /^Playground.* 검색/ }).click();
            await expect(page.getByRole("dialog").getByRole("combobox", { name: "검색" })).toBeVisible({ timeout: 1_000 });
        }).toPass();
    });

    test("예약됨의 옛 주소는 에이전트 › 배포로 간다", async ({ page }) =>
    {
        await page.goto("/scheduled");

        await expect(page).toHaveURL(/\/agents\/deployments$/);
        await expect(page.getByRole("heading", { name: "배포", exact: true })).toBeVisible();
    });

    test("모델 메뉴는 모델 넷과 노력 · 더 많은 모델을 보이고, 고른 것이 단추에 선다", async ({ page }) =>
    {
        await page.goto("/sessions");
        await page.getByRole("button", { name: "모델과 노력" }).click();

        for (const label of ["Opus 5.5", "Fable 5.1", "Sonnet 5.5", "Haiku 5.5", "노력", "더 많은 모델"])
        {
            await expect(page.getByRole("menuitem", { name: label })).toBeVisible();
        }

        await page.getByRole("menuitem", { name: "Haiku 5.5" }).click();
        await page.getByRole("button", { name: "모델과 노력" }).click();
        await page.getByRole("menuitem", { name: "노력" }).hover();
        await expect(page.getByText("노력을 높이면 더 꼼꼼히 답하지만")).toBeVisible();
        await page.getByRole("menuitem", { name: /^낮음/ }).click();

        await expect(page.getByRole("button", { name: "모델과 노력" })).toHaveText(/Haiku 5\.5\s*낮음/);
    });

    test("「누구에게」가 늦게 서도 입력칸은 그 자리에 있어서, 열어 둔 노력 메뉴가 닫히지 않는다", async ({ page }) =>
    {
        let release = (): void => undefined;
        const listed = new Promise<void>((resolve) =>
        {
            release = resolve;
        });

        // ⚠ 배포 목록을 붙잡아 두었다가 노력 메뉴를 연 뒤에 내준다. 장부에 배포가 없어도 「누구에게」가 서도록 배포 하나를 지어 준다
        await page.route("**/api/instances", async (route) =>
        {
            await listed;
            await route.fulfill({ json: [{ id: "late", name: "늦게 온 배포", agentId: "e2e", agentName: "e2e", version: 1, status: "active", model: "haiku-5.5" }] });
        });
        await page.goto("/sessions");

        const trigger = page.getByRole("button", { name: "모델과 노력" });

        await trigger.click();
        await page.getByRole("menuitem", { name: "노력" }).hover();
        await expect(page.getByText("노력을 높이면 더 꼼꼼히 답하지만")).toBeVisible();

        const before = await trigger.boundingBox();

        release();
        await expect(page.getByRole("combobox", { name: "누구에게" })).toBeVisible();
        expect(await trigger.boundingBox()).toEqual(before);
        await page.getByRole("menuitem", { name: /^낮음/ }).click();
        await expect(trigger).toHaveText(/낮음/);
    });

    test("「+」 메뉴는 파일 또는 사진 추가 · 슬래시 명령어 · 커넥터를 보이고, 「/」 를 적으면 슬래시 명령을 찾는다", async ({ page }) =>
    {
        await page.goto("/sessions");
        await page.getByRole("button", { name: "첨부와 도구" }).click();

        await expect(page.getByRole("menuitem", { name: /파일 또는 사진 추가/ })).toBeVisible();
        await expect(page.getByRole("menuitem", { name: /슬래시 명령어/ })).toBeVisible();
        await expect(page.getByRole("menuitem", { name: /커넥터/ })).toBeVisible();

        await page.keyboard.press("Escape");
        await composer(page).fill("/rev");
        await expect(page.getByRole("listbox", { name: "슬래시 명령" }).getByRole("option").first()).toContainText("review");
    });

    test("검색 창은 유형 탭 · 최근 항목 · 작업 · 열쇠 안내를 보이고, ← → 로 유형을 바꾸며, Tab 은 적던 글을 들고 새 세션으로 간다", async ({ page }) =>
    {
        await page.goto("/sessions");
        await page.getByRole("button", { name: /대화 찾기/ }).click();

        const dialog = page.getByRole("dialog");
        const tabs = dialog.getByRole("tablist", { name: "유형" });

        await expect(tabs.getByRole("tab")).toHaveText(["전체", "채팅", "프로젝트", "세션", "작업", "예약됨"]);
        await expect(dialog.getByText("새 세션", { exact: true })).toBeVisible();
        await expect(dialog.getByText("새 프로젝트", { exact: true })).toBeVisible();
        for (const hint of ["닫기 Esc", "유형 변경 ←→", "필터 /", "작업 ⌥↵", "작성 Tab"])
        {
            await expect(dialog.locator('[data-slot="search-keys"]')).toContainText(hint);
        }

        await page.keyboard.press("ArrowRight");
        await expect(tabs.getByRole("tab", { name: "채팅" })).toHaveAttribute("aria-selected", "true");
        await expect(dialog.getByText("새 세션", { exact: true })).toHaveCount(0);
        await page.keyboard.press("ArrowLeft");
        await expect(tabs.getByRole("tab", { name: "전체" })).toHaveAttribute("aria-selected", "true");

        await dialog.getByRole("combobox", { name: "검색" }).fill("검색에서 쓰던 말");
        await page.keyboard.press("Tab");

        await expect(dialog).toHaveCount(0);
        await expect(page).toHaveURL(/\/sessions$/);
        await expect(composer(page)).toHaveValue("검색에서 쓰던 말");
    });
});
