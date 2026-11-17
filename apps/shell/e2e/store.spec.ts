import { expect, test, type Page } from "@playwright/test";

/**
 * 7c-1(커넥터 등록부와 기본 카탈로그)의 완료 조건. 스토어의 커넥터 탭에서 운영 커넥터를 설치해 키로 연결한다. 개발자가 커넥터를 등록하는
 * 길은 콘솔의 e2e(`apps/console/e2e/developer.spec.ts`)가 잰다.
 *
 * ⚠ e2e 는 바깥에 연결할 수 없다. 노션은 두드리지 않고 키 넣기로만 연결한다(키를 받는 커넥터는 두드리지 않고 연결 자리를 세운다).
 * ⚠ DB 는 실행마다 쌓인다. 커넥터의 주소와 슬러그는 실행마다 새로 짓고, 노션은 처음에 삭제한 뒤 설치한다.
 * ⚠ 노션을 삭제하고 다시 설치하는 테스트가 둘이라 이 파일은 차례로 실행된다. 나란히 실행되면 한쪽이 키를 넣는 사이 다른 쪽이 「안 붙음」을 본다.
 * ⚠ 마지막 테스트는 「내 앱」의 줄과 앱 상세의 커넥터 줄이다. 줄의 차례 · 칸 상태는 규칙 층(`apps/_components/myApps.test.ts`)이 잰다.
 *    여기서는 줄을 눌러 상세로 가기 · 칸 안의 단추는 상세로 가지 않기 · 상세의 연결 단추가 한 번만 서는지를 본다.
 * ⚠ 커넥터 상세는 따로 없다(2026-11-17). 커넥터도 앱 상세(`/apps/<슬러그>`)이고, 머리의 「추가」로 설치하면 「✓ 추가됨」이 서며, 다른 계정은 커넥터 줄의 `···` 에서 연결한다.
 */
test.describe.configure({ mode: "serial" });

/**
 * 로그인으로 잇는 커넥터는 「추가」하자마자 그 서비스의 로그인으로 간다(실물 Claude 의 Add, `connectsOnAdd`). e2e 는 바깥에 닿을 수도 닿지 않을 수도 있으니
 * 설치가 끝나기를 창구로 기다린 뒤 로그인하지 않고 상세로 돌아온다. 돌아오면 앱은 추가된 채 줄에 「연결하기」가 선다.
 */
const backFromSignIn = async (page: Page, slug = "notion", connections = 1): Promise<void> =>
{
    await expect.poll(async () => ((await (await page.request.get(`/api/store/connectors/${slug}`)).json()) as { readonly connections: ReadonlyArray<unknown> }).connections.length).toBe(connections);
    await page.goto(`/apps/${slug}`);
};
test("스토어의 커넥터 탭에 기본 카탈로그가 svgl 로고와 함께 서고, 노션을 설치해 API 키를 넣으면 연결됨이 된다", async ({ page }) =>
{
    await page.request.delete("/api/apps/notion");
    await page.goto("/apps?view=store&kind=connectors");

    const notion = page.getByRole("list", { name: "커넥터" }).locator('[data-connector="notion"]');

    await expect(notion).toContainText("노션");
    await expect(notion.locator('[data-slot="logo-tile"] img')).toHaveAttribute("src", "/connector-logos/notion.svg");
    await expect(page.getByRole("list", { name: "커넥터" }).locator('[data-connector="supabase"]')).toContainText("로그인 · API 키");
    await page.screenshot({ path: test.info().outputPath("store-connectors.png") });

    await notion.getByRole("link").click();
    await expect(page.getByRole("heading", { name: "노션", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await backFromSignIn(page);

    await expect(page.getByText("추가됨", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "커넥터" }).getByRole("button", { name: "노션 연결하기" })).toBeVisible();
    await page.getByRole("region", { name: "커넥터" }).getByRole("button", { name: "노션 메뉴" }).click();
    await page.getByRole("menuitem", { name: "API 키 넣기" }).click();
    await page.getByRole("textbox", { name: "API 키" }).fill("ntn_e2e_key");
    await page.getByRole("button", { name: "저장" }).click();

    await expect(page.locator('[data-slot="app-connection"]').first()).toContainText("연결됨");
    await page.getByRole("region", { name: "커넥터" }).getByRole("button", { name: "노션 메뉴" }).click();
    await expect(page.getByRole("menuitem", { name: "API 키 바꾸기" })).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await page.content()).not.toContain("ntn_e2e_key");

    await page.goto("/apps/mine");
    const installedNotion = page.getByRole("region", { name: "설치한 앱" }).locator('[data-app="notion"]');

    // ⚠ 키를 넣으면 연결된 줄이다. 다만 상세가 연결된 앱 서버에 도구 이름을 물을 때(`GET /api/apps/[id]/tools`) 바깥에 닿는 환경이면 노션이 e2e 의 가짜 키를 거절해
    //    「로그인 만료」(attention)로 바뀐다. 어느 쪽이든 「연결하지 않은 앱」(off)은 아니다
    await expect(installedNotion).toHaveAttribute("data-standing", /^(on|attention)$/);
    await expect(installedNotion).toContainText("커넥터");
    await expect(installedNotion.locator('[data-slot="logo-tile"] img')).toHaveAttribute("src", "/connector-logos/notion.svg");
    await page.screenshot({ path: test.info().outputPath("installed-apps.png") });
});

test("수파베이스는 설치할 때 프로젝트 ref 를 받아 설치 주소에 넣는다", async ({ page }) =>
{
    await page.request.delete("/api/apps/supabase");
    await page.goto("/apps/supabase");

    await page.getByRole("button", { name: "추가", exact: true }).click();
    await page.getByRole("dialog").getByLabel("프로젝트 ref (선택)").fill("abc123");
    await page.getByRole("dialog").getByRole("button", { name: "추가", exact: true }).click();
    await expect(page.getByText("추가됨", { exact: true })).toBeVisible();

    const app = await (await page.request.get("/api/apps/supabase")).json() as { server: { url: string } };

    expect(app.server.url).toBe("https://mcp.supabase.com/mcp?project_ref=abc123");
});

test("설치한 커넥터에 줄의 `···` 로 다른 계정을 연결하면 연결마다 이름과 연결 단추가 서고, 앱 번호는 커널이 지으며 이름을 바꿔도 그대로다", async ({ page }) =>
{
    const installed = await (await page.request.get("/api/apps")).json() as ReadonlyArray<{ id: string }>;

    for (const { id } of installed.filter((app) => app.id === "linear" || app.id.startsWith("linear-")))
    {
        await page.request.delete(`/api/apps/${id}`);
    }

    await page.goto("/apps/linear");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await backFromSignIn(page, "linear");
    await expect(page.getByText("추가됨", { exact: true })).toBeVisible();

    const connections = page.getByRole("region", { name: "커넥터" });

    await connections.getByRole("button", { name: "리니어 메뉴" }).click();
    await page.getByRole("menuitem", { name: "다른 계정 연결" }).click();
    await page.getByLabel("연결 이름").fill("개인");
    await page.getByRole("dialog").getByRole("button", { name: "연결하기", exact: true }).click();
    await backFromSignIn(page, "linear", 2);

    await expect(connections.getByRole("heading", { name: "리니어", exact: true })).toBeVisible();
    await expect(connections.getByRole("heading", { name: "개인", exact: true })).toBeVisible();
    await expect(connections.getByRole("button", { name: "개인 연결하기" })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("connector-two-accounts.png") });

    const apps = await (await page.request.get("/api/apps")).json() as ReadonlyArray<{ id: string; name: string }>;
    const second = apps.find((app) => app.name === "리니어 · 개인");

    expect(second?.id).toMatch(/^linear-[a-z0-9]{4}$/);

    await connections.getByRole("button", { name: "개인 메뉴" }).click();
    await page.getByRole("menuitem", { name: "이름 바꾸기" }).click();
    await page.getByRole("textbox", { name: "개인 연결 이름" }).fill("개인 계정");
    await page.getByRole("button", { name: "저장하기" }).click();
    await expect(connections.getByRole("heading", { name: "개인 계정", exact: true })).toBeVisible();

    const renamed = await (await page.request.get(`/api/apps/${second?.id ?? ""}`)).json() as { id: string; name: string };

    expect(renamed).toMatchObject({ id: second?.id, name: "리니어 · 개인 계정" });
});

const MINE = "/apps/mine";
const DETAIL = /\/apps\/notion$/;

test("설치만 한 커넥터는 내 앱의 비활성화에 「연결하기」와 함께 서고, `···` 의 API 키 넣기는 상세로 보내지 않으며, 이름을 누르면 상세의 커넥터 줄에 「미연결」과 연결 단추가 한 번만 선다", async ({ page }) =>
{
    await page.request.delete("/api/apps/notion");
    await page.goto("/apps/notion");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await backFromSignIn(page);
    await expect(page.getByText("추가됨", { exact: true })).toBeVisible();

    await page.goto(MINE);

    const row = page.getByRole("region", { name: "설치한 앱" }).locator('[data-app="notion"]');

    await expect(row).toHaveAttribute("data-standing", "off");
    await expect(row).toContainText("커넥터 · 기본 제공");

    await expect(row.getByRole("button", { name: "노션 연결하기" })).toBeVisible();
    await row.getByRole("button", { name: "노션 메뉴" }).click();
    await page.getByRole("menuitem", { name: "API 키 넣기" }).click();
    await expect(page).not.toHaveURL(DETAIL);
    await page.getByRole("dialog").getByRole("button", { name: "닫기" }).first().click();

    await row.getByRole("link", { name: "노션" }).click();
    await expect(page).toHaveURL(DETAIL);
    await expect(page.locator("main").getByText("미연결", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "노션 연결하기" })).toHaveCount(1);
});
