import { expect, test, type APIRequestContext } from "@playwright/test";

import { ME } from "./auth";
import { transcript } from "./helpers";

/**
 * 10c-5 의 코디네이터의 채널 세션(채널마다 하나). 팀장이 있는 팀 채널에 멘션 없이 남긴 말은 팀장의 채널 세션이 받아 그 메시지의 스레드에 팀장의 말로
 * 답하고, 팀원이 `thread_done` 으로 스레드를 끝내면 팀장의 채널 세션이 곧바로 깨어 결과를 받는다. 테이프 `recordings/channel-coordinator` 로 돈다.
 *
 * ⚠ 테이프는 도구를 진짜로 돌린다. 팀장 · 카피의 차례는 모델의 답만 테이프에서 오고 `thread_done` · 채널 읽기는 지금의 장부에서 돈다(2026-11-10).
 *    모델이 도구에 실은 팀의 번호는 테이프에 이름표로 적혀 재생할 때 지금의 번호로 바뀐다. 이름과 순서가 뜰 때와 같도록 테스트마다 새 조직에
 *    「마케팅」 팀 · 「팀장」 · 「카피」를 세운다(시나리오의 `org: "fresh"`).
 * ⚠ 날짜별 일지는 걷었다(2026-11-06). 스레드가 끝나도 채널 공간에 일지 파일이 서지 않는다.
 */
const ASK = "이번 주에 할 일을 한 줄로 정리해 줘";
const BRIEF = "가을 캠핑 광고 카피를 한 줄만 써서 답해 줘. 다 쓰면 그 한 줄을 결과로 thread_done 을 불러 끝내 줘. 다른 도구는 쓰지 마.";
const RESULT = "가을 캠핑, 별빛 아래 가장 깊은 쉼을";

const BLANK = {
    model: { id: "claude-haiku-5-5" },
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

test.describe("코디네이터의 채널 세션", () =>
{
    // ⚠ 알림 한 줄의 시각은 채널의 시간대(기본 Asia/Seoul)로 센다. 브라우저도 같은 시간대로 돌려 날짜 알약이 어긋나지 않게 한다
    test.use({ timezoneId: "Asia/Seoul" });

    test("멘션 없는 말은 팀장의 채널 세션이 받아 그 스레드에 팀장의 말로 답하고, 팀원이 스레드를 끝내면 끝난 한 줄과 일지가 서며 팀장이 깨어 결과를 받는다. 사람이 완료를 누를 수도 있다", async ({ page }) =>
    {
        // ⚠ 새 조직으로 옮긴다(조직 쿠키는 이 테스트의 문맥에만 실린다). 시나리오처럼 「마케팅」 팀에 팀장과 카피를 둔다
        const request = page.request;

        expect((await request.post("/api/orgs", { data: { name: `채널 세션 ${crypto.randomUUID().slice(0, 8)}` } })).ok()).toBe(true);

        const lead = await deploy(request, "팀장");
        const copy = await deploy(request, "카피");
        const team = await (await request.post("/api/teams", { data: { name: "마케팅", visibility: "public" } })).json() as { id: string };

        for (const instanceId of [lead, copy])
        {
            expect((await request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "instance", instanceId } } })).ok()).toBe(true);
        }

        expect((await request.put(`/api/teams/${team.id}/lead`, { data: { instanceId: lead } })).ok()).toBe(true);

        // 아직 채널 세션이 없어 채널 머리에 「팀 코디네이터」가 서지 않는다
        await page.goto(`/teams/${team.id}`);
        await expect(page.locator('[data-slot="channel-header"]').getByRole("button", { name: "팀 코디네이터 세션 열기", exact: true })).toHaveCount(0);

        // 멘션 없이 남긴 말은 그 메시지 아래 스레드 세션을 열지 않고 팀장의 채널 세션이 받는다. 팀장의 답은 그 스레드에 팀장의 말로 선다
        await page.getByRole("textbox", { name: "메시지" }).fill(ASK);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");

        const thread = page.getByRole("region", { name: "스레드" });
        const lines = thread.locator('[data-slot="coordinator-lines"]');

        await expect(thread.getByRole("group", { name: "답하는 에이전트" }).getByRole("button", { name: /^팀장/ })).toBeVisible();
        await expect(lines.locator('li[data-role="human"]')).toContainText(ASK);
        await expect(lines.locator('li[data-role="coordinator"]')).toContainText("이번 주 할 일은 아직 정해진 것이 없어서");
        await expect(page.locator('[data-slot="channel-header"]').getByRole("button", { name: "팀 코디네이터 세션 열기", exact: true })).toBeVisible();

        // 팀원을 멘션하면 그 스레드 세션이 열리고, 팀원이 thread_done 을 부르면 「완료했어요: …」와 끝난 한 줄이 선다
        await page.getByRole("textbox", { name: "메시지" }).fill(`@카피 ${BRIEF}`);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");
        await expect(thread.getByText(`완료했어요: ${RESULT}`, { exact: false })).toBeVisible();
        await expect(thread.locator('[data-slot="thread-done"]')).toContainText(`완료 · 카피 · ${RESULT}`);
        await expect(thread.getByRole("button", { name: "완료하기", exact: true })).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("channel-session.png") });

        // 날짜별 일지는 걷어 채널 공간에 일지 파일이 서지 않는다
        const files = page.getByRole("navigation", { name: "파일" });

        await page.getByRole("tab", { name: "파일 및 링크" }).click();
        await expect(files.getByRole("button", { name: ".channel" })).toHaveCount(0);
        await page.getByRole("tab", { name: "메시지" }).click();

        // 사람이 첫 스레드에서 「완료하기」를 누르면 끝난 한 줄이 선다
        const feed = await (await request.get(`/api/channels/team/${team.id}`)).json() as { posts: ReadonlyArray<{ id: string; text: string }> };
        const asked = feed.posts.find((post) => post.text === ASK)?.id ?? "";

        await page.goto(`/teams/${team.id}?thread=${asked}`);
        await thread.getByRole("button", { name: "완료하기", exact: true }).click();
        await expect(thread.locator('[data-slot="thread-done"]')).toHaveText(`완료 · ${ME.name} 님`);

        // 채널 머리의 「팀 코디네이터」는 채널 세션 하나로 간다. 사람이 남긴 말은 남긴 사람을 달고, 스레드가 끝났다는 알림과 그 알림으로 깨운 차례가 선다
        await page.locator('[data-slot="channel-header"]').getByRole("button", { name: "팀 코디네이터 세션 열기", exact: true }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);

        const channelSession = page.url().split("/").at(-1) ?? "";

        await expect(transcript(page).locator('[data-slot="left-by"]').first()).toHaveText(ME.name);
        await expect(transcript(page)).toContainText("카피가 ");
        await expect(transcript(page)).toContainText(`${ME.name} 님이 스레드를 완료했어요`);
        await expect(transcript(page)).toContainText(`이 스레드는 ${ME.name} 님이 완료로 표시했습니다`);

        // 채널 세션은 DM 과 「최근 세션」에 서지 않는다
        await expect(page.locator(`[data-slot="home-layer"] a[href="/sessions/${channelSession}"]`)).toHaveCount(0);
    });
});
