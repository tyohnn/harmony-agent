import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import JSZip from "jszip";

import { appWidgets, idle, openProjectWithTeam } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 9단계(앱에게 더 주기)의 완료 조건. 본보기 앱을 플러그인(zip)으로 올려(2026-11-18, 매니페스트를 붙여 넣던 창은 걷었다) 동의 화면에서 권한을 선택해 설치하고, 배포가 연 세션의 앱 화면이 키로 배포의
 * 메모리 · 프로젝트 드라이브 · 받은편지함을 호출하며, 거둔 권한은 해요체 거절로 돌아오고, 개발자 기록은 가명이다.
 *
 * ⚠ 앱 번호는 `sample-todo` 다. 배포된 에이전트가 실행되는 앱의 테이프(`recordings/app-cards`)의 도구와 화면이 그 번호로 서기 때문이다. 배포된 에이전트의 세션은 붙인 앱만 실으므로 그 배포된 에이전트에 앱을 붙인다. 앱 e2e
 *    (`apps.spec.ts`)도 같은 번호를 같은 매니페스트로 설치하고 함께 실행된다. 매니페스트만 보낸 그 설치는 동의를 바꾸지 않으므로 이 테스트가
 *    선택한 동의가 남는다. 그 테스트가 쓰는 대화 읽기는 끄지 않는다.
 * ⚠ 받은편지함과 DB 는 실행마다 쌓인다. 단언은 이 테스트가 만든 배포된 에이전트 · 프로젝트 · 세션으로 좁힌다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록을 화면으로 보여 줘";

const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read", "memory.read", "memory.write", "drive.read", "drive.write", "notify", "schedule"],
};

/** 본보기 앱을 담은 플러그인 ZIP(Agent Plugins 포터블 형식). 웹훅은 업로드한 플러그인에 없어 싣지 않는다 */
const pluginZip = async (): Promise<Buffer> =>
{
    const zip = new JSZip();

    zip.file("plugin.json", JSON.stringify({ name: MANIFEST.id, version: "1.0.0", extensions: { "os-playground": { displayName: MANIFEST.name, permissions: MANIFEST.permissions } } }));
    zip.file("mcp.json", JSON.stringify({ mcpServers: { todo: { type: "streamable-http", url: MANIFEST.server.url } } }));

    return zip.generateAsync({ type: "nodebuffer" });
};

const AGENT_MEMORY_LOCKED = "에이전트 메모리는 정리기와 조직 소유자만 고쳐요. 앱은 읽기만 할 수 있어요.";
const MEMORY_DENIED = "이 앱에는 「메모리 쓰기」 권한이 없어요. 앱의 권한에서 허용해 주세요.";
const SCHEDULE_DENIED = "이 앱에는 「재실행」 권한이 없어요. 앱의 권한에서 허용해 주세요.";

const board = (page: Page): Locator => appWidgets(page).and(page.locator('[data-flavor="mcp-app"]')).first();

/** 화면의 문서. 다른 출처의 샌드박스 프록시(바깥 iframe) 안의 안쪽 iframe 이다(7b-1) */
const viewOf = (widget: Locator): FrameLocator => widget.locator("iframe").contentFrame().locator("iframe").contentFrame();

/** 허용한 권한은 앱 상세의 권한 탭 › 「권한 관리」 창에서 본다(줄에는 배지 · 권한 메뉴가 서지 않는다). 창을 열고 그 창을 돌려준다 */
const openGrants = async (page: Page): Promise<Locator> =>
{
    await page.goto("/apps/sample-todo/permissions");
    await page.getByRole("button", { name: "권한 관리" }).click();

    return page.getByRole("dialog");
};

test.describe("앱에게 더 주기", () =>
{
    test("동의 화면에서 선택한 권한으로 설치하면 앱 화면이 배포의 메모리와 프로젝트 드라이브에 쓰고 사람들에게 알리며, 거둔 권한은 해요체 거절이고, 개발자 기록은 가명이다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const deploymentName = `카드 정리 비서 ${stamp}`;

        // 1. 「추가 ▾」 › 「플러그인 업로드」로 ZIP 을 올리면 청한 권한마다 켜진 단추가 서고, 끈 권한은 허용하지 않고 추가한다
        await page.goto("/apps/mine");
        await page.getByRole("button", { name: "추가" }).click();
        await expect(page.getByRole("menuitem")).toHaveText(["플러그인 업로드", "커스텀 커넥터 추가"]);
        await page.getByRole("menuitem", { name: "플러그인 업로드" }).click();
        await page.getByLabel("ZIP 파일").setInputFiles({ name: "sample-todo.zip", mimeType: "application/zip", buffer: await pluginZip() });
        await page.getByRole("button", { name: "업로드" }).click();

        const dialog = page.getByRole("dialog");
        const consent = dialog.getByRole("list", { name: "권한" });

        await expect(dialog.getByRole("heading", { name: "할 일 카드에 허용할 권한" })).toBeVisible();
        await expect(consent.getByRole("switch")).toHaveCount(7);
        await expect(consent.getByText("앱을 호출한 에이전트의 메모리에 메모를 남기려 해요. 에이전트 메모리는 정리기와 조직 소유자만 고쳐서 지금은 쓰지 못해요.")).toBeVisible();

        for (const name of ["대화 읽기", "메모리 읽기", "메모리 쓰기", "드라이브 읽기", "드라이브 쓰기", "알림 보내기", "재실행"])
        {
            await expect(consent.getByRole("switch", { name })).toBeChecked();
        }

        await consent.getByRole("switch", { name: "재실행" }).click();
        await expect(consent.getByRole("switch", { name: "재실행" })).not.toBeChecked();
        await page.screenshot({ path: test.info().outputPath("consent.png") });
        await dialog.getByRole("button", { name: "추가", exact: true }).click();
        await expect(dialog).toHaveCount(0);

        const grants = await openGrants(page);

        await expect(grants.getByRole("switch", { name: "메모리 쓰기" })).toBeChecked();
        await expect(grants.getByRole("switch", { name: "재실행" })).not.toBeChecked();
        await page.keyboard.press("Escape");
        await expect(grants).toHaveCount(0);

        // 2. 배포된 에이전트 하나를 프로젝트에 초대하고, 앱의 테이프의 첫 메시지로 지금 실행한다
        const agent = (await (await request.post("/api/agents", {
            data: { name: `할 일 비서 ${stamp}`, model: { id: "claude-opus-5-5" }, tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }], mcp_servers: [], skills: [], hooks: [] },
        })).json()) as { readonly id: string };
        const deployment = (await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name: deploymentName, initialMessage: PROMPT } })).json()) as { readonly id: string };
        const project = await openProjectWithTeam(request, { name: `장보기 ${stamp}` });

        expect((await request.post(`/api/projects/${project.id}/invitees`, { data: { invitee: { type: "instance", instanceId: deployment.id } } })).status()).toBe(201);

        const started = (await (await request.post(`/api/deployments/${deployment.id}/run`)).json()) as { readonly id: string };

        await page.goto(`/sessions/${started.id}`);
        await idle(page);

        const view = viewOf(board(page));

        await expect(view.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

        // 3. 메모리: 앱은 에이전트 메모리를 읽기만 한다. 쓰려 하면 해요체로 거절된다(보안 리뷰 2026-11-06, 정리기와 조직 소유자만 고친다)
        await view.getByRole("button", { name: "취향 기억하기" }).click();
        await expect(view.getByRole("status")).toHaveText(AGENT_MEMORY_LOCKED);

        const memory = (await (await request.get(`/api/instances/${deployment.id}/memory`)).json()) as { readonly memories: ReadonlyArray<{ readonly path: string }> };

        expect(memory.memories.map((row) => row.path)).not.toContain("memory/apps/sample-todo/preferences.md");

        // 4. 드라이브: 배포된 에이전트가 초대받은 프로젝트 공간에 카드 목록을 쓰고, 버전의 쓴 이는 앱이다. 「지금 실행」은 배포된 에이전트의 실행이라 조직의 누구나 보는
        //    대화로 셈한다(2026-11-06)
        await view.getByRole("button", { name: "드라이브에 저장" }).click();
        await expect(view.getByRole("status")).toHaveText(`「장보기 ${stamp}」에 카드 목록을 저장했어요.`);

        const file = (await (await request.get(`/api/drive/file?space=${encodeURIComponent(`project:${project.id}`)}&path=${encodeURIComponent("할-일-카드.md")}`)).json()) as { readonly content: string; readonly by: string };

        expect(file).toMatchObject({ by: "앱" });
        expect(file.content).toContain("우유 사기");

        // 5. 알림: 받은편지함에 앱의 이름으로 선다
        await view.getByRole("button", { name: "사람들에게 알리기" }).click();
        await expect(view.getByRole("status")).toHaveText("사람들에게 알렸어요.");

        // 6. 설치할 때 끈 권한은 해요체 거절로 돌아온다
        await view.getByRole("button", { name: "내일 다시 깨우기" }).click();
        await expect(view.getByRole("status")).toHaveText(SCHEDULE_DENIED);

        await page.goto("/inbox");

        const notice = page.getByRole("list", { name: "받은 알림" }).getByRole("listitem").filter({ hasText: "할 일 카드를 정리했어요" }).first();

        await expect(notice).toContainText("할 일 카드 ·");
        await expect(notice).toHaveAttribute("data-unread", "true");
        await page.screenshot({ path: test.info().outputPath("inbox.png") });
        await notice.getByRole("button", { name: "읽음으로 표시" }).click();
        await expect(notice).toHaveAttribute("data-unread", "false");

        // 7. 최근에 한 일에는 허용과 거절이 함께 남는다. 메모리 쓰기를 거두면 이미 화면에 있던 키로 호출한 다음 요청부터 거절된다
        const manage = await openGrants(page);

        await expect(manage.getByRole("heading", { name: "할 일 카드 권한" })).toBeVisible();
        await expect(manage.getByRole("switch", { name: "재실행" })).not.toBeChecked();
        await expect(manage.getByRole("region", { name: "최근에 한 일" }).getByRole("listitem").filter({ hasText: "재실행 요청" }).first()).toContainText("거절");
        await expect(manage.getByRole("region", { name: "최근에 한 일" }).getByRole("listitem").filter({ hasText: "알림 보내기" }).first()).toContainText("허용");
        await manage.getByRole("switch", { name: "메모리 쓰기" }).click();
        await manage.getByRole("button", { name: "저장하기" }).click();
        await expect(manage).toHaveCount(0);
        await expect((await openGrants(page)).getByRole("switch", { name: "메모리 쓰기" })).not.toBeChecked();
        await page.keyboard.press("Escape");

        await page.goto(`/sessions/${started.id}`);
        await idle(page);
        await viewOf(board(page)).getByRole("button", { name: "취향 기억하기" }).click();
        await expect(viewOf(board(page)).getByRole("status")).toHaveText(MEMORY_DENIED);

        // 8. 개발자 기록은 이 세션을 싣되 사람과 에이전트를 가명으로 적고, 화면이 호출한 도구와 거절된 API 를 센다
        const records = (await (await request.get("/api/developer/apps/sample-todo/records")).json()) as {
            readonly pseudonymized: boolean;
            readonly sessions: ReadonlyArray<{ readonly session_id: string; readonly agent?: string }>;
            readonly usage: { readonly tools: ReadonlyArray<{ readonly tool: string; readonly by_widget: number }>; readonly api: ReadonlyArray<{ readonly api: string; readonly denied: number }> };
        };
        const mine = records.sessions.find((session) => session.session_id === started.id);

        expect(records.pseudonymized).toBe(true);
        expect(mine?.agent).toMatch(/^에이전트-[0-9a-f]{6}$/);
        expect(JSON.stringify(records)).not.toContain(deploymentName);
        expect(records.usage.tools).toContainEqual(expect.objectContaining({ tool: "remember_preference", by_widget: expect.any(Number) }));
        expect(records.usage.api.find((row) => row.api === "memory.write")?.denied ?? 0).toBeGreaterThanOrEqual(1);

        // 다음 실행과 앱 e2e 를 위해 동의를 되돌린다(대화 읽기는 처음부터 켜 두었다)
        expect((await request.put("/api/apps/sample-todo/grants", { data: { permissions: MANIFEST.permissions } })).status()).toBe(200);
    });
});
