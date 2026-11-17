import { expect, test, type Page } from "@playwright/test";

import { approveUntilIdle, README } from "./helpers";

/**
 * 에이전트(정의)와 배포(인스턴스). Console 의 에이전트 화면을 따른 만들기 · 상세 · 구성 · 배포를 테스트한다.
 *
 * ⚠ 기억이 배포마다 따로 쌓이는지는 커널 테스트(`packages/kernel/src/instances.test.ts`)가 확인한다. 녹화 재생은 파일을 쓰지 않는다.
 */
const fromBlank = async (page: Page): Promise<string> =>
{
    await page.goto("/agents/new");
    await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
    await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);

    return new URL(page.url()).pathname;
};

const rename = async (page: Page, name: string): Promise<void> =>
{
    await page.getByRole("region", { name: "일반" }).getByRole("textbox").first().fill(name);
    await page.getByRole("button", { name: "새 버전으로 저장" }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "새 버전으로 저장했어요" })).toBeVisible();
};

test.describe("에이전트", () =>
{
    test("다이렉트 메시지의 「+」로 템플릿을 배포하면 그 배포와의 DM 이 사이드바에 서고, 아이콘 줄의 에이전트는 사이드바를 맨 위 겹으로 둔 채 탐색 화면을 열며, 만들기의 템플릿으로 만들면 그 도구 권한으로 상세가 열린다", async ({ page }) =>
    {
        const direct = `리뷰 비서 ${Date.now()}`;

        await page.goto("/sessions");
        await page.getByRole("button", { name: "DM 만들기" }).click();

        const deploy = page.getByRole("dialog", { name: "에이전트 배포하기" });

        await deploy.getByRole("combobox", { name: "배포할 에이전트" }).fill("리뷰");
        await page.getByRole("option", { name: "코드 리뷰어 템플릿" }).click();
        await expect(deploy.getByRole("textbox", { name: "배포 이름" })).toHaveValue("코드 리뷰어");
        await deploy.getByRole("textbox", { name: "배포 이름" }).fill(direct);
        await expect(deploy.getByRole("combobox", { name: "환경" })).toHaveValue("기본");
        await deploy.getByRole("button", { name: "배포하고 DM 열기" }).click();
        await expect(page).toHaveURL(/\/sessions\?instance=[0-9a-f-]{36}$/);
        await expect(page.getByRole("list", { name: "다이렉트 메시지" })).toContainText(direct);

        await page.getByRole("list", { name: "루트 메뉴" }).getByRole("link", { name: "에이전트", exact: true }).click();
        await expect(page).toHaveURL(/\/agents$/);
        await expect(page.getByRole("list", { name: "에이전트 메뉴" })).toHaveCount(0);
        await expect(page.locator('[data-slot="drill-layer"]')).toHaveCount(0);
        await expect(page.getByRole("group", { name: "분류" }).getByRole("button")).toHaveText(["전체", "우리 조직", "개발", "문서", "운영", "리서치"]);
        await expect(page.getByRole("list", { name: "추천" }).getByRole("listitem")).toHaveCount(4);
        await page.getByRole("button", { name: "만들기", exact: true }).click();

        await expect(page.getByRole("heading", { name: "어떤 에이전트를 만들까요?" })).toBeVisible();
        await expect(page.getByRole("textbox", { name: "에이전트 설명" })).toBeVisible();
        await page.getByRole("list", { name: "템플릿" }).getByRole("button", { name: /코드 리뷰어/ }).click();

        await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);
        await expect(page.getByRole("tab")).toHaveText(["구성", "세션", "배포", "관찰 가능성"]);
        await expect(page.getByRole("radiogroup", { name: "read 권한" }).getByRole("radio", { name: "항상 허용" })).toHaveAttribute("aria-checked", "true");
        await expect(page.getByRole("radiogroup", { name: "write 권한" }).getByRole("radio", { name: "끄기" })).toHaveAttribute("aria-checked", "true");
        await expect(page.getByRole("radiogroup", { name: "bash 권한" }).getByRole("radio", { name: "항상 묻기" })).toHaveAttribute("aria-checked", "true");
    });

    test("구성을 고치면 저장 줄이 서고 저장하면 새 버전이 쌓이며, 지난 버전은 읽기만 하고 원본은 Managed Agents 의 모양이다", async ({ page }) =>
    {
        await fromBlank(page);

        // ⚠ 빈 에이전트는 웹 도구 둘까지 자동으로 켠다(사람이 정했다, 2026-11-06)
        for (const tool of ["web_fetch", "web_search"])
        {
            await expect(page.getByRole("radiogroup", { name: `${tool} 권한` }).getByRole("radio", { name: "자동" })).toHaveAttribute("aria-checked", "true");
        }

        await page.getByRole("radiogroup", { name: "bash 권한" }).getByRole("radio", { name: "항상 묻기" }).click();
        await page.getByRole("button", { name: "MCP 서버 추가" }).click();
        await page.getByRole("option", { name: /주소 직접 넣기/ }).click();
        await page.getByRole("textbox", { name: "MCP 서버 이름" }).fill("linear");
        await page.getByRole("textbox", { name: "MCP 서버 주소" }).fill("https://mcp.linear.app/mcp");
        await page.getByRole("button", { name: "추가", exact: true }).click();
        await expect(page.getByRole("button", { name: "linear 도구 권한" })).toHaveText(/항상 묻기/);
        await page.getByRole("region", { name: "멀티에이전트" }).getByText("Workflows").click();

        await expect(page.locator('[data-slot="save-bar"]')).toBeVisible();
        await page.getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(page.getByRole("dialog").filter({ hasText: "새 버전으로 저장했어요 · v2" })).toBeVisible();
        await expect(page.locator('[data-slot="save-bar"]')).toHaveCount(0);

        await page.getByRole("button", { name: "원본" }).click();
        const raw = page.getByRole("textbox", { name: "agent v2.json" });

        await expect(raw).toHaveValue(/agent_toolset_20260401/);
        await expect(raw).toHaveValue(/multiagent_20261001/);
        await expect(raw).toHaveValue(/mcp_toolset/);

        // 원본을 고친다: 틀린 내용은 이유를 보이고 초안을 바꾸지 않으며, 맞는 내용은 초안으로 흘러 저장 줄이 선다
        const valid = await raw.inputValue();

        await raw.fill("{ 이름: ");
        await expect(page.getByRole("alert").filter({ hasText: "JSON" })).toBeVisible();
        await expect(page.locator('[data-slot="save-bar"]')).toHaveCount(0);
        await raw.fill(valid.replace(/"name": "[^"]*"/, '"name": "원본에서 수정"'));
        await expect(page.getByRole("alert").filter({ hasText: "JSON" })).toHaveCount(0);
        await expect(page.locator('[data-slot="save-bar"]')).toBeVisible();
        await page.getByRole("button", { name: "되실행하기" }).click();

        await page.getByRole("button", { name: "렌더링됨" }).click();
        await page.getByRole("combobox", { name: "버전" }).selectOption("1");
        await expect(page.getByRole("status").filter({ hasText: "지난 버전(v1)을 보고 있어요" })).toBeVisible();
        await expect(page.getByRole("radiogroup", { name: "bash 권한" }).getByRole("radio", { name: "자동" })).toHaveAttribute("aria-checked", "true");
    });

    test("같은 에이전트를 둘 배포하면 홈이 따로 서고, 「지금 실행」은 초기 메시지로 그 배포의 세션을 연다", async ({ page }) =>
    {
        const stamp = Date.now();
        const path = await fromBlank(page);

        await rename(page, `정리 ${stamp}`);

        for (const [name, message] of [[`하나 ${stamp}`, README], [`둘 ${stamp}`, ""]] as const)
        {
            await page.goto(`${path}/deploy`);
            await expect(page.getByRole("heading", { name: "배포 만들기" })).toBeVisible();
            await expect(page.getByRole("combobox", { name: "에이전트", exact: true })).toHaveValue(`정리 ${stamp}`);
            await page.getByRole("textbox", { name: "배포 이름" }).fill(name);
            await page.getByRole("textbox", { name: "초기 메시지" }).fill(message);
            await page.getByRole("button", { name: "배포 만들기" }).click();
            await expect(page).toHaveURL(new RegExp(`${path}$`));
        }

        await page.getByRole("tab", { name: "배포" }).click();

        const deployments = page.getByRole("list", { name: "배포" }).getByRole("listitem");

        await expect(deployments).toHaveCount(2);
        expect(new Set(await deployments.locator(".font-mono").allTextContents()).size).toBe(2);

        await deployments.filter({ hasText: `둘 ${stamp}` }).getByRole("link", { name: `둘 ${stamp}` }).click();
        await expect(page).toHaveURL(/\/agents\/deployments\/[0-9a-f-]{36}$/);
        await expect(page.getByRole("button", { name: "지금 실행" })).toBeDisabled();
        await page.goBack();
        await page.getByRole("tab", { name: "배포" }).click();

        await deployments.filter({ hasText: `하나 ${stamp}` }).getByRole("link", { name: `하나 ${stamp}` }).click();
        await page.getByRole("button", { name: "지금 실행" }).click();
        await expect(page.getByText("실행을 시작했어요")).toBeVisible();
        // 「지금 실행」은 실행 기록 탭(주소의 `?tab=runs`)으로 옮기고, 서버가 그 탭의 실행 기록을 읽어 그린다
        await expect(page).toHaveURL(/\/agents\/deployments\/[0-9a-f-]{36}\?tab=runs$/);
        await page.getByRole("table", { name: "실행 기록" }).locator("tbody tr").first().getByRole("link", { name: /^sesn_/ }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="session-header"]')).toContainText(`하나 ${stamp} · v2`);
        await approveUntilIdle(page);

        await page.goto(path);
        await page.getByRole("button", { name: "세션 시작" }).click();
        await expect(page.getByRole("menuitem", { name: `둘 ${stamp}` })).toBeVisible();
        await page.keyboard.press("Escape");
        await page.getByRole("tab", { name: "세션" }).click();
        const sessionRows = page.getByRole("table", { name: "세션" });

        await expect(sessionRows).toContainText(`하나 ${stamp}`);
        await expect(sessionRows).toContainText("v2");
    });
});
