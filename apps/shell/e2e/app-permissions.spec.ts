import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { idle, openProjectWithTeam, transcript } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 9단계(앱에게 더 주기)의 완료 조건. 본보기 앱을 동의 화면에서 권한을 골라 설치하고, 배포가 연 세션의 앱 화면이 열쇠로 배포의
 * 메모리 · 프로젝트 드라이브 · 받은편지함을 부르며, 거둔 권한은 해요체 거절로 돌아오고, 개발자 기록은 가명이다.
 *
 * ⚠ 앱 번호는 `sample-todo` 다. 배포가 재생하는 앱 녹취(`recordings/20261105-024210.jsonl`)의 화면이 그 번호로 서기 때문이다. 앱 e2e
 *    (`apps.spec.ts`)도 같은 번호를 같은 매니페스트로 설치하고 함께 돈다. 매니페스트만 보낸 그 설치는 동의를 바꾸지 않으므로 이 테스트가
 *    고른 동의가 남는다. 그 테스트가 쓰는 대화 읽기는 끄지 않는다.
 * ⚠ 받은편지함과 장부는 실행마다 쌓인다. 단언은 이 테스트가 만든 배포 · 프로젝트 · 세션으로 좁힌다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록도 보여 줘";

const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read", "memory.read", "memory.write", "drive.read", "drive.write", "notify", "schedule"],
};

const MEMORY_DENIED = "이 앱에는 「메모리 쓰기」 권한이 없어요. 앱의 권한에서 허용해 주세요.";
const SCHEDULE_DENIED = "이 앱에는 「다시 깨우기」 권한이 없어요. 앱의 권한에서 허용해 주세요.";

const board = (page: Page): Locator => transcript(page).locator('[data-slot="app-widget"][data-flavor="mcp-app"]').first();

/** 화면의 문서. 다른 출처의 샌드박스 프록시(바깥 iframe) 안의 안쪽 iframe 이다(7b-1) */
const viewOf = (widget: Locator): FrameLocator => widget.locator("iframe").contentFrame().locator("iframe").contentFrame();

const installedRow = (page: Page): Locator => page.getByRole("list", { name: "설치한 앱" }).locator('[data-app="sample-todo"]');

test.describe("앱에게 더 주기", () =>
{
    test("동의 화면에서 고른 권한으로 설치하면 앱 화면이 배포의 메모리와 프로젝트 드라이브에 쓰고 사람들에게 알리며, 거둔 권한은 해요체 거절이고, 개발자 기록은 가명이다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const deploymentName = `카드 정리 비서 ${stamp}`;

        // 1. 매니페스트를 읽으면 청한 권한마다 켜진 단추가 서고, 끈 권한은 허용하지 않고 설치한다
        await page.goto("/apps");
        await page.getByRole("button", { name: "앱 설치" }).first().click();
        await page.getByRole("textbox", { name: "매니페스트" }).fill(JSON.stringify(MANIFEST));
        await page.getByRole("button", { name: "다음" }).click();

        const dialog = page.getByRole("dialog");
        const consent = dialog.getByRole("list", { name: "권한" });

        await expect(dialog.getByRole("heading", { name: "할 일 카드에 허용할 권한" })).toBeVisible();
        await expect(consent.getByRole("switch")).toHaveCount(7);
        await expect(consent.getByText("앱을 부른 에이전트의 메모리에 앱의 메모를 남겨요.")).toBeVisible();

        for (const name of ["대화 읽기", "메모리 읽기", "메모리 쓰기", "드라이브 읽기", "드라이브 쓰기", "알림 보내기", "다시 깨우기"])
        {
            await expect(consent.getByRole("switch", { name })).toBeChecked();
        }

        await consent.getByRole("switch", { name: "다시 깨우기" }).click();
        await expect(consent.getByRole("switch", { name: "다시 깨우기" })).not.toBeChecked();
        await page.screenshot({ path: test.info().outputPath("consent.png") });
        await dialog.getByRole("button", { name: "설치하기" }).click();
        await expect(dialog).toHaveCount(0);
        await expect(installedRow(page).getByText("메모리 쓰기", { exact: true })).toBeVisible();
        await expect(installedRow(page).getByText("다시 깨우기", { exact: true })).toHaveCount(0);

        // 2. 배포 하나를 프로젝트에 초대하고, 앱 녹취의 첫 말로 지금 실행한다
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

        // 3. 메모리: 앱의 폴더에 쓰고, 판의 쓴 이는 앱이다
        await view.getByRole("button", { name: "취향 기억하기" }).click();
        await expect(view.getByRole("status")).toHaveText("취향을 기억했어요.");

        const memory = (await (await request.get(`/api/instances/${deployment.id}/memory`)).json()) as { readonly memories: ReadonlyArray<{ readonly path: string; readonly content: string }>; readonly versions: ReadonlyArray<{ readonly path: string; readonly actor: string }> };

        // ⚠ 메모리는 그 배포의 에이전트 공간 memory/ 다(2026-11-06). 「지금 실행」으로 연 세션은 배포의 실행이라 조직의 대화로 셈해 그 공간에 쓴다
        expect(memory.memories).toContainEqual({ scope: "agent", path: "memory/apps/sample-todo/preferences.md", content: "# 취향\n\n카드는 아침에 정리해요.\n", updatedAt: expect.any(String) });
        expect(memory.versions).toContainEqual(expect.objectContaining({ path: "memory/apps/sample-todo/preferences.md", actor: "app:sample-todo" }));

        // 4. 드라이브: 배포가 초대받은 프로젝트 공간에 카드 목록을 쓰고, 판의 쓴 이는 앱이다. 「지금 실행」은 배포의 실행이라 조직의 누구나 보는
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

        // 7. 최근에 한 일에는 허용과 거절이 함께 남는다. 메모리 쓰기를 거두면 이미 화면에 있던 열쇠로 부른 다음 요청부터 거절된다
        await page.goto("/apps");
        await installedRow(page).getByRole("button", { name: "권한" }).click();

        const manage = page.getByRole("dialog");

        await expect(manage.getByRole("heading", { name: "할 일 카드 권한" })).toBeVisible();
        await expect(manage.getByRole("switch", { name: "다시 깨우기" })).not.toBeChecked();
        await expect(manage.getByRole("region", { name: "최근에 한 일" }).getByRole("listitem").filter({ hasText: "다시 깨우기 요청" }).first()).toContainText("거절");
        await expect(manage.getByRole("region", { name: "최근에 한 일" }).getByRole("listitem").filter({ hasText: "알림 보내기" }).first()).toContainText("허용");
        await manage.getByRole("switch", { name: "메모리 쓰기" }).click();
        await manage.getByRole("button", { name: "저장하기" }).click();
        await expect(manage).toHaveCount(0);
        await expect(installedRow(page).getByText("메모리 쓰기", { exact: true })).toHaveCount(0);

        await page.goto(`/sessions/${started.id}`);
        await idle(page);
        await viewOf(board(page)).getByRole("button", { name: "취향 기억하기" }).click();
        await expect(viewOf(board(page)).getByRole("status")).toHaveText(MEMORY_DENIED);

        // 8. 개발자 기록은 이 세션을 싣되 사람과 에이전트를 가명으로 적고, 화면이 부른 도구와 거절된 API 를 센다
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
