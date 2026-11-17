import { expect, test } from "@playwright/test";

/**
 * 7c-1(커넥터 등록부와 기본 카탈로그)의 완료 조건. 스토어의 커넥터 탭에서 운영 커넥터를 설치해 키로 연결한다. 개발자가 커넥터를 등록하는
 * 경로는 콘솔의 e2e(`apps/console/e2e/developer.spec.ts`)가 확인한다.
 *
 * ⚠ e2e 는 바깥에 연결할 수 없다. 노션은 두드리지 않고 키 넣기로만 연결한다(키를 받는 커넥터는 두드리지 않고 연결 화면을 세운다).
 * ⚠ DB 는 실행마다 쌓인다. 커넥터의 주소와 슬러그는 실행마다 새로 짓고, 노션은 처음에 삭제한 뒤 설치한다.
 * ⚠ 노션을 삭제하고 다시 설치하는 테스트가 둘이라 이 파일은 차례로 실행된다. 나란히 실행되면 한쪽이 키를 넣는 사이 다른 쪽이 「안 붙음」을 본다.
 * ⚠ 마지막 테스트는 사용자 지정 › 커넥터의 「내 항목」 표(`ConnectorsTable`)와 상세의 가운데 버전(`ConnectorStatusPanel`)이다. 줄의 차례 · 칸 상태는
 *    규칙 층(`components/apps/connectorRows.test.ts`)이 확인한다. 여기서는 줄을 눌러 상세로 가기 · 칸 안의 버튼은 상세로 가지 않기 · 안 붙은 버전만 본다.
 */
test.describe.configure({ mode: "serial" });
test("스토어의 커넥터 탭에 기본 카탈로그가 svgl 로고와 함께 서고, 노션을 설치해 API 키를 넣으면 연결됨이 된다", async ({ page }) =>
{
    await page.request.delete("/api/apps/notion");
    await page.goto("/customize/connectors");

    const notion = page.getByRole("list", { name: "커넥터" }).locator('[data-connector="notion"]');

    await expect(notion).toContainText("노션");
    await expect(notion.locator('[data-slot="logo-tile"] img')).toHaveAttribute("src", "/connector-logos/notion.svg");
    await expect(page.getByRole("list", { name: "커넥터" }).locator('[data-connector="supabase"]')).toContainText("제작: 수파베이스");
    await page.screenshot({ path: test.info().outputPath("store-connectors.png") });

    await notion.getByRole("link", { name: "노션", exact: true }).click();
    await expect(page.getByRole("heading", { name: /^노션/ })).toBeVisible();
    await page.getByRole("button", { name: "설치하기" }).click();
    await page.getByRole("button", { name: "조직에 설치하기" }).click();

    const status = page.getByRole("group", { name: "연결 상태" });

    await expect(status).toBeVisible();
    await status.getByRole("button", { name: "노션 API 키 넣기" }).click();
    await page.getByRole("textbox", { name: "API 키" }).fill("ntn_e2e_key");
    await page.getByRole("button", { name: "저장" }).click();

    await expect(status).toContainText("연결됨");
    await status.getByRole("button", { name: "노션 메뉴" }).click();
    await expect(page.getByRole("menuitem", { name: "API 키 바꾸기" })).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await page.content()).not.toContain("ntn_e2e_key");

    await page.goto("/apps");
    await expect(page.locator('[data-app="notion"]')).toContainText("연결됨");
    await expect(page.locator('[data-app="notion"] [data-slot="logo-tile"] img')).toHaveAttribute("src", "/connector-logos/notion.svg");
    await page.screenshot({ path: test.info().outputPath("installed-apps.png") });
});

test("설치하기를 누르면 시트가 열리고 설치하면 헤더가 연결하기로 바뀌며, 수파베이스는 프로젝트 ref 를 설치 주소에 넣는다", async ({ page }) =>
{
    await page.request.delete("/api/apps/supabase");
    await page.goto("/customize/connectors/supabase");

    await page.getByRole("button", { name: "설치하기" }).click();
    await page.getByLabel("프로젝트 ref (선택)").fill("abc123");
    await page.getByRole("button", { name: "조직에 설치하기" }).click();
    await expect(page.getByRole("group", { name: "연결 상태" }).getByRole("button", { name: "수파베이스 연결하기" })).toBeVisible();
    await expect(page.getByLabel("프로젝트 ref (선택)")).toHaveCount(0);

    const app = await (await page.request.get("/api/apps/supabase")).json() as { server: { url: string } };

    expect(app.server.url).toBe("https://mcp.supabase.com/mcp?project_ref=abc123");
});

test("설치한 커넥터에 다른 계정을 연결하면 메뉴에 연결마다 그룹이 서고, 앱 번호는 커널이 지으며 이름을 바꿔도 그대로다", async ({ page }) =>
{
    const installed = await (await page.request.get("/api/apps")).json() as ReadonlyArray<{ id: string }>;

    for (const { id } of installed.filter((app) => app.id === "linear" || app.id.startsWith("linear-")))
    {
        await page.request.delete(`/api/apps/${id}`);
    }

    await page.goto("/customize/connectors/linear");
    await page.getByRole("button", { name: "설치하기" }).click();
    await page.getByRole("button", { name: "조직에 설치하기" }).click();

    const status = page.getByRole("group", { name: "연결 상태" });

    await expect(status).toBeVisible();
    await status.getByRole("button", { name: "리니어 메뉴" }).click();
    await page.getByRole("menuitem", { name: "다른 계정 연결하기" }).click();
    await page.getByLabel("연결 이름").fill("개인");
    await page.getByRole("button", { name: "연결하기", exact: true }).click();

    await expect(page.getByLabel("연결 이름")).toHaveCount(0);
    await status.getByRole("button", { name: "리니어 메뉴" }).click();
    await expect(page.getByRole("menu").getByText("리니어", { exact: true })).toBeVisible();
    await expect(page.getByRole("menu").getByText("개인", { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("connector-two-accounts.png") });
    await page.keyboard.press("Escape");

    const apps = await (await page.request.get("/api/apps")).json() as ReadonlyArray<{ id: string; name: string }>;
    const second = apps.find((app) => app.name === "리니어 · 개인");

    expect(second?.id).toMatch(/^linear-[a-z0-9]{4}$/);

    await status.getByRole("button", { name: "리니어 메뉴" }).click();
    await page.getByRole("menuitem", { name: "이름 바꾸기" }).nth(1).click();
    await page.getByRole("textbox", { name: "개인 연결 이름" }).fill("개인 계정");
    await page.getByRole("button", { name: "저장하기" }).click();
    await expect(page.getByRole("textbox", { name: "개인 연결 이름" })).toHaveCount(0);

    const renamed = await (await page.request.get(`/api/apps/${second?.id ?? ""}`)).json() as { id: string; name: string };

    expect(renamed).toMatchObject({ id: second?.id, name: "리니어 · 개인 계정" });
});

const TABLE = "/customize/connectors?view=mine";
const DETAIL_URL = "/customize/connectors/notion";
const DETAIL = /\/customize\/connectors\/notion$/;

test("설치만 한 커넥터는 표에 안 붙음으로 서고, 줄을 누르면 상세의 안 붙은 버전이 서며, 칸의 버튼은 상세로 보내지 않는다", async ({ page }) =>
{
    await page.request.delete("/api/apps/notion");
    await page.goto("/customize/connectors/notion");
    await page.getByRole("button", { name: "설치하기" }).click();
    await page.getByRole("button", { name: "조직에 설치하기" }).click();
    await expect(page.getByRole("group", { name: "연결 상태" })).toBeVisible();

    await page.goto(TABLE);

    const table = page.getByRole("table", { name: "커넥터" });
    const row = table.locator('[data-app="notion"]');

    await expect(table.getByRole("columnheader")).toHaveText(["커넥터", "종류", "조직 연결", "내 연결"]);
    await expect(row).toContainText("기본 제공");
    await expect(row).toContainText("연결 안 됨");

    await row.getByRole("button", { name: "노션 내 연결 API 키 넣기" }).click();
    await expect(page).not.toHaveURL(DETAIL);
    await page.getByRole("dialog").getByRole("button", { name: "닫기" }).first().click();

    await row.getByRole("cell").first().click();
    await expect(page).toHaveURL(DETAIL);
    await expect(page.getByRole("button", { name: "노션 연결하기" })).toBeVisible();
    await expect(page.getByRole("button", { name: "노션 API 키 넣기" })).toHaveCount(1);
});

test("상세 헤더에 이름 · 설명 · 상태 버튼이 서고 옆 정보에 커넥터 주소가 보인다", async ({ page }) =>
{
    await page.request.delete("/api/apps/notion");
    await page.goto("/customize/connectors/notion");

    await expect(page.getByRole("heading", { name: /^노션/ })).toBeVisible();
    await expect(page.getByText("노션 페이지와 데이터베이스를 찾고 읽고 씁니다.")).toBeVisible();
    await expect(page.getByRole("button", { name: "설치하기" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "커넥터 정보" })).toContainText("https://mcp.notion.com/mcp");
});

test("뒤로 가기는 내 항목에서 왔어도 커넥터 탐색으로 간다", async ({ page }) =>
{
    await page.goto(DETAIL_URL);
    await page.locator('[data-slot="connector-back"]').click();
    await expect(page).toHaveURL(/\/customize\/connectors$/);
});
