import { expect, test, type APIRequestContext } from "@playwright/test";

import { ME } from "./auth";
import { transcript } from "./helpers";

/**
 * 10c-5 의 코디네이터의 채널 세션(채널마다 하나). 팀장이 있는 팀 채널에 멘션 없이 남긴 말은 팀장의 채널 세션이 받아 그 메시지의 스레드에 팀장의 말로
 * 답하고, 팀원이 `thread_done` 으로 스레드를 끝내면 그날 일지에 한 줄이 서며 팀장의 채널 세션이 곧바로 깨어 결과를 받는다. 실물 녹취 둘을 재생한다.
 * `20261105-213334`(팀장의 채널 세션: 사람의 말에 답한 차례와 깨어나 요약을 고친 차례)와 `20261105-213338`(카피의 스레드: thread_done)이다.
 *
 * ⚠ 재생은 차례마다 같은 말로 녹취의 차례를 찾는다. 채널 세션의 첫 말은 사람이 남긴 말, 둘째는 늘 같은 깨우는 말이다.
 * ⚠ `thread_done` 은 재생에서도 처리기를 다시 부르는 도구라 이 테스트가 만든 스레드가 끝남이 되고 팀장이 깨어난다. `summary_update` 는 다시 부르지 않아
 *    요약 파일은 서지 않는다.
 * ⚠ 일지의 날짜는 채널의 시간대(설정이 없으면 서울)로 센다.
 */
const ASK = "이번 주에 할 일을 한 줄로 알려 줘";
const BRIEF = "가을 캠핑 광고 카피를 한 줄만 써서 답해 줘. 다 쓰면 그 한 줄을 결과로 thread_done 을 불러 끝내 줘. 다른 도구는 쓰지 마.";
const RESULT = "가을 캠핑, 별빛 아래 가장 따뜻한 밤을";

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

const seoulDay = (): string =>
{
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((part) => [part.type, part.value]));

    return `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
};

test.describe("코디네이터의 채널 세션", () =>
{
    // ⚠ 일지의 날짜는 채널의 시간대(기본 Asia/Seoul)로 센다. 브라우저도 같은 시간대로 돌려 날짜 알약이 어긋나지 않게 한다
    test.use({ timezoneId: "Asia/Seoul" });

    test("멘션 없는 말은 팀장의 채널 세션이 받아 그 스레드에 팀장의 말로 답하고, 팀원이 스레드를 끝내면 끝난 한 줄과 일지가 서며 팀장이 깨어 결과를 받는다. 사람이 완료를 누를 수도 있다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const lead = await deploy(request, `팀장 ${stamp}`);
        const copy = await deploy(request, `카피 ${stamp}`);
        const team = await (await request.post("/api/teams", { data: { name: `채널 ${stamp}` } })).json() as { id: string };

        for (const instanceId of [lead, copy])
        {
            expect((await request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "instance", instanceId } } })).ok()).toBe(true);
        }

        expect((await request.put(`/api/teams/${team.id}/lead`, { data: { instanceId: lead } })).ok()).toBe(true);

        // 아직 채널 세션이 없어 채널 머리에 「팀장」이 서지 않는다
        await page.goto(`/teams/${team.id}`);
        await expect(page.locator('[data-slot="channel-header"]').getByRole("link", { name: "팀장 세션 열기", exact: true })).toHaveCount(0);

        // 멘션 없이 남긴 말은 그 메시지 아래 스레드 세션을 열지 않고 팀장의 채널 세션이 받는다. 팀장의 답은 그 스레드에 팀장의 말로 선다
        await page.getByRole("textbox", { name: "메시지" }).fill(ASK);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");

        const thread = page.getByRole("region", { name: "스레드" });
        const lines = thread.locator('[data-slot="coordinator-lines"]');

        await expect(thread.getByRole("group", { name: "답하는 에이전트" }).getByRole("button", { name: new RegExp(`팀장 ${stamp}`) })).toBeVisible();
        await expect(lines.locator('li[data-role="human"]')).toContainText(ASK);
        await expect(lines.locator('li[data-role="coordinator"]')).toContainText("가을 캠핑 인스타그램 광고 카피");
        await expect(page.locator('[data-slot="channel-header"]').getByRole("link", { name: "팀장 세션 열기", exact: true })).toBeVisible();

        // 팀원을 멘션하면 그 스레드 세션이 열리고, 팀원이 thread_done 을 부르면 「완료했어요: …」와 끝난 한 줄이 선다
        await page.getByRole("textbox", { name: "메시지" }).fill(`@카피 ${stamp} ${BRIEF}`);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");
        await expect(thread.getByText(`완료했어요: ${RESULT}`, { exact: false })).toBeVisible();
        await expect(thread.locator('[data-slot="thread-done"]')).toContainText(`완료 · 카피 ${stamp} · ${RESULT}`);
        await expect(thread.getByRole("button", { name: "완료하기", exact: true })).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("channel-session.png") });

        // 그날 일지에 끝낸 이와 결과를 단 한 줄이 선다
        const day = seoulDay();
        const files = page.getByRole("navigation", { name: "파일" });

        await page.getByRole("tab", { name: "파일 및 링크" }).click();
        await files.getByRole("button", { name: ".channel" }).click();
        await files.getByRole("button", { name: "요약", exact: true }).click();
        await files.getByRole("button", { name: `${day}.md` }).click();
        await expect(page.getByRole("region", { name: `.channel/요약/${day}.md` }).getByLabel("파일 내용")).toContainText(`) · 카피 ${stamp} · 결과: ${RESULT}`);
        await page.getByRole("tab", { name: "메시지" }).click();

        // 사람이 첫 스레드에서 「완료하기」를 누르면 끝난 한 줄이 선다
        const feed = await (await request.get(`/api/channels/team/${team.id}`)).json() as { posts: ReadonlyArray<{ id: string; text: string }> };
        const asked = feed.posts.find((post) => post.text === ASK)?.id ?? "";

        await page.goto(`/teams/${team.id}?thread=${asked}`);
        await thread.getByRole("button", { name: "완료하기", exact: true }).click();
        await expect(thread.locator('[data-slot="thread-done"]')).toHaveText(`완료 · ${ME.name} 님`);

        // 채널 머리의 「팀장」은 채널 세션 하나로 간다. 사람이 남긴 말은 남긴 사람을 달고, 스레드가 끝났다는 알림과 그 알림으로 깨운 차례가 선다
        await page.locator('[data-slot="channel-header"]').getByRole("link", { name: "팀장 세션 열기", exact: true }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);

        const channelSession = page.url().split("/").at(-1) ?? "";

        await expect(transcript(page).locator('[data-slot="left-by"]').first()).toHaveText(ME.name);
        await expect(transcript(page)).toContainText(`카피 ${stamp}가 `);
        await expect(transcript(page)).toContainText(`${ME.name} 님이 스레드를 완료했어요`);
        await expect(transcript(page)).toContainText("채널 요약에서 이 작업을");

        // 채널 세션은 DM 과 「최근 세션」에 서지 않는다
        await expect(page.locator(`[data-slot="home-layer"] a[href="/sessions/${channelSession}"]`)).toHaveCount(0);
    });
});
