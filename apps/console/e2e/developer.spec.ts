import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

import { SAMPLE_APP_URL, SHELL_URL } from "./ports";

/**
 * 개발자 콘솔의 길(7c → 7d-1). 개발자가 콘솔에서 커넥터를 등록해 도메인을 확인하고, 패키지 ZIP 을 올려 버전을 내고, 심사자가 콘솔에서 승인하면
 * 게시해서, 사람이 창의 스토어에서 설치하고 딥링크 「앱 열기」로 첫 메시지를 채운 세션 열기 화면까지 간다.
 *
 * ⚠ DB 는 실행마다 쌓인다. 앱 번호와 커넥터의 주소는 실행마다 새로 짓는다. 세션은 열지 않는다(재생 모드는 녹화에 없는 말로 세션을 열지 못한다).
 * ⚠ 패키지의 서버 주소는 등록한 커넥터의 주소와 같아야 제출의 검사(커넥터 · 도메인 · 서버 · 도구 주석)를 지난다.
 * ⚠ 본보기 앱은 `PUT /challenge` 로 넣은 토큰을 `/.well-known/os-playground-challenge` 로 돌려준다(시험용 자리).
 * ⚠ 본보기 앱의 도전 토큰은 서버 하나에 하나뿐이다. 토큰은 커넥터 주소마다 다르므로 도메인 확인이 있는 시험끼리 나란히 실행되면 서로의 토큰을 덮는다. 그래서 이 파일은 차례로 실행한다.
 */
test.describe.configure({ mode: "serial" });

const bundle = (appId: string, url: string): Buffer => Buffer.from(zipSync({
    [`${appId}/plugin.json`]: strToU8(JSON.stringify({
        name: appId,
        version: "1.0.0",
        description: "할 일을 카드로 적고 고릅니다.",
        extensions: {
            "com.openai": {
                interface: { displayName: "Cards", defaultPrompt: ["할 일 카드 보여 줘"], logo: "./assets/logo.svg" },
                // 리뷰 케이스와 나라는 ZIP 이 정한다. 릴리스 노트 · 데모 영상은 비워 두고 화면에서 적는다
                review: {
                    test_cases: {
                        positive: Array.from({ length: 5 }, (_, index) => ({ description: `카드 보기 ${index + 1}`, prompt: `성공 말 ${index + 1}`, tools_triggered: ["list_cards"], expected_behavior: `카드 목록 ${index + 1}` })),
                        negative: Array.from({ length: 3 }, (_, index) => ({ description: `상관없는 부탁 ${index + 1}`, prompt: `실패 말 ${index + 1}` })),
                    },
                },
                publication: { countries: ["KR"] },
            },
            "os-playground": { displayName: "할 일 카드 스토어판", permissions: ["conversation.read"], privacyPolicyUrl: "https://example.com/privacy", supportEmail: "help@example.com" },
        },
    })),
    [`${appId}/mcp.json`]: strToU8(JSON.stringify({ mcpServers: { todo: { type: "streamable-http", url } } })),
    [`${appId}/assets/logo.svg`]: strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5" fill="#16a34a"/><path d="M8 12l3 3 5-6" stroke="#fff" stroke-width="2" fill="none"/></svg>'),
    [`${appId}/skills/tidy/SKILL.md`]: strToU8("---\nname: tidy\ndescription: 끝낸 카드를 정리해요.\n---\n\n끝낸 카드를 목록에서 삭제해요.\n"),
}));

/** 개발자 프로필을 세운다. 이미 있으면 저장만 한다 */
const ensureProfile = async (page: Page): Promise<void> =>
{
    await page.goto("/profile");
    await page.getByLabel("표시 이름").fill("임팩터스");
    await page.getByRole("button", { name: /^(만들기|저장)$/ }).click();
    await expect(page.getByRole("heading", { name: "스토어에 보일 정보" })).toBeVisible();
};

/** 커넥터를 등록하고 도메인을 확인한다 */
const verifiedConnector = async (page: Page, url: string, name: string, slug: string): Promise<void> =>
{
    await page.goto("/connectors");
    await page.getByLabel("커넥터 주소").fill(url);
    await page.getByLabel("이름", { exact: true }).fill(name);
    await page.getByLabel("앱 번호", { exact: true }).fill(slug);
    await page.getByRole("button", { name: "등록" }).click();

    const row = page.locator(`[data-connector="${slug}"]`);

    await expect(row).toContainText("도메인 확인 전");
    await expect(row).toContainText(/도구 \d+개/);

    const token = (await row.locator('[data-slot="challenge-token"]').textContent()) ?? "";

    await page.request.put(`${SAMPLE_APP_URL}/challenge`, { data: token });
    await row.getByRole("button", { name: "도메인 확인" }).click();
    await expect(row).toContainText("도메인 확인됨");
};

test("개발자가 콘솔에서 묶음을 올려 내고, 심사자가 승인해 게시하면, 창의 스토어에서 설치하고 딥링크로 연다", async ({ page }) =>
{
    test.setTimeout(150_000);

    const tag = Math.random().toString(36).slice(2, 8);
    const appId = `cards-${tag}`;
    const url = `${SAMPLE_APP_URL}/mcp?store=${tag}`;

    await ensureProfile(page);
    await verifiedConnector(page, url, "할 일 카드", `conn-${tag}`);

    await page.goto("/apps");
    await page.getByLabel("패키지 ZIP").setInputFiles({ name: `${appId}.zip`, mimeType: "application/zip", buffer: bundle(appId, url) });
    await page.getByRole("button", { name: "업로드" }).click();
    await expect(page.getByRole("status").filter({ hasText: "버전을 업로드했어요." })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("console-apps.png") });

    const app = page.locator(`[data-bundle="${appId}"]`);

    await app.getByRole("button", { name: "제출하기" }).click();
    await expect(page.locator('[data-status="MCP 설정"]')).toContainText("설정 완료");
    await expect(page.getByRole("complementary", { name: "발견한 것" }).getByRole("region", { name: "MCP" })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("console-submit.png") });

    // MCP 탭: 서버 카드와 스캔한 도구, 「다시 연결」의 연결 시트
    await page.getByRole("tab", { name: "MCP" }).click();
    await expect(page.locator('[data-slot="mcp-card"]')).toContainText("도메인 확인됨");
    await expect(page.getByRole("table", { name: "도구" }).locator('[data-tool="list_cards"] [data-slot="tool-availability"]')).toHaveText("게시 전");
    await page.getByRole("button", { name: "다시 연결" }).click();

    const connect = page.getByRole("dialog", { name: "MCP 서버 연결" });

    await expect(connect.getByLabel("MCP 서버 주소")).toHaveValue(url);
    await expect(connect.locator('[data-slot="domain-status"]')).toHaveText("확인했어요");
    // 확인한 뒤에도 증명 토큰을 보인다(서버의 파일을 그대로 두게)
    await expect(connect.locator('[data-slot="domain-proof"] [data-slot="challenge-token"]')).not.toBeEmpty();
    await connect.locator('[data-slot="domain-proof"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("console-mcp.png") });
    await connect.getByRole("button", { name: "닫기" }).click();
    await page.getByRole("table", { name: "도구" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("console-mcp-tab.png") });

    // 리뷰 정보가 덜 된 채 누르면 빠진 단계로 시트가 열린다
    await page.getByRole("button", { name: "심사 요청하기" }).click();

    const sheet = page.getByRole("dialog", { name: "리뷰 정보" });

    // 케이스는 ZIP 이 정해 다 찼으니 리뷰 계정부터 연다. 케이스는 읽기만 한다
    await expect(sheet.locator('[data-step="supporting"]')).toHaveAttribute("data-missing", "true");
    await expect(sheet.getByRole("heading", { name: "2. 리뷰 계정" })).toBeVisible();
    await sheet.getByLabel("로그인 주소").fill("https://cards.example.com/review-login");
    await sheet.getByLabel("아이디", { exact: true }).fill("review@example.com");
    await sheet.getByLabel("비밀번호", { exact: true }).fill("시험용-비밀");
    await sheet.getByRole("button", { name: "성공 케이스", exact: true }).click();
    await expect(sheet.getByRole("tabpanel", { name: "성공 케이스 1" }).getByLabel("프롬프트", { exact: true })).toHaveValue("성공 말 1");
    await expect(sheet.getByRole("tabpanel", { name: "성공 케이스 1" }).getByLabel("프롬프트", { exact: true })).not.toBeEditable();
    await sheet.getByRole("button", { name: "나라와 번역" }).click();
    await expect(sheet.getByRole("list", { name: "받을 나라" })).toHaveText("KR");
    await sheet.getByRole("button", { name: "보조 자료" }).click();
    await sheet.getByLabel("릴리스 노트").fill("첫 버전이에요.");
    await sheet.getByLabel("데모 영상 주소").fill("https://video.example.com/demo");
    await expect(sheet.locator('[data-missing="true"]')).toHaveCount(0);
    await sheet.getByRole("button", { name: "저장" }).click();
    await expect(sheet.getByRole("status")).toHaveText("저장했어요");
    await page.screenshot({ path: test.info().outputPath("console-review-sheet.png") });

    // 저장한 초안은 서버에 남아 다시 열어도 그대로다. 비밀번호는 다시 오지 않고 저장됐다는 것만 보인다
    await page.reload();
    await page.getByRole("button", { name: "리뷰 정보 고치기" }).click();
    await sheet.getByRole("button", { name: "보조 자료" }).click();
    await expect(sheet.getByLabel("데모 영상 주소")).toHaveValue("https://video.example.com/demo");
    await sheet.getByRole("button", { name: "리뷰 계정" }).click();
    await expect(sheet.getByLabel("비밀번호", { exact: true })).toHaveValue("");
    await expect(sheet.getByLabel("비밀번호", { exact: true })).toHaveAttribute("placeholder", /저장했어요/);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "심사 요청하기" }).click();

    await expect(page.locator('[data-slot="submission-status"]')).toHaveText("심사 대기");
    await expect(page.getByRole("list", { name: "심사 기록" }).locator('[data-event="agent-note"]')).toContainText("첫 버전이에요.");
    await expect(page.locator('[data-slot="review-account"]')).toContainText("아이디: review@example.com");
    await expect(page.locator('[data-slot="review-account"]')).toContainText("비밀번호: 시험용-비밀");

    const submission = page.url();

    await page.goto("/review");
    await expect(page.getByRole("list", { name: "심사 대기열" }).locator(`[data-review="${appId}"]`)).toBeVisible();

    await page.goto(submission);
    await page.getByRole("button", { name: "승인" }).click();
    await expect(page.locator('[data-slot="submission-status"]')).toHaveText("승인됨");
    await page.getByRole("button", { name: "스토어에 게시" }).click();
    await expect(page.locator('[data-slot="submission-status"]')).toHaveText("게시됨");
    await expect(page.getByRole("link", { name: "스토어에서 보기" })).toHaveAttribute("href", `${SHELL_URL}/apps/${appId}`);

    await page.goto(`${SHELL_URL}/apps?view=store`);

    const listed = page.getByRole("list", { name: "앱" }).locator(`[data-store-app="${appId}"]`);

    await expect(listed).toContainText("할 일 카드 스토어판");

    const logo = listed.locator('[data-slot="logo-tile"] img');

    await expect(logo).toHaveAttribute("src", new RegExp(`^/api/store/apps/${appId}/logo\\?v=`));
    await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

    const served = await page.request.get(`${SHELL_URL}${(await logo.getAttribute("src")) ?? ""}`);

    expect(served.headers()["content-type"]).toBe("image/svg+xml");
    expect(served.headers()["content-security-policy"]).toContain("sandbox");
    await page.screenshot({ path: test.info().outputPath("app-store-apps.png") });
    await listed.getByRole("link").click();
    await expect(page.getByRole("list", { name: "스킬 목록" })).toContainText("tidy");
    await page.getByRole("button", { name: "추가", exact: true }).click();

    const add = page.getByRole("dialog");

    await add.getByRole("switch", { name: "개발자에게 세션 보여 주기" }).click();
    await add.getByRole("button", { name: "추가", exact: true }).click();
    await expect(page.getByText("추가됨", { exact: true })).toBeVisible();

    await page.goto(`/apps/${appId}`);

    const installs = page.locator('[data-slot="stat-card"]').filter({ hasText: "설치한 조직" });

    await expect(installs).toContainText("1");
    await expect(page.getByRole("navigation", { name: "앱 메뉴" }).getByRole("link", { name: "대시보드" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByLabel("날짜별 도구 호출 차트")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("console-dashboard.png"), fullPage: true });

    await page.getByRole("navigation", { name: "앱 메뉴" }).getByRole("link", { name: "메시지" }).click();
    await expect(page.locator('[data-slot="messages"]')).toContainText("설치한 조직 1곳 가운데 1곳이 세션을 보여 주고 있어요.");

    await page.getByRole("navigation", { name: "앱 메뉴" }).getByRole("link", { name: "평가" }).click();
    await page.getByRole("button", { name: "제출의 테스트 케이스 가져오기" }).click();
    await expect(page.getByRole("status")).toHaveText("제출의 테스트 케이스 8개를 담았어요.");

    for (const [prompt, tool] of [["카드 보여 줘", "list_cards"], ["카드 보관해 줘", "archive_card"]] as const)
    {
        await page.getByLabel("사람이 말한 것").fill(prompt);
        await page.getByLabel("호출해야 할 도구 (선택)").fill(tool);
        await page.getByRole("button", { name: "담기" }).click();
        await expect(page.getByRole("list", { name: "평가 케이스" })).toContainText(prompt);
    }

    await expect(page.getByRole("heading", { name: "평가 세트 · 10개" })).toBeVisible();
    await page.getByRole("button", { name: "실행하기" }).click();

    const run = page.locator('[data-slot="eval-run"]');

    await expect(run.locator('[data-slot="eval-summary"]')).toHaveText("통과 9 · 실패 1");
    await expect(run.locator('[data-eval-result="pass"]').filter({ hasText: "카드 보여 줘" })).toContainText("호출한 도구 list_cards");
    await expect(run.locator('[data-eval-result="fail"]').filter({ hasText: "카드 보관해 줘" })).toContainText("archive_card가 실패했어요.");
    await expect(run).toContainText("시험 실행기");
    await run.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("console-evals.png") });
    await page.goto(`${SHELL_URL}/apps/${appId}`);

    await page.getByRole("button", { name: "할 일 카드 스토어판 앱 메뉴" }).click();
    await page.getByRole("menuitem", { name: "앱 열기" }).click();
    await expect(page.getByLabel("첫 메시지")).toHaveValue("할 일 카드 스토어판 앱으로 할 일을 도와줘");
    await expect(page.getByRole("button", { name: "새 세션에서 열기" })).toBeEnabled();

    await page.goto(`${SHELL_URL}/apps/open/${appId}?prompt=${encodeURIComponent("카드 보여 줘")}`);
    await expect(page.getByLabel("첫 메시지")).toHaveValue("카드 보여 줘");

    await page.goto(`${SHELL_URL}/apps/mine`);
    await expect(page.locator(`[data-app="${appId}"] [data-slot="logo-tile"] img`)).toHaveAttribute("src", new RegExp(`^/api/store/apps/${appId}/logo\\?v=`));

    await page.request.delete(`${SHELL_URL}/api/apps/${appId}`);
    await page.goto(`${SHELL_URL}/apps/open/${appId}`);
    await expect(page).toHaveURL(new RegExp(`/apps/${appId}\\?then=open$`));

    await page.goto(`/apps/${appId}/playground`);
    await expect(page.getByLabel("첫 메시지")).toHaveValue("할 일 카드 보여 줘");
    await page.getByLabel("첫 메시지").fill("카드 보여 줘");
    await page.getByRole("button", { name: "창에서 써 보기" }).click();
    await expect(page).toHaveURL(`${SHELL_URL}/apps/open/${appId}?prompt=${encodeURIComponent("카드 보여 줘")}`);
    await expect(page.getByLabel("첫 메시지")).toHaveValue("카드 보여 줘");
    await page.request.delete(`${SHELL_URL}/api/apps/${appId}`);
});

test("검사에 걸린 패키지는 버전이 서지 않고 고칠 곳을 모두 보인다", async ({ page }) =>
{
    const tag = Math.random().toString(36).slice(2, 8);

    await ensureProfile(page);
    await page.goto("/apps");

    const broken = Buffer.from(zipSync({ "plugin.json": strToU8(JSON.stringify({ name: `bad-${tag}`, version: "v1" })), "hooks/hooks.json": strToU8("{}") }));

    await page.getByLabel("패키지 ZIP").setInputFiles({ name: "bad.zip", mimeType: "application/zip", buffer: broken });
    await page.getByRole("button", { name: "업로드" }).click();

    const issues = page.getByRole("list", { name: "고칠 곳" });

    await expect(issues).toContainText("mcp.json 파일이 없어요.");
    await expect(issues).toContainText("훅은 업로드할 수 없어요.");
    await expect(issues).toContainText("1.2.3 모양의 버전을 적어 주세요.");
});

test("개발자가 본보기 앱의 주소로 커넥터를 등록해 도메인을 확인하면, 창의 스토어에서 조직에 설치해 설치한 앱에 선다", async ({ page }) =>
{
    const tag = Math.random().toString(36).slice(2, 8);
    const slug = `cards-${tag}`;

    await ensureProfile(page);
    await verifiedConnector(page, `${SAMPLE_APP_URL}/mcp?e2e=${tag}`, "할 일 카드", slug);
    await page.screenshot({ path: test.info().outputPath("console-connectors.png") });

    await page.locator(`[data-connector="${slug}"]`).getByRole("link", { name: "할 일 카드" }).click();
    await expect(page).toHaveURL(`${SHELL_URL}/apps/${slug}`);
    await page.getByRole("button", { name: "할 일 카드 자세히" }).click();
    await expect(page.getByRole("region", { name: "커넥터" })).toContainText("할 일 카드 보기");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    // 이벤트를 보내는 커넥터라 「에이전트 실행」의 동의 창을 거친다
    await page.getByRole("dialog").getByRole("button", { name: "추가", exact: true }).click();
    await expect(page.getByText("추가됨", { exact: true })).toBeVisible();

    await page.goto(`${SHELL_URL}/apps/mine`);
    await expect(page.locator(`[data-app="${slug}"]`)).toContainText("할 일 카드");
    await page.request.delete(`${SHELL_URL}/api/apps/${slug}`);
});

test("지켜지는 본보기 앱을 「MCP 서버 연결」의 연결하기로 맺으면 시험용 인가 서버를 지나 제출 화면으로 돌아와 도구 표가 찬다", async ({ page }) =>
{
    test.setTimeout(90_000);

    const tag = Math.random().toString(36).slice(2, 8);
    const appId = `secure-${tag}`;
    // ⚠ 보호 자원 메타데이터의 자원이 `/secure/mcp` 그대로라 주소에 꼬리를 달지 못한다. 커넥터는 주소 하나에 하나라 지난 실행이 등록해 두었으면 그것을 쓴다(파일 DB)
    const url = `${SAMPLE_APP_URL}/secure/mcp`;

    await ensureProfile(page);

    const registered = await page.request.post("/api/dev/connectors", { data: { url, name: "지켜지는 카드", slug: `secure-cards-${tag}` } });

    expect([200, 201, 409]).toContain(registered.status());

    await page.goto("/apps");
    await page.getByLabel("패키지 ZIP").setInputFiles({ name: `${appId}.zip`, mimeType: "application/zip", buffer: bundle(appId, url) });
    await page.getByRole("button", { name: "업로드" }).click();
    await page.locator(`[data-bundle="${appId}"]`).getByRole("button", { name: "제출하기" }).click();
    await page.getByRole("tab", { name: "MCP" }).click();
    await page.getByRole("button", { name: "다시 연결" }).click();

    const connect = page.getByRole("dialog", { name: "MCP 서버 연결" });

    await expect(connect.locator('[data-slot="redirect-uri"]')).toContainText("/oauth/callback");
    await connect.getByRole("button", { name: /^(연결하기|다시 연결)$/ }).click();

    // 개발자의 인가 서버(본보기 앱의 시험용 인가 서버)에서 허용하면 콘솔의 콜백을 지나 제출 화면의 MCP 탭으로 돌아온다
    await page.getByRole("button", { name: "허용" }).click();
    await expect(page).toHaveURL(/\/versions\/[^/]+\/submit/);

    const back = page.getByRole("dialog", { name: "MCP 서버 연결" });

    await expect(back.getByRole("status")).toHaveText("연결하고 다시 스캔했어요.");
    await expect(back.locator('[data-slot="oauth-status"]')).toContainText("연결했어요");
    await back.getByRole("button", { name: "닫기" }).click();
    await expect(page.getByRole("table", { name: "도구" }).locator('[data-tool="list_cards"]')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("console-oauth-connected.png") });
});

test("콘솔의 사이드바는 내 앱 · 커넥터 · 개발자 프로필이고, 심사자에게는 심사가 더 선다", async ({ page }) =>
{
    await page.goto("/apps");

    const nav = page.locator('[data-slot="sidebar"]');

    await expect(nav.getByRole("link", { name: "내 앱" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "커넥터" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "개발자 프로필" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "심사" })).toBeVisible();
});
