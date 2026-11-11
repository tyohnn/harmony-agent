import { expect, test } from "@playwright/test";

import { composer, expectCurrentOrg, IDLE } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 스모크. 창이 뜨고 Slack 의 배치(맨 위 띠 · 아이콘 줄의 루트 메뉴 · 사이드바 머리의 조직 이름과 팀 · 채널 · DM)와 실물 앱과 같은 입력칸이
 * 서는지를 잰다. 조직 고르기는 `orgs.spec.ts` 가 잰다.
 */
test.describe("창", () =>
{
    test("뿌리 주소로 오면 하모니와의 DM 으로 가고, 사이드바 머리의 조직 이름과 사이드바의 자리와 입력칸이 서며, 「다이렉트 메시지」 묶음 맨 위의 하모니를 누르면 하모니와의 DM 이 열린다", async ({ page }) =>
    {
        // ⚠ 하모니와의 DM 세션이 있으면 그 세션, 없으면 하모니에게 첫 말을 보낼 화면이다(`sessionsLanding`). 시드의 장부에 따라 둘 가운데 하나다.
        //    뿌리 주소에서 온 첫 말 화면은 주소에 받는 이를 적지 않고, 사이드바의 줄은 `?instance=` 로 간다
        const landed = /\/sessions(\/[0-9a-f-]{36})?$/;
        const harmonyDm = /\/sessions(\/[0-9a-f-]{36}|\?instance=[0-9a-f-]{36})$/;
        // ⚠ 다른 e2e 가 「하모니」라는 이름의 배포를 세우므로 이름이 아니라 얼굴 자리로 찾는다
        const harmony = page.locator('[data-slot="home-layer"] a:has([data-slot="harmony-face"])');

        await page.goto("/");

        await expect(page).toHaveURL(landed);

        await expectCurrentOrg(page, "Playground");
        await expect(harmony).toHaveCount(1);
        await expect(harmony).toHaveAccessibleName("하모니");
        await expect(page.getByRole("link", { name: "새로 만들기" })).toHaveCount(0);
        await expect(page.getByRole("list", { name: "다이렉트 메시지", exact: true }).locator('li:first-child [data-slot="harmony-face"]')).toHaveCount(1);
        await expect(page.getByRole("button", { name: /대화 찾기/ })).toBeVisible();
        await expect(page.getByRole("list", { name: "루트 메뉴" }).getByRole("link")).toHaveText(["에이전트", "사용자 지정", "앱", "드라이브"]);

        for (const label of ["팀", "프로젝트", "다이렉트 메시지"])
        {
            await expect(page.getByRole("list", { name: label, exact: true })).toBeAttached();
        }

        await expect(page.getByRole("link", { name: "예약됨" })).toHaveCount(0);
        // ⚠ 하모니에게 첫 말을 보낼 화면이면 입력칸의 안내가 하모니를 부른다(2026-11-11)
        await expect(composer(page)).toHaveAttribute("placeholder", new RegExp(`^(${IDLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|하모니에게 말해 보세요)$`));
        await expect(page.getByRole("button", { name: "모델과 노력" })).toHaveText(/Opus 5\.5\s*중간/);
        await expect(page.getByRole("button", { name: "권한 방식" })).toHaveText("자동");

        await page.goto("/projects");
        await harmony.click();

        await expect(page).toHaveURL(harmonyDm);
        await expect(composer(page)).toBeVisible();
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

    test("받는 이의 목록이 늦게 와도 입력칸은 그 자리에 있어서, 열어 둔 노력 메뉴가 닫히지 않는다", async ({ page }) =>
    {
        let release = (): void => undefined;
        const listed = new Promise<void>((resolve) =>
        {
            release = resolve;
        });

        // ⚠ 배포 목록을 붙잡아 두었다가 노력 메뉴를 연 뒤에 내준다. 장부에 배포가 없어도 받는 이가 정해지도록 배포 하나를 지어 준다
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
        await expect(page.locator('[data-slot="first-message"]')).toHaveAttribute("data-recipient", "late");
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

        await page.goto("/sessions");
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

    test("검색 창은 유형 탭 · 최근 항목 · 작업 · 열쇠 안내를 보이고, ← → 로 유형을 바꾸며, Tab 은 적던 글을 들고 하모니에게 첫 말을 보낼 화면으로 간다", async ({ page }) =>
    {
        await page.goto("/sessions");
        await page.getByRole("button", { name: /대화 찾기/ }).click();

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
