import { expect, test, type APIRequestContext } from "@playwright/test";

import { transcript } from "./helpers";

/**
 * 10c-4 의 말 전하기. 팀원의 스레드에서 팀원이 `coordinator_send` 로 팀장에게 묻고, 팀장의 채널 세션(10c-5 부터 채널마다 하나)이 그 말을 받아
 * 다른 팀원에게 넘기는 장면을 실물 녹취 둘로 재생한다. `20261105-101839`(카피의 스레드)와 `20261105-101844`(팀장의 채널 세션: thread_open · thread_send)다.
 *
 * ⚠ `coordinator_send` 는 재생에서도 처리기를 다시 부르는 도구라(`replays`) 이 테스트가 만든 팀장의 채널 세션이 녹취의 말로 열리고, 그
 *    세션이 차례마다 같은 말로 둘째 녹취의 차례를 찾는다. `thread_open` · `thread_send` 는 채널 · 스레드 번호를 입력으로 받아 재생에서 다시 부르지 않는다.
 * ⚠ 「팀장에게 전했어요」 · 「카피에게 전했어요」의 이름은 녹취를 뜬 날의 도구 답에 적힌 이름이다.
 */
const ASK = "가을 캠핑 광고 카피를 쓰기 전에 20대 캠핑 인구 근거가 필요해. 코디네이터에게 리서처한테서 근거를 받아 달라고 전해 줘. 카피는 아직 쓰지 마.";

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

test.describe("말 전하기", () =>
{
    // ⚠ 일지의 날짜는 채널의 시간대(기본 Asia/Seoul)로 센다. 브라우저도 같은 시간대로 돌려 날짜 알약이 어긋나지 않게 한다
    test.use({ timezoneId: "Asia/Seoul" });

    test("팀원이 스레드에서 팀장에게 전하면 그 스레드에 「팀장에게 전했어요」와 팀장의 답이 서고, 채널 머리의 「팀 코디네이터」로 연 채널 세션에 「카피가 전했어요」를 단 말과 다른 팀원에게 넘긴 줄이 선다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const lead = await deploy(request, `팀장 ${stamp}`);
        const copy = await deploy(request, `카피 ${stamp}`);
        const research = await deploy(request, `리서처 ${stamp}`);
        const team = await (await request.post("/api/teams", { data: { name: `전하기 ${stamp}` } })).json() as { id: string };

        for (const instanceId of [lead, copy, research])
        {
            expect((await request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "instance", instanceId } } })).ok()).toBe(true);
        }

        expect((await request.put(`/api/teams/${team.id}/lead`, { data: { instanceId: lead } })).ok()).toBe(true);

        // 카피를 멘션하면 카피의 스레드가 열리고, 카피가 팀장에게 전했다는 줄이 그 스레드에 선다
        await page.goto(`/teams/${team.id}`);
        await page.getByRole("textbox", { name: "메시지" }).fill(`@카피 ${stamp} ${ASK}`);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");

        const thread = page.getByRole("region", { name: "스레드" });
        const answering = thread.getByRole("group", { name: "답하는 에이전트" });

        // 팀장의 답은 카피가 보낸 이 스레드에 팀장의 말로 선다(10c-5). 카피의 대화는 이름을 눌러 본다
        await expect(thread.locator('[data-slot="coordinator-lines"] li[data-role="coordinator"]')).toContainText("리서처에게 20대 캠핑 인구 근거 조사를 맡겼습니다");
        await expect(thread.locator('[data-slot="coordinator-lines"] li[data-role="relay"]')).toContainText(`카피 ${stamp}`);
        await answering.getByRole("button", { name: new RegExp(`카피 ${stamp}`) }).click();
        await expect(thread.getByText("채널 브리핑을 함께 보냈어요")).toBeVisible();
        await expect(thread.getByText("팀장에게 전했어요")).toBeVisible();

        // 그 말이 팀장의 채널 세션을 열어 채널 머리에 「팀 코디네이터」가 서고, 누르면 그 세션으로 간다
        await page.getByRole("button", { name: "팀 코디네이터 세션 열기", exact: true }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);

        const daySession = page.url().split("/").at(-1) ?? "";

        // 채널 세션에는 카피가 전한 말이 「카피 …이 전했어요」(이 · 가는 이름의 받침으로 고른다)를 달고 서고, 팀장이 다른 팀원에게 스레드를 열고
        // 카피에게 돌려보낸 줄이 선다
        await expect(transcript(page).locator("[data-slot=relayed-by]")).toContainText(new RegExp(`카피 ${stamp}[이가] 전했어요`));
        await expect(transcript(page)).toContainText("리서처에게 20대 캠핑 인구 근거");
        await expect(transcript(page)).toContainText("카피에게 전했어요");

        // 채널 세션은 DM 과 「최근 세션」에 서지 않는다
        await expect(page.locator(`[data-slot="home-layer"] a[href="/sessions/${daySession}"]`)).toHaveCount(0);
    });
});
