import { expect, test } from "@playwright/test";

import { composer, expectCurrentOrg, IDLE, openHarmony, openProjectWithTeam } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 스모크. 창이 뜨고 배치(아이콘 줄의 루트 메뉴 · 사이드바 머리의 조직 이름과 프로젝트 카드, 2026-11-17)와 실물 앱과 같은 입력칸이
 * 서는지를 잰다. 조직 선택는 `orgs.spec.ts` 가 잰다.
 */
test.describe("창", () =>
{
    test("뿌리 주소로 오면 마지막 프로젝트(프로젝트가 없으면 하모니와의 DM)로 가고, 사이드바 머리의 조직 이름 아래 프로젝트 카드만 서며 입력칸이 서고, 아이콘 줄의 「홈」이 다시 그리로 간다", async ({ page }) =>
    {
        // ⚠ 세션이 가장 최근에 움직인 프로젝트, 프로젝트가 없으면 하모니와의 DM 이다(`sessionsLanding`). DB 에 쌓인 것에 따라 셋 가운데 하나다
        const landed = /\/(projects\/[0-9a-f-]{36}|sessions(\/[0-9a-f-]{36})?)$/;

        await page.goto("/");

        await expect(page).toHaveURL(landed);

        await expectCurrentOrg(page, "Playground");
        await expect(page.getByRole("link", { name: "새로 만들기" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: "찾기", exact: true })).toBeVisible();
        await expect(page.getByRole("list", { name: "루트 메뉴" }).getByRole("link")).toHaveText(["에이전트", "드라이브", "앱", "사용자 지정"]);
        // 사이드바에는 프로젝트 카드만 선다. 다이렉트 메시지 · 팀 묶음은 걷었다(2026-11-17)
        await expect(page.getByRole("list", { name: "프로젝트", exact: true })).toBeAttached();
        await expect(page.getByRole("link", { name: "템플릿으로 새 프로젝트" })).toBeVisible();

        for (const label of ["팀", "다이렉트 메시지"])
        {
            await expect(page.getByRole("list", { name: label, exact: true })).toHaveCount(0);
        }

        await expect(page.getByRole("link", { name: "예약됨" })).toHaveCount(0);
        // ⚠ 하모니에게 첫 메시지를 보낼 화면이면 입력칸의 안내가 하모니를 멘션한다(2026-11-11)
        await expect(composer(page)).toHaveAttribute("placeholder", new RegExp(`^(${IDLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|하모니에게 말해 보세요)$`));
        await expect(page.getByRole("button", { name: "모델과 노력" })).toHaveText(/Opus 5\.5\s*중간/);
        await expect(page.getByRole("button", { name: "권한 방식" })).toHaveText("자동");

        await page.goto("/projects");
        await page.getByRole("link", { name: "홈", exact: true }).click();

        await expect(page).toHaveURL(landed);
        await expect(composer(page)).toBeVisible();
    });

    test("예약됨의 옛 주소는 에이전트 화면으로 간다", async ({ page }) =>
    {
        await page.goto("/scheduled");

        await expect(page).toHaveURL(/\/agents$/);
        await expect(page.getByRole("heading", { name: "에이전트", exact: true })).toBeVisible();
    });

    test("모델 메뉴는 모델 넷과 노력 · 더 많은 모델을 보이고, 선택한 것이 단추에 선다", async ({ page }) =>
    {
        await openHarmony(page);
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

    test("서버가 첫 메시지 화면을 다시 그려도 입력칸은 그 자리에 있어서, 열어 둔 노력 메뉴가 닫히지 않는다", async ({ page }) =>
    {
        // ⚠ 배포 목록 · 받는 이는 서버가 읽어 넘기므로 늦게 오지 않는다. 대신 열어 둔 채로 셸의 신호가 서버를 다시 그리게 해도(`router.refresh()`) 입력칸이 서 있는지 본다
        const name = `다시 그리기 ${crypto.randomUUID().slice(0, 8)}`;

        await openHarmony(page);

        const trigger = page.getByRole("button", { name: "모델과 노력" });

        await trigger.click();
        await page.getByRole("menuitem", { name: "노력" }).hover();
        await expect(page.getByText("노력을 높이면 더 꼼꼼히 답하지만")).toBeVisible();

        const before = await trigger.boundingBox();

        // 새 프로젝트가 사이드바에 카드로 서면 셸이 서버를 다시 그린 것이다(2026-11-17, 사이드바에는 프로젝트만 선다)
        await openProjectWithTeam(page.request, { name });
        await expect(page.getByRole("list", { name: "프로젝트", exact: true }).getByRole("link", { name: new RegExp(name) })).toBeVisible();
        await expect(page.getByRole("combobox", { name: "누구에게" })).toHaveCount(0);
        expect(await trigger.boundingBox()).toEqual(before);
        await page.getByRole("menuitem", { name: /^낮음/ }).click();
        await expect(trigger).toHaveText(/낮음/);
    });

    test("하모니와의 DM 의 「+」 메뉴는 파일 또는 사진 추가 · 커넥터 · 스킬을 보이고, 설치한 앱이 켜진 채로 서며, 스위치를 눌러도 메뉴가 열려 있고 다시 열면 끈 채로 선다", async ({ page, request }) =>
    {
        // ⚠ 실행마다 새 번호의 앱을 설치한다. 붙이지 않아도 DM 의 후보에 켜진 채로 선다(2026-11-11)
        const suffix = crypto.randomUUID().slice(0, 8);
        const name = `켜기 ${suffix}`;

        expect((await request.post("/api/apps", { data: { id: `toggle-${suffix}`, name, server: { url: `${SAMPLE_APP_URL}/mcp` }, permissions: [] } })).status()).toBe(201);

        const openConnectors = async (): Promise<void> =>
        {
            await page.getByRole("button", { name: "첨부와 도구" }).click();
            await page.getByRole("menuitem", { name: /^커넥터/ }).click();
            await expect(page.getByRole("menuitem", { name: /커넥터 둘러보기/ })).toBeVisible();
        };

        await openHarmony(page);
        await page.getByRole("button", { name: "첨부와 도구" }).click();
        await expect(page.getByRole("menuitem", { name: /파일 또는 사진 추가/ })).toBeVisible();
        await expect(page.getByRole("menuitem", { name: /^스킬/ })).toBeVisible();
        await page.keyboard.press("Escape");

        await openConnectors();

        const toggle = page.getByRole("switch", { name });

        await expect(toggle).toBeChecked();
        await page.getByRole("menuitem", { name }).click();
        await expect(toggle).not.toBeChecked();
        await expect(page.getByRole("menuitem", { name: /커넥터 둘러보기/ })).toBeVisible();

        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await openConnectors();
        await expect(page.getByRole("switch", { name })).not.toBeChecked();
    });

    test("검색 창은 유형 탭 · 최근 항목 · 작업 · 키 안내를 보이고, ← → 로 유형을 바꾸며, Tab 은 적던 글을 들고 하모니에게 첫 메시지를 보낼 화면으로 간다", async ({ page }) =>
    {
        await openHarmony(page);
        await page.getByRole("button", { name: "찾기", exact: true }).click();

        const dialog = page.getByRole("dialog");
        const tabs = dialog.getByRole("tablist", { name: "유형" });

        await expect(tabs.getByRole("tab")).toHaveText(["전체", "채팅", "프로젝트", "세션", "작업", "예약됨"]);
        await expect(dialog.getByText("하모니에게 말하기", { exact: true })).toBeVisible();
        await expect(dialog.getByText("새 프로젝트", { exact: true })).toBeVisible();
        for (const hint of ["닫기 Esc", "유형 변경 ←→", "필터 /", "작업 ⌥↵", "작성 Tab"])
        {
            await expect(dialog.locator('[data-slot="search-keys"]')).toContainText(hint);
        }

        await page.keyboard.press("ArrowRight");
        await expect(tabs.getByRole("tab", { name: "채팅" })).toHaveAttribute("aria-selected", "true");
        await expect(dialog.getByText("하모니에게 말하기", { exact: true })).toHaveCount(0);
        await page.keyboard.press("ArrowLeft");
        await expect(tabs.getByRole("tab", { name: "전체" })).toHaveAttribute("aria-selected", "true");

        await dialog.getByRole("combobox", { name: "검색" }).fill("검색에서 쓰던 말");
        await page.keyboard.press("Tab");

        await expect(dialog).toHaveCount(0);
        await expect(page).toHaveURL(/\/sessions(\?instance=[0-9a-f-]{36})?$/);
        await expect(composer(page)).toHaveValue("검색에서 쓰던 말");
    });
});
