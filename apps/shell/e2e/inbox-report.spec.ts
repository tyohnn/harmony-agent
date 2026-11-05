import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * 코디네이터의 받은편지함 보고(10c 의 `inbox.report`). 팀 채널에 사람이 아무도 부르지 않고 보고를 청하면 팀장의 채널 세션(10c-5)이 받아 실물
 * 녹취 `20261105-090646`(채널 요약을 보고 `inbox_report` 를 한 번 부른 차례, 뜰 때는 스레드 세션이었다)을 같은 말로 찾아 재생한다.
 *
 * ⚠ 재생은 도구를 돌리지 않지만 받은편지함 보고는 재생에서도 처리기를 다시 부르는 도구라(`replays`) 녹취의 제목 · 본문으로 지금의 팀장
 *    세션이 보고를 올린다. 채널 · 스레드는 그 세션과 그 차례를 연 말에서 찾으므로 이 테스트가 만든 채널과 그 메시지의 스레드를 가리킨다.
 * ⚠ 받은편지함은 실행마다 쌓인다. 단언은 이 테스트가 만든 팀장의 이름으로 좁힌다.
 */
const PROMPT = "오늘 정한 것과 내가 정해야 할 것을 받은편지함으로 보고해 줘";

const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }],
    mcp_servers: [],
    skills: [],
    hooks: [],
};

const deploy = async (request: APIRequestContext, name: string): Promise<string> =>
{
    const agent = await (await request.post("/api/agents", { data: { name, ...BLANK } })).json() as { id: string };
    const instance = await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name } })).json() as { id: string };

    return instance.id;
};

test.describe("받은편지함 보고", () =>
{
    test("팀 채널에 아무도 부르지 않고 보고를 청하면 팀장의 채널 세션이 받아 보고하고 그 답이 스레드에 팀장의 말로 서며, 받은편지함에 팀장이 보낸 보고가 그 스레드로 가는 링크와 함께 선다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const lead = await deploy(request, `팀장 ${stamp}`);
        const member = await deploy(request, `카피 ${stamp}`);
        const team = await (await request.post("/api/teams", { data: { name: `보고 ${stamp}` } })).json() as { id: string };

        for (const instanceId of [lead, member])
        {
            expect((await request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "instance", instanceId } } })).ok()).toBe(true);
        }

        expect((await request.put(`/api/teams/${team.id}/lead`, { data: { instanceId: lead } })).ok()).toBe(true);

        // 아무도 부르지 않은 말은 코디네이터인 팀장의 채널 세션이 받고, 녹취의 차례가 받은편지함에 올렸다고 답한 말이 그 메시지의 스레드에 선다
        await page.goto(`/teams/${team.id}`);
        await page.getByRole("textbox", { name: "메시지" }).fill(PROMPT);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");

        const thread = page.getByRole("region", { name: "스레드" });

        await expect(thread.locator('[data-slot="coordinator-lines"] li[data-role="coordinator"]')).toContainText("받은편지함에 보고를 올렸습니다");

        // 받은편지함에는 팀장이 보낸 보고가 읽지 않은 채로 서고, 「스레드 보기」가 그 스레드로 이어진다
        await page.goto("/inbox");

        const notice = page.getByRole("list", { name: "받은 알림" }).getByRole("listitem").filter({ hasText: `팀장 ${stamp}` });

        await expect(notice).toHaveCount(1);
        await expect(notice).toHaveAttribute("data-unread", "true");
        await expect(notice).toContainText("오늘 정한 것 1건, 사람이 정할 것 1건");
        await expect(notice).toContainText("가을엔 텐트 밖으로");
        await page.screenshot({ path: test.info().outputPath("inbox-report.png") });
        await notice.getByRole("link", { name: "스레드 보기" }).click();

        await expect(page).toHaveURL(new RegExp(`/teams/${team.id}\\?thread=[0-9a-f-]{36}$`));
        await expect(page.getByRole("region", { name: "스레드" }).getByText("받은편지함에 보고를 올렸습니다", { exact: false })).toBeVisible();
    });
});
