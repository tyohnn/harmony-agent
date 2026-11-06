import { expect, test } from "@playwright/test";

import { SAMPLE_APP_URL } from "./ports";

/**
 * 7c-1(커넥터 등록부와 기본 카탈로그)의 완료 조건. 스토어의 커넥터 탭에서 운영 커넥터를 설치해 키로 연결하고, 개발자가 본보기 앱의 주소로
 * 커넥터를 등록해 도메인을 확인하고 조직에 설치한다.
 *
 * ⚠ e2e 는 바깥에 닿지 않는다. 노션은 두드리지 않고 키 넣기로만 연결한다(키를 받는 커넥터는 두드리지 않고 연결 자리를 세운다).
 * ⚠ 장부는 실행마다 쌓인다. 커넥터의 주소와 슬러그는 실행마다 새로 짓고, 노션은 처음에 지운 뒤 설치한다.
 * ⚠ 본보기 앱은 `PUT /challenge` 로 넣은 토큰을 `/.well-known/os-playground-challenge` 로 돌려준다(시험용 자리).
 */
test("스토어의 커넥터 탭에 기본 카탈로그가 svgl 로고와 함께 서고, 노션을 설치해 API 키를 넣으면 연결됨이 된다", async ({ page }) =>
{
    await page.request.delete("/api/apps/notion");
    await page.goto("/apps/store");

    const notion = page.getByRole("list", { name: "커넥터" }).locator('[data-connector="notion"]');

    await expect(notion).toContainText("노션");
    await expect(notion.locator('[data-slot="connector-logo"] img')).toHaveAttribute("src", "/connector-logos/notion.svg");
    await expect(page.getByRole("list", { name: "커넥터" }).locator('[data-connector="supabase"]')).toContainText("로그인 · API 키");
    await page.screenshot({ path: test.info().outputPath("store-connectors.png") });

    await notion.getByRole("link").click();
    await expect(page.getByRole("heading", { name: "노션" })).toBeVisible();
    await page.getByRole("button", { name: "조직에 설치" }).click();

    await expect(page.getByText("이 조직에 설치했어요.")).toBeVisible();
    await page.getByRole("button", { name: "노션 API 키 넣기" }).click();
    await page.getByRole("textbox", { name: "API 키" }).fill("ntn_e2e_key");
    await page.getByRole("button", { name: "저장" }).click();

    await expect(page.locator('[data-slot="app-connection"]')).toContainText("연결됨");
    await expect(page.getByRole("button", { name: "노션 API 키 바꾸기" })).toBeVisible();
    expect(await page.content()).not.toContain("ntn_e2e_key");

    await page.goto("/apps");
    await expect(page.locator('[data-app="notion"]')).toContainText("연결됨");
    await expect(page.locator('[data-app="notion"] [data-slot="connector-logo"] img')).toHaveAttribute("src", "/connector-logos/notion.svg");
    await page.screenshot({ path: test.info().outputPath("installed-apps.png") });
});

test("수파베이스는 설치할 때 프로젝트 ref 를 받아 설치 주소에 넣는다", async ({ page }) =>
{
    await page.request.delete("/api/apps/supabase");
    await page.goto("/apps/store/connectors/supabase");

    await page.getByLabel("프로젝트 ref (선택)").fill("abc123");
    await page.getByRole("button", { name: "조직에 설치" }).click();
    await expect(page.getByText("이 조직에 설치했어요.")).toBeVisible();

    const app = await (await page.request.get("/api/apps/supabase")).json() as { server: { url: string } };

    expect(app.server.url).toBe("https://mcp.supabase.com/mcp?project_ref=abc123");
});

test("개발자가 본보기 앱의 주소로 커넥터를 등록하면 도구를 읽고, 도메인을 확인하고, 조직에 설치하면 설치한 앱에 선다", async ({ page }) =>
{
    const tag = Math.random().toString(36).slice(2, 8);
    const slug = `cards-${tag}`;

    await page.goto("/apps/dev");
    await page.getByLabel("표시 이름").fill("임팩터스");
    await page.getByRole("button", { name: /^(만들기|저장)$/ }).click();
    await expect(page.getByRole("heading", { name: "커넥터 등록" })).toBeVisible();

    await page.getByLabel("서버 주소").fill(`${SAMPLE_APP_URL}/mcp?e2e=${tag}`);
    await page.getByLabel("이름", { exact: true }).fill("할 일 카드");
    await page.getByLabel("슬러그", { exact: true }).fill(slug);
    await page.getByRole("button", { name: "등록" }).click();

    const row = page.locator(`[data-connector="${slug}"]`);

    await expect(row).toContainText("도메인 확인 전");
    await expect(row).toContainText(/도구 \d+개/);

    const token = (await row.locator('[data-slot="challenge-token"]').textContent()) ?? "";

    await page.request.put(`${SAMPLE_APP_URL}/challenge`, { data: token });
    await row.getByRole("button", { name: "도메인 확인" }).click();
    await expect(row).toContainText("도메인 확인됨");

    await row.getByRole("link", { name: "할 일 카드" }).click();
    await expect(page.getByRole("list", { name: "도구" })).toContainText("list_cards");
    await page.getByRole("button", { name: "조직에 설치" }).click();
    await expect(page.getByText("이 조직에 설치했어요.")).toBeVisible();

    await page.goto("/apps");
    await expect(page.locator(`[data-app="${slug}"]`)).toContainText("할 일 카드");
    await page.request.delete(`/api/apps/${slug}`);
});
