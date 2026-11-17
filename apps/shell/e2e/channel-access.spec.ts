import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, ME, SEED_PASSWORD } from "./auth";
import { approveIn, README } from "./helpers";

/**
 * 조직 안의 채널 접근(12b). 같은 조직의 두 사람, 「나」(소유자)와 「동료」(구성원)로 잰다.
 *
 * - 비공개 채널과 남의 프로젝트(그 세션)는 동료의 목록에 없고 상세는 404 다(프로젝트는 연 사람만 본다, 2026-11-17).
 * - 공개 채널은 동료가 구성원이 아니어도 보고, 「참여하기」로 한 번에 들어온다.
 * - 나가 시작한 턴의 승인 카드는 동료에게 단추 없이 기다리는 중으로만 선다.
 *
 * ⚠ 「나」는 소유자라 비공개 팀 채널을 본다(12b 가 바꾸지 않은 규칙). 그래서 보지 못하는 쪽은 늘 동료로 잰다.
 * ⚠ 동료는 제 브라우저 문맥으로 들어간다. 다른 테스트가 쓰는 「나」의 상태를 바꾸지 않는다.
 */
const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }],
    mcp_servers: [],
    skills: [],
    hooks: [],
};

const json = async <T>(response: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await response).json()) as T;

/** 새 브라우저 문맥에 그 계정으로 들어간다 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

const ids = async (page: Page, url: string): Promise<ReadonlyArray<string>> => (await json<ReadonlyArray<{ id: string }>>(page.request.get(url))).map((row) => row.id);

test.describe("조직 안의 채널 접근", () =>
{
    test("같은 조직의 동료에게 비공개 채널과 남의 프로젝트 · 그 세션은 보이지 않고, 공개 채널은 들어갈 수 있으며, 남이 시작한 턴의 승인 단추가 없다", async ({ page, browser }) =>
    {
        const stamp = Date.now();
        const request = page.request;
        const secret = await json<{ id: string }>(request.post("/api/teams", { data: { name: `기밀 ${stamp}`, visibility: "private" } }));
        const open = await json<{ id: string }>(request.post("/api/teams", { data: { name: `공개 ${stamp}` } }));
        const agent = await json<{ id: string }>(request.post("/api/agents", { data: { name: `리서처 ${stamp}`, ...BLANK } }));
        const deployment = await json<{ id: string }>(request.post(`/api/agents/${agent.id}/instances`, { data: { name: `리서처 ${stamp}` } }));
        // ⚠ DM 은 걷었다(2026-11-17). 나만 보는 대화는 내가 연 프로젝트 안의 세션이다
        const mine = await json<{ id: string }>(request.post("/api/projects", { data: { name: `내 프로젝트 ${stamp}` } }));

        expect((await request.post(`/api/projects/${mine.id}/invitees`, { data: { invitee: { type: "instance", instanceId: deployment.id } } })).status()).toBe(201);

        const dm = await json<{ id: string }>(request.post("/api/sessions", { data: { text: `나만 보는 말 ${stamp}`, instanceId: deployment.id, projectId: mine.id } }));

        expect((await request.post(`/api/teams/${open.id}/members`, { data: { member: { type: "instance", instanceId: deployment.id } } })).ok()).toBe(true);

        // 나가 공개 채널에서 연 턴은 승인을 기다린다
        const posted = await json<{ id: string; sessionId: string }>(request.post(`/api/channels/team/${open.id}`, { data: { text: `@리서처 ${stamp} ${README}`, options: { mode: "default" } } }));

        const colleague = await signedIn(browser, COLLEAGUE.email);

        // 비공개 채널과 남의 프로젝트 · 그 세션은 목록에 없고 상세는 404 다
        expect(await ids(colleague, "/api/teams")).not.toContain(secret.id);
        expect((await colleague.request.get(`/api/teams/${secret.id}`)).status()).toBe(404);
        expect((await colleague.request.get(`/api/channels/team/${secret.id}`)).status()).toBe(404);
        expect(await ids(colleague, "/api/projects")).not.toContain(mine.id);
        expect(await ids(colleague, "/api/sessions")).not.toContain(dm.id);
        expect((await colleague.request.get(`/api/sessions/${dm.id}`)).status()).toBe(404);

        await colleague.goto(`/teams/${secret.id}`);
        await expect(colleague.getByText("삭제됐거나 볼 수 없는 팀이에요.")).toBeVisible();

        await colleague.goto(`/sessions/${dm.id}`);
        await expect(colleague.getByText("세션을 찾을 수 없어요", { exact: false })).toBeVisible();

        // 공개 채널은 구성원이 아니어도 보고, 에이전트를 멘션하려면 들어온다
        await colleague.goto(`/teams/${open.id}`);
        await expect(colleague.locator('[data-slot="channel-header"]').getByRole("heading", { name: `공개 ${stamp}` })).toBeVisible();

        const join = colleague.getByRole("region", { name: "채널 참여" });

        await expect(join).toBeVisible();
        await expect(colleague.getByRole("textbox", { name: "메시지" })).toHaveCount(0);
        expect((await colleague.request.post(`/api/channels/team/${open.id}`, { data: { text: "끼어들기" } })).status()).toBe(403);
        await join.getByRole("button", { name: "참여하기", exact: true }).click();
        await expect(colleague.getByRole("textbox", { name: "메시지" })).toBeVisible();
        await expect(join).toHaveCount(0);

        // 나가 시작한 턴의 승인 카드는 동료에게 기다리는 중으로만 선다
        await colleague.goto(`/teams/${open.id}?thread=${posted.id}`);

        const thread = colleague.getByRole("region", { name: "스레드" });
        const card = thread.locator('[data-slot="approval"]');

        await expect(card).toBeVisible();
        await expect(card.getByRole("status")).toHaveText(`${ME.name} 님의 승인을 기다리고 있어요.`);
        await expect(card.getByRole("button", { name: "허용", exact: true })).toHaveCount(0);

        // 시작한 사람이 승인하면 턴이 이어지고, 동료의 스레드 칸에도 답이 선다. 서버가 막는 것은 커널 테스트(approvals.test.ts)가 잰다
        await page.goto(`/teams/${open.id}?thread=${posted.id}`);
        await approveIn(page.getByRole("region", { name: "스레드" }));
        await expect(thread.locator('[data-slot="markdown"]').last()).toBeVisible({ timeout: 15_000 });

        await colleague.context().close();
    });
});
