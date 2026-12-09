import { createHmac } from "node:crypto";

import { expect, test, type APIRequestContext } from "@playwright/test";

import { approveUntilIdle, README, transcript } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 앱 이벤트(2026-11-18, 프로젝트의 트리거). 「앱이 먼저 실행하기」를 MCP Events 로 한다: 에이전트 정의의 트리거에서 본보기 앱을 고르면 그 앱의
 * 이벤트 목록(`events/list`)이 선택 칸에 서고, 거기서 `card.added` 를 고르고 그 에이전트를 프로젝트에 더하면, 프로젝트 화면 「컨텍스트」 탭의 「트리거」에 앱 이벤트 줄이 꺼진 채 선다. 켜면 앱에 구독을 신청하고, 앱 화면이 아닌 곳에서
 * 카드가 생기면 앱이 서명해 보낸 이벤트가 그 에이전트를 그 줄의 말로 실행해 프로젝트의 「세션」 탭에 선다.
 *
 * ⚠ 본보기 앱을 `todo-events` 라는 번호로 따로 설치한다. 앱 e2e(`apps.spec.ts`)가 같은 서버를 `sample-todo` 로 설치하고 함께 실행되기
 *    때문에, 같은 번호로 다른 권한을 적으면 서로 덮는다.
 * ⚠ 줄의 말은 README 테이프(`recordings/readme-fix`)의 첫 메시지이다. 앱 이벤트가 연 세션은 그 테이프로 실행되고 첫 승인에서 기다린다.
 * ⚠ 줄은 테스트의 끝에서 끈다. DB(`.sessions/ledger`)는 실행마다 남으므로 끄지 않으면 다음 실행의 카드가 이 에이전트도 실행한다.
 * ⚠ 구독 신청 · 실패의 이유 · 꺼 둔 줄 · 권한을 거둔 앱 · 같은 번호 · 이벤트 목록을 못 읽는 이유는 커널 테스트(`packages/kernel/src/trigger-app-events.test.ts`)가,
 *    목록을 못 읽었거나 비었을 때 직접 적는 칸은 규칙 테스트(`apps/web/src/lib/appEvents.test.ts`)가 잰다.
 */
const MANIFEST = {
    id: "todo-events",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    permissions: ["agent.wake"],
};

const sign = (secret: string, id: string, body: string): Record<string, string> =>
{
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");

    return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` };
};

const subscriptionsOf = async (request: APIRequestContext): Promise<ReadonlyArray<{ readonly name: string; readonly url: string }>> =>
    ((await (await request.get(`${SAMPLE_APP_URL}/subscriptions`)).json()) as { readonly subscriptions: ReadonlyArray<{ readonly name: string; readonly url: string }> }).subscriptions;

const json = async <T>(response: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await response).json()) as T;

test.describe("앱 이벤트", () =>
{
    test("에이전트 정의에서 앱의 이벤트 목록으로 앱 이벤트를 고른 에이전트를 프로젝트에 더하고 그 줄을 켜면, 카드가 생길 때 그 에이전트의 세션이 「세션」 탭에 서고 틀린 서명은 받지 않으며 끄면 앱도 뗀다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `카드 정리 ${stamp}`;

        expect((await request.post("/api/apps", { data: MANIFEST })).status()).toBe(201);

        await page.goto("/agents/new");
        await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
        await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);

        const agentId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
        const triggers = page.getByRole("region", { name: "트리거" });

        await page.getByRole("region", { name: "일반" }).getByRole("textbox").first().fill(name);
        await triggers.getByRole("button", { name: "앱 이벤트 추가" }).click();

        const row = triggers.getByRole("group", { name: "트리거 1" });

        await expect(row).toContainText("앱 이벤트");
        await row.getByRole("combobox", { name: "앱" }).selectOption("todo-events");

        const picker = row.getByRole("combobox", { name: "이벤트" });

        await expect(picker).toContainText("card.added · 할 일 카드가 새로 생겼어요.");
        await expect(picker).toContainText("card.completed · 할 일 카드를 끝냈어요.");
        await picker.selectOption("card.added");
        await row.getByRole("textbox", { name: "보낼 메시지" }).fill(README);
        await page.getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(page.getByRole("dialog").filter({ hasText: "새 버전으로 저장했어요" })).toBeVisible();

        const deployment = await json<{ id: string }>(request.post(`/api/agents/${agentId}/instances`, { data: { name } }));
        const project = await json<{ id: string }>(request.post("/api/projects", { data: { name: `앱 이벤트 프로젝트 ${stamp}` } }));

        expect((await request.post(`/api/projects/${project.id}/invitees`, { data: { invitee: { type: "instance", instanceId: deployment.id } } })).status()).toBe(201);

        await page.goto(`/projects/${project.id}?tab=context`);

        const item = page.getByRole("listitem", { name: `${name} 앱 이벤트` });
        const toggle = item.getByRole("switch", { name: `${name} 앱 이벤트 켜기` });

        await expect(item).toContainText("todo-events · card.added");
        await expect(toggle).not.toBeChecked();
        // ⚠ 「컨텍스트」 탭은 서버가 그려 오므로 화면이 깨어나기 전에 누르면 놓친다. 켜질 때까지 다시 누른다
        await expect(async () =>
        {
            await toggle.click();
            await expect(toggle).toBeChecked({ timeout: 2000 });
        }).toPass();
        await expect(item.getByText("구독 중", { exact: true })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("app-events.png") });

        const listed = await json<{ triggers: ReadonlyArray<{ id: string; kind: string; instanceId: string }> }>(request.get(`/api/projects/${project.id}/triggers`));
        const triggerId = listed.triggers.find((each) => each.kind === "app_event" && each.instanceId === deployment.id)?.id ?? "";
        const callbackUrl = (await subscriptionsOf(request)).find((each) => each.url.includes(triggerId))?.url ?? "";

        expect(callbackUrl).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/api/triggers/${triggerId}/app-events$`));
        expect(await subscriptionsOf(request)).toContainEqual({ id: expect.any(String), name: "card.added", url: callbackUrl });

        const forged = JSON.stringify({ eventId: `forged_${stamp}`, name: "card.added", timestamp: new Date().toISOString(), data: {}, cursor: null });

        expect((await request.post(callbackUrl, { headers: sign(`whsec_${Buffer.alloc(32).toString("base64")}`, `forged_${stamp}`, forged), data: forged })).status()).toBe(401);

        // ⚠ 「우유 사기」로 시작하지 않는 이름이다. 앱 e2e 는 같은 앱 서버의 「우유 사기」 카드를 이름으로 찾는다
        const added = await json<{ deliveries: ReadonlyArray<{ status: number; url?: string }> }>(request.post(`${SAMPLE_APP_URL}/cards`, { data: { title: `달걀 사기 ${stamp}` } }));

        expect(added.deliveries.map((delivery) => delivery.status)).toContain(202);

        await toggle.click();
        await expect(toggle).not.toBeChecked();
        expect((await subscriptionsOf(request)).map((subscription) => subscription.url)).not.toContain(callbackUrl);

        // 「세션」 탭(오른쪽 칸의 처음 탭): 앱 이벤트가 연 세션은 프로젝트의 스레드 세션이라 그 에이전트의 이름으로 선다
        await page.goto(`/projects/${project.id}`);
        await page.getByRole("button", { name: new RegExp(`^${README}.*${name}`) }).first().click();
        await expect(page).toHaveURL(/[?&]session=[0-9a-f-]{36}/);

        const sessionId = new URL(page.url()).searchParams.get("session") ?? "";

        await page.goto(`/sessions/${sessionId}`);
        await expect(transcript(page)).toContainText(README);
        await expect(transcript(page)).toContainText("app-event.json");
        await approveUntilIdle(page);
    });
});
