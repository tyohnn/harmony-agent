import { expect, test } from "@playwright/test";

import { debugMode } from "./helpers";

/**
 * 환경(13단계 가운데 샌드박스 없이 하는 몫). 환경은 표로 모아 보지 않고 선택기와 대화 상자로 만들고 고친다(2026-11-11). 에이전트 고용하기의
 * 선택기에서 환경을 만들어 그 환경으로 에이전트를 고용하고, 고용한 에이전트 카드에서 환경과 컴퓨터가 실행된 설정을 보고, 편집으로 고친 뒤 옛 설정이라는 알림을 본다. 고용한 에이전트의 세션을 열면 사이드 패널의 환경 줄이 컴퓨터를 띄운 설정을 적는다. 실물 모델은 호출하지 않는다(세션은
 * 녹화 없는 말로 열려 곧 멈춘다).
 *
 * ⚠ 이름에 시각을 붙인다. DB 는 e2e 실행마다 쌓이므로 다른 테스트 · 지난 실행의 환경과 섞이지 않게 한다.
 */
test.describe("환경", () =>
{
    test("고용하기의 환경 선택기에서 새 환경을 만들면 곧장 선택되고, 그 고용한 에이전트의 카드에서 편집으로 환경을 고치면 옛 설정이라고 알린 뒤 다시 띄우면 사라진다", async ({ page }) =>
    {
        const stamp = Date.now();
        const environment = `분석 환경 ${stamp}`;
        const deployment = `분석 고용한 에이전트 ${stamp}`;

        await page.goto("/agents/new");
        await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
        await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);

        const agentPath = new URL(page.url()).pathname;

        await page.goto(`${agentPath}/hire`);
        await page.getByRole("textbox", { name: "고용한 에이전트 이름" }).fill(deployment);
        await expect(page.getByRole("combobox", { name: "환경" })).toHaveValue("기본");
        await page.getByRole("combobox", { name: "환경" }).click();
        await page.getByRole("button", { name: "새 환경 추가" }).click();

        const dialog = page.getByRole("dialog", { name: "새 환경" });

        await expect(dialog.getByRole("radio", { name: "제한", exact: true })).toHaveAttribute("aria-checked", "true");
        await dialog.getByRole("textbox", { name: "환경 이름" }).fill(environment);
        await dialog.getByRole("textbox", { name: "허용 호스트" }).fill("api.example.com");
        await dialog.getByRole("textbox", { name: "pip 패키지" }).fill("pandas");
        await dialog.getByRole("button", { name: "환경 만들기" }).click();
        await expect(dialog.getByRole("region", { name: "네트워크", exact: true }).getByRole("alert")).toHaveText("패키지를 설치하려면 네트워크에서 패키지 관리자를 허용해 주세요.");

        await dialog.getByRole("textbox", { name: "pip 패키지" }).fill("");
        // 비밀은 쓰기만 한다. 넣은 값은 저장한 뒤 화면 어디에도 다시 보이지 않는다(값이 창구의 답에 없는 것은 커널의 environment-secrets.test.ts 가 잰다)
        await dialog.getByRole("button", { name: "환경 변수 추가" }).click();
        await dialog.getByRole("textbox", { name: "환경 변수 이름 1" }).fill("MY_API_KEY");
        await dialog.getByLabel("환경 변수 값 1").fill(`sk-e2e-${stamp}`);
        await dialog.getByRole("button", { name: "네트워크 시크릿 추가" }).click();
        await dialog.getByRole("textbox", { name: "네트워크 시크릿 호스트 1" }).fill("api.example.com");
        await dialog.getByLabel("네트워크 시크릿 값 1").fill(`Bearer tok-e2e-${stamp}`);
        await dialog.getByRole("button", { name: "환경 만들기" }).click();
        await expect(dialog).toHaveCount(0);
        await expect(page.getByRole("combobox", { name: "환경" })).toHaveValue(environment);

        // 고쳐 열면 저장한 값이 서고 비밀의 값은 다시 보이지 않는다. 「편집」은 줄을 호버하면 그 줄 오른쪽에 선다
        await page.getByRole("combobox", { name: "환경" }).click();
        await page.getByRole("option", { name: new RegExp(environment) }).hover();
        await page.getByRole("button", { name: `${environment} 편집` }).click();

        const editor = page.getByRole("dialog", { name: "환경 편집" });

        await expect(editor.getByRole("textbox", { name: "허용 호스트" })).toHaveValue("api.example.com");
        await expect(editor.getByRole("textbox", { name: "환경 변수 이름 1" })).toHaveValue("MY_API_KEY");
        await expect(editor.getByLabel("환경 변수 값 1")).toHaveValue("");
        await expect(editor.getByLabel("네트워크 시크릿 값 1")).toHaveAttribute("placeholder", "저장한 값을 그대로 둬요");
        expect(await page.content()).not.toContain(`e2e-${stamp}`);
        await editor.getByRole("button", { name: "닫기" }).first().click();

        await page.getByRole("button", { name: "고용하기", exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`${agentPath}$`));
        await page.getByRole("tab", { name: "고용한 에이전트" }).click();

        await page.getByRole("list", { name: "고용한 에이전트" }).getByRole("listitem").filter({ hasText: deployment }).getByRole("link", { name: deployment }).click();
        await expect(page).toHaveURL(/\/agents\/hired\/[0-9a-f-]{36}$/);

        const computer = page.getByRole("group", { name: "컴퓨터" });

        await expect(computer.getByRole("combobox", { name: "고용한 에이전트의 환경" })).toHaveValue(environment);
        await expect(computer.getByLabel("실행된 설정")).toContainText("제한 · 호스트 1개");
        await expect(computer).toContainText("실행 중");
        await expect(computer.getByText("환경의 설정이 바뀌었어요")).toHaveCount(0);

        await computer.getByRole("combobox", { name: "고용한 에이전트의 환경" }).click();
        await page.getByRole("option", { name: new RegExp(environment) }).hover();
        await page.getByRole("button", { name: `${environment} 편집` }).click();
        await editor.getByRole("checkbox", { name: "패키지 관리자 허용" }).click();
        await editor.getByRole("button", { name: "변경사항 저장" }).click();
        await expect(page.getByText("환경을 저장했어요")).toBeVisible();
        await expect(editor).toHaveCount(0);

        await expect(computer.getByText("환경의 설정이 바뀌었어요")).toBeVisible();
        await expect(computer).toContainText("바뀐 곳: 네트워크.");
        await expect(computer.getByLabel("실행된 설정")).not.toContainText("패키지 관리자");

        // 토스트가 오른쪽 아래의 단추를 가릴 수 있다. 가린 채 누르려 하면 마우스가 토스트에 올라가 토스트가 사라지지 않고, 부하가 크면 시간이 지나도 남으므로 닫고 누른다
        // ⚠ 토스트는 겹쳐 쌓여, 뒤 토스트의 닫기 단추를 좌표로 누르면 앞 토스트를 누르고 마우스가 그 위에 남는다(토스트가 멈춘다). 마우스를 치우고 좌표 없이 click 을 보낸다
        const closes = page.getByRole("button", { name: "알림 닫기" });

        await page.mouse.move(0, 0);
        await expect(async () =>
        {
            if (await closes.count() > 0)
            {
                await closes.first().dispatchEvent("click", undefined, { timeout: 1000 });
            }

            await expect(closes).toHaveCount(0, { timeout: 1000 });
        }).toPass();
        await computer.getByRole("button", { name: "새 설정으로 재시작" }).click();
        await expect(computer.getByText("환경의 설정이 바뀌었어요")).toHaveCount(0);
        await expect(computer.getByLabel("실행된 설정")).toContainText("제한 · 호스트 1개 · 패키지 관리자");
    });

    test("고용한 에이전트의 세션을 열면 사이드 패널의 환경 줄에 환경의 이름과 컴퓨터를 띄운 때가 서고, 새 설정으로 다시 띄우면 그 세션에 그 뒤 다른 설정으로 다시 띄웠다고 알린다", async ({ page, request }) =>
    {
        // ⚠ 환경 줄이 선 세션 정보 레일은 디버그 모드에서만 선다(2026-11-17)
        await debugMode(page);
        const stamp = Date.now();
        const name = `사이드 패널 환경 ${stamp}`;
        const draft = (vcpus: number) => ({
            name,
            config: { type: "cloud", networking: { type: "unrestricted" } },
            computer: { resources: { vcpus }, app_credentials: { type: "all" } },
        });
        const environment = (await (await request.post("/api/environments", { data: draft(2) })).json()) as { readonly id: string };
        const agent = (await (await request.post("/api/agents", {
            data: { name: `사이드 패널 비서 ${stamp}`, model: { id: "claude-opus-5-5" }, tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }], hooks: [] },
        })).json()) as { readonly id: string };
        const deployment = (await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name: `사이드 패널 고용한 에이전트 ${stamp}`, initialMessage: `녹화 없는 말 ${stamp}`, environmentId: environment.id } })).json()) as { readonly id: string };
        const started = (await (await request.post(`/api/deployments/${deployment.id}/run`)).json()) as { readonly id: string };
        const rail = page.getByRole("region", { name: "세션 정보" });
        const computer = rail.locator("[data-slot=session-computer]");

        await page.goto(`/sessions/${started.id}`);
        await expect(rail.getByText(name)).toBeVisible();
        await expect(computer).toHaveText(/에 띄운 설정$/);

        const before = await computer.textContent();

        expect((await request.patch(`/api/environments/${environment.id}`, { data: draft(4) })).status()).toBe(200);
        expect((await request.post(`/api/deployments/${deployment.id}/computer`, { data: { action: "restart" } })).status()).toBe(200);

        await page.reload();
        await expect(computer).toContainText("그 뒤 다른 설정으로 컴퓨터를 다시 띄웠어요.");
        await expect(computer).toContainText(before ?? "");
    });

    test("기본 환경은 편집해도 보관 단추가 없고, 직접 호스팅으로 만든 환경은 편집에서 호스팅이 글로만 보이며, 보관하면 선택기에서 빠진다", async ({ page }) =>
    {
        const stamp = Date.now();
        const environment = `잠깐 쓸 환경 ${stamp}`;

        await page.goto("/agents/new");
        await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
        await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);
        await page.goto(`${new URL(page.url()).pathname}/hire`);

        const picker = page.getByRole("combobox", { name: "환경" });

        await expect(picker).toHaveValue("기본");
        await picker.click();
        await page.getByRole("option", { name: /^기본/ }).hover();
        await page.getByRole("button", { name: "기본 편집" }).click();
        await expect(page.getByRole("dialog", { name: "환경 편집" }).getByRole("button", { name: "변경사항 저장" })).toBeVisible();
        await expect(page.getByRole("button", { name: "환경 보관" })).toHaveCount(0);
        await page.getByRole("dialog", { name: "환경 편집" }).getByRole("button", { name: "닫기", exact: true }).first().click();

        await picker.click();
        await page.getByRole("button", { name: "새 환경 추가" }).click();

        const dialog = page.getByRole("dialog", { name: "새 환경" });

        await dialog.getByRole("radio", { name: "직접 호스팅" }).click();
        await expect(dialog.getByRole("region", { name: "네트워크", exact: true })).toHaveCount(0);
        await expect(dialog.getByRole("region", { name: "패키지" })).toHaveCount(0);
        await dialog.getByRole("textbox", { name: "환경 이름" }).fill(environment);
        await dialog.getByRole("button", { name: "메타데이터 추가" }).click();
        await dialog.getByRole("button", { name: "메타데이터 추가" }).click();
        await dialog.getByRole("textbox", { name: "메타데이터 키 1" }).fill("team");
        await dialog.getByRole("textbox", { name: "메타데이터 값 1" }).fill("ops");
        await dialog.getByRole("textbox", { name: "메타데이터 키 2" }).fill("Team");
        await dialog.getByRole("button", { name: "환경 만들기" }).click();
        await expect(dialog.getByRole("region", { name: "메타데이터" }).getByRole("alert")).toHaveText("같은 키를 두 번 적었어요.");
        await dialog.getByRole("button", { name: "메타데이터 2 제거" }).click();
        await dialog.getByRole("button", { name: "환경 만들기" }).click();
        await expect(picker).toHaveValue(environment);

        await picker.click();
        await page.getByRole("option", { name: new RegExp(environment) }).hover();
        await page.getByRole("button", { name: `${environment} 편집` }).click();

        const editor = page.getByRole("dialog", { name: "환경 편집" });

        await expect(editor.getByRole("radio", { name: "직접 호스팅" })).toHaveCount(0);
        await expect(editor.getByRole("region", { name: "일반" })).toContainText("직접 호스팅");
        await expect(editor.getByRole("region", { name: "일반" })).toContainText("만든 뒤에는 바꿀 수 없어요");
        await expect(editor.getByRole("textbox", { name: "메타데이터 값 1" })).toHaveValue("ops");
        await editor.getByRole("button", { name: "환경 보관" }).click();
        await page.getByRole("alertdialog").getByRole("button", { name: "보관하기" }).click();
        await expect(page.getByText("환경을 보관했어요")).toBeVisible();

        await expect(picker).toHaveValue("기본");
        await picker.click();
        await expect(page.getByRole("option", { name: environment })).toHaveCount(0);
    });
});
