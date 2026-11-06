import { expect, test } from "@playwright/test";

/**
 * 환경(13단계 가운데 샌드박스 없이 하는 몫). 환경을 만들고, 그 환경으로 배포를 고용하고, 배포 카드에서 환경과 컴퓨터가 뜬 설정을 보고,
 * 환경을 고친 뒤 옛 설정이라는 알림을 본다. 배포의 세션을 열면 곁칸의 환경 줄이 컴퓨터를 띄운 설정을 적는다. 실물 모델은 부르지 않는다(세션은
 * 녹취 없는 말로 열려 곧 멈춘다).
 *
 * ⚠ 이름에 시각을 붙인다. 장부는 e2e 실행마다 쌓이므로 다른 테스트 · 지난 실행의 환경과 섞이지 않게 한다.
 */
test.describe("환경", () =>
{
    test("환경을 만들고 그 환경으로 배포를 고용하면 배포 카드에 환경과 뜬 설정이 서고, 환경을 고치면 옛 설정이라고 알린 뒤 다시 띄우면 사라진다", async ({ page }) =>
    {
        const stamp = Date.now();
        const environment = `분석 환경 ${stamp}`;
        const deployment = `분석 배포 ${stamp}`;

        await page.goto("/agents/environments/new");
        await expect(page.getByRole("radio", { name: "제한", exact: true })).toHaveAttribute("aria-checked", "true");
        await page.getByRole("textbox", { name: "환경 이름" }).fill(environment);
        await page.getByRole("textbox", { name: "허용 호스트" }).fill("api.example.com");
        await page.getByRole("textbox", { name: "pip 패키지" }).fill("pandas");
        await page.getByRole("button", { name: "환경 만들기" }).click();
        await expect(page.getByRole("region", { name: "네트워크" }).getByRole("alert")).toHaveText("패키지를 설치하려면 네트워크에서 패키지 관리자를 허용해 주세요.");

        await page.getByRole("textbox", { name: "pip 패키지" }).fill("");
        await page.getByRole("button", { name: "환경 만들기" }).click();
        await expect(page).toHaveURL(/\/agents\/environments\/[0-9a-f-]{36}$/);

        const environmentPath = new URL(page.url()).pathname;

        await expect(page.getByRole("list", { name: "허용 호스트" })).toHaveText("api.example.com");

        await page.goto("/agents/new");
        await page.getByRole("button", { name: "빈 에이전트에서 시작하세요" }).click();
        await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);

        const agentPath = new URL(page.url()).pathname;

        await page.goto(`${agentPath}/deploy`);
        await page.getByRole("textbox", { name: "배포 이름" }).fill(deployment);
        await page.getByRole("combobox", { name: "환경" }).selectOption({ label: environment });
        await page.getByRole("button", { name: "배포 만들기" }).click();
        await expect(page).toHaveURL(new RegExp(`${agentPath}$`));
        await page.getByRole("tab", { name: "배포" }).click();

        const computer = page.getByRole("list", { name: "배포" }).getByRole("listitem").filter({ hasText: deployment }).getByRole("group", { name: "컴퓨터" });

        await expect(computer.getByRole("link", { name: environment })).toBeVisible();
        await expect(computer.getByLabel("뜬 설정")).toContainText("제한 · 호스트 1개");
        await expect(computer).toContainText("실행 중");
        await expect(computer.getByText("환경의 설정이 바뀌었어요")).toHaveCount(0);

        await computer.getByRole("link", { name: environment }).click();
        await expect(page).toHaveURL(new RegExp(`${environmentPath}$`));
        await expect(page.getByRole("list", { name: "이 환경을 쓰는 배포" })).toContainText(deployment);

        await page.getByRole("button", { name: "고치기" }).click();
        await expect(page).toHaveURL(new RegExp(`${environmentPath}/edit$`));
        await expect(page.getByRole("textbox", { name: "환경 이름" })).toHaveValue(environment);
        await page.getByRole("checkbox", { name: "패키지 관리자 허용" }).click();
        await expect(page.getByRole("checkbox", { name: "패키지 관리자 허용" })).toBeChecked();
        await page.getByRole("button", { name: "저장하기" }).click();
        await expect(page).toHaveURL(new RegExp(`${environmentPath}$`));
        await expect(page.getByRole("region", { name: "네트워크" })).toContainText("제한 · 호스트 1개 · 패키지 관리자");

        await page.goto(agentPath);
        await page.getByRole("tab", { name: "배포" }).click();
        await expect(computer.getByText("환경의 설정이 바뀌었어요")).toBeVisible();
        await expect(computer).toContainText("바뀐 곳: 네트워크.");
        await expect(computer.getByLabel("뜬 설정")).not.toContainText("패키지 관리자");

        await computer.getByRole("button", { name: "새 설정으로 다시 띄우기" }).click();
        await expect(computer.getByText("환경의 설정이 바뀌었어요")).toHaveCount(0);
        await expect(computer.getByLabel("뜬 설정")).toContainText("제한 · 호스트 1개 · 패키지 관리자");
    });

    test("배포의 세션을 열면 곁칸의 환경 줄에 환경의 이름과 컴퓨터를 띄운 때가 서고, 새 설정으로 다시 띄우면 그 세션에 그 뒤 다른 설정으로 다시 띄웠다고 알린다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `곁칸 환경 ${stamp}`;
        const draft = (vcpus: number) => ({
            name,
            config: { type: "cloud", networking: { type: "unrestricted" } },
            computer: { resources: { vcpus }, app_credentials: { type: "all" } },
        });
        const environment = (await (await request.post("/api/environments", { data: draft(2) })).json()) as { readonly id: string };
        const agent = (await (await request.post("/api/agents", {
            data: { name: `곁칸 비서 ${stamp}`, model: { id: "claude-opus-5-5" }, tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }], mcp_servers: [], skills: [], hooks: [] },
        })).json()) as { readonly id: string };
        const deployment = (await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name: `곁칸 배포 ${stamp}`, initialMessage: `녹취 없는 말 ${stamp}`, environmentId: environment.id } })).json()) as { readonly id: string };
        const started = (await (await request.post(`/api/deployments/${deployment.id}/run`)).json()) as { readonly id: string };
        const rail = page.getByRole("region", { name: "세션 정보" });
        const computer = rail.locator("[data-slot=session-computer]");

        await page.goto(`/sessions/${started.id}`);
        await expect(rail.getByRole("link", { name })).toHaveAttribute("href", `/agents/environments/${environment.id}`);
        await expect(computer).toHaveText(/에 띄운 설정$/);

        const before = await computer.textContent();

        expect((await request.patch(`/api/environments/${environment.id}`, { data: draft(4) })).status()).toBe(200);
        expect((await request.post(`/api/deployments/${deployment.id}/computer`, { data: { action: "restart" } })).status()).toBe(200);

        await page.reload();
        await expect(computer).toContainText("그 뒤 다른 설정으로 컴퓨터를 다시 띄웠어요.");
        await expect(computer).toContainText(before ?? "");
    });

    test("목록 맨 위 프리셋 넷에서 영상 프리셋을 복사하면 프리셋으로 채운 양식이 열리고, 저장하면 조직의 환경이 되며 프리셋은 그대로다", async ({ page }) =>
    {
        const environment = `영상 환경 ${Date.now()}`;

        await page.goto("/agents/environments");

        const presets = page.getByRole("region", { name: "프리셋" });

        await expect(presets.getByRole("listitem")).toHaveCount(4);
        await expect(presets.getByRole("listitem").filter({ hasText: "영상" })).toContainText("vCPU 8 · 메모리 16GB");
        await page.screenshot({ path: "test-results/environment-presets.png", fullPage: true });
        await presets.getByRole("button", { name: "영상 프리셋 복사해서 만들기" }).click();
        await expect(page).toHaveURL(/\/agents\/environments\/new\?preset=video$/);
        await expect(page.getByRole("textbox", { name: "환경 이름" })).toHaveValue("영상");
        await expect(page.getByRole("combobox", { name: "vCPU" })).toHaveValue("8");
        await expect(page.getByRole("textbox", { name: "apt 패키지" })).toHaveValue(/ffmpeg/);
        await expect(page.getByText("에이전트에 이 스킬을 함께 붙이면 좋아요: remotion")).toBeVisible();
        await page.getByRole("textbox", { name: "환경 이름" }).fill(environment);
        await page.getByRole("button", { name: "환경 만들기" }).click();
        await expect(page).toHaveURL(/\/agents\/environments\/[0-9a-f-]{36}$/);
        await page.goto("/agents/environments");
        await expect(page.getByRole("table", { name: "환경" })).toContainText(environment);
        await expect(presets.getByRole("listitem")).toHaveCount(4);
    });

    test("기본 환경은 목록에 늘 서고 보관하거나 지우는 메뉴가 없으며, 쓰는 배포가 없는 환경은 보관한 뒤 지울 수 있다", async ({ page }) =>
    {
        const stamp = Date.now();
        const environment = `잠깐 쓸 환경 ${stamp}`;

        await page.goto("/agents/environments");
        await expect(page.getByRole("table", { name: "환경" }).getByRole("row").filter({ hasText: "기본" }).first()).toBeVisible();

        await page.goto("/agents/environments/new");
        await page.getByRole("textbox", { name: "환경 이름" }).fill(environment);
        await page.getByRole("button", { name: "환경 만들기" }).click();
        await expect(page).toHaveURL(/\/agents\/environments\/[0-9a-f-]{36}$/);

        await page.getByRole("button", { name: "더 보기" }).click();
        await page.getByRole("menuitem", { name: "보관하기" }).click();
        await page.getByRole("button", { name: "보관하기" }).click();
        await expect(page.getByText("보관됨", { exact: true })).toBeVisible();
        await expect(page.getByRole("link", { name: "고치기" })).toHaveCount(0);

        await page.getByRole("button", { name: "더 보기" }).click();
        await page.getByRole("menuitem", { name: "지우기" }).click();
        await page.getByRole("button", { name: "지우기" }).click();
        await expect(page).toHaveURL(/\/agents\/environments$/);
        await expect(page.getByRole("table", { name: "환경" })).not.toContainText(environment);
    });
});
