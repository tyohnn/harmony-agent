import { expect, test, type APIRequestContext } from "@playwright/test";

import { README, transcript } from "./helpers";
import { E2E_CRON_SECRET } from "./secrets";

/**
 * 10c-4 의 채널의 하루. 팀장이 있는 팀 채널에서 팀원을 @멘션하면 그 스레드 세션이 브리핑과 함께 열리고, 차례가 끝나면 커널이 그날 일지에
 * 한 줄만 쓰며 팀장을 깨우지 않는다. 하루 끝 정리는 그날 채널 세션의 차례로 가고, 그 세션은 실물 녹취 `20261105-101942`(그날 일지를 읽고
 * summary_update 로 요약을 고친 차례)를 재생한다.
 *
 * ⚠ 하루 끝은 채널의 설정(`.channel/설정.json`)이 정한다. 테스트는 매분으로 고친 뒤 시계 창구를 불러 그 자리에서 닫는다. e2e 서버 안의
 *    30초 시계도 함께 깨우므로 누가 먼저 잡든 채널 세션은 하나다.
 * ⚠ 재생에서는 도구가 돌지 않아 요약 파일은 서지 않는다. 캔버스 탭의 「요약」은 사람이 드라이브 창구로 쓴 요약으로 잰다.
 * ⚠ 일지의 날짜는 채널의 시간대(설정이 없으면 서울)로 센다. 서울의 밤 11시 50분 뒤에 돌리면 일지가 다음 날로 가서 닫히지 않는다.
 */
const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }],
    mcp_servers: [],
    skills: [],
    hooks: [],
};

const deploy = async (request: APIRequestContext, name: string): Promise<{ readonly agentId: string; readonly instanceId: string }> =>
{
    const agent = await (await request.post("/api/agents", { data: { name, ...BLANK } })).json() as { id: string };
    const instance = await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name } })).json() as { id: string };

    return { agentId: agent.id, instanceId: instance.id };
};

const seoulDay = (): string =>
{
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((part) => [part.type, part.value]));

    return `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
};

test.describe("채널의 하루", () =>
{
    // ⚠ 채널의 하루는 채널의 시간대(기본 Asia/Seoul)로 센다. 브라우저가 UTC 로 돌면 UTC 15시부터 24시 사이에 그날 줄이 「오늘」이 아니게 선다
    test.use({ timezoneId: "Asia/Seoul" });

    test("팀원을 멘션하면 브리핑과 함께 스레드가 열리고, 끝나면 그날 일지에 한 줄만 서며, 하루를 닫으면 팀장의 그날 채널 세션이 요약을 고치는 녹취를 재생한다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const lead = await deploy(request, `팀장 ${stamp}`);
        const member = await deploy(request, `리서처 ${stamp}`);
        const team = await (await request.post("/api/teams", { data: { name: `요약 ${stamp}` } })).json() as { id: string };
        const space = encodeURIComponent(`team:${team.id}`);

        for (const instanceId of [lead.instanceId, member.instanceId])
        {
            expect((await request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "instance", instanceId } } })).ok()).toBe(true);
        }

        expect((await request.put(`/api/teams/${team.id}/lead`, { data: { instanceId: lead.instanceId } })).ok()).toBe(true);

        // 팀원을 멘션하면 그 메시지 아래 스레드 세션이 열리고, 사람의 말 뒤에 브리핑을 보냈다는 알림이 선다
        await page.goto(`/teams/${team.id}`);
        await page.getByRole("textbox", { name: "메시지" }).fill(`@리서처 ${stamp} ${README}`);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");

        const thread = page.getByRole("region", { name: "스레드" });

        await expect(thread.getByText("채널 브리핑을 함께 보냈어요")).toBeVisible();
        await thread.getByRole("button", { name: "허용", exact: true }).click();
        await expect(thread.getByText("의 오타를 고쳤습니다", { exact: false })).toBeVisible();

        // 차례가 끝나면 그날 일지에 한 줄이 선다. 스레드 파일은 쓰지 않고, 본문에는 파일 카드로 서지 않는다
        const day = seoulDay();
        const files = page.getByRole("navigation", { name: "파일" });

        await expect(async () =>
        {
            await page.reload();
            await page.getByRole("tab", { name: "파일 및 링크" }).click();
            await expect(files.getByRole("button", { name: ".channel" })).toBeVisible({ timeout: 2_000 });
        }).toPass();
        await files.getByRole("button", { name: ".channel" }).click();
        await expect(files.getByRole("button", { name: "스레드", exact: true })).toHaveCount(0);
        await files.getByRole("button", { name: "요약", exact: true }).click();
        await files.getByRole("button", { name: `${day}.md` }).click();
        await expect(page.getByRole("region", { name: `.channel/요약/${day}.md` }).getByLabel("파일 내용")).toContainText(`[README 의 오타를 고쳐 줘](/teams/${team.id}?thread=`);
        await expect(page.getByRole("region", { name: `.channel/요약/${day}.md` }).getByLabel("파일 내용")).toContainText(`) · 리서처 ${stamp}`);
        await page.getByRole("tab", { name: "메시지" }).click();
        await expect(page.getByRole("article").filter({ hasText: ".channel/" })).toHaveCount(0);

        // 스레드가 끝나도 팀장을 깨우지 않아 「팀장의 하루」는 아직 서지 않는다
        await expect(page.getByRole("button", { name: "팀장의 하루" })).toHaveCount(0);

        // 캔버스 탭의 「요약」은 요약이 없으면 비어 있고, 요약이 서면 그 글을 보인다
        await page.getByRole("tab", { name: "캔버스" }).click();
        await page.getByRole("group", { name: "캔버스와 요약" }).getByRole("button", { name: "요약" }).click();
        await expect(page.getByText("아직 요약이 없어요")).toBeVisible();
        expect((await request.put(`/api/drive/file?space=${space}`, { data: { path: ".channel/요약.md", content: "## 진행 중\n- README 고치기", baseVersion: 0 } })).ok()).toBe(true);
        await page.getByRole("group", { name: "캔버스와 요약" }).getByRole("button", { name: "캔버스" }).click();
        await page.getByRole("group", { name: "캔버스와 요약" }).getByRole("button", { name: "요약" }).click();
        await expect(page.getByRole("region", { name: ".channel/요약.md" }).getByLabel("파일 내용")).toContainText("README 고치기");

        // 하루 끝을 매분으로 고치고 시계를 부르면 그날 채널 세션이 정리하는 차례로 열리고, 채널 머리에 「팀장의 하루」가 선다
        expect((await request.put(`/api/drive/file?space=${space}`, { data: { path: ".channel/설정.json", content: JSON.stringify({ daily: { expression: "* * * * *", timezone: "Asia/Seoul" } }), baseVersion: 0 } })).ok()).toBe(true);
        expect((await request.get("/api/cron/tick", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } })).ok()).toBe(true);
        await page.getByRole("tab", { name: "메시지" }).click();
        await page.getByRole("button", { name: "팀장의 하루" }).click();
        await expect(page.getByRole("menu").getByText(`팀장 ${stamp}`)).toBeVisible();
        await page.getByRole("menuitem", { name: /오늘/ }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(transcript(page)).toContainText("채널 브리핑을 함께 보냈어요");
        await expect(transcript(page)).toContainText("판 1에서 판 2로 고쳐 썼습니다");

        const daySession = page.url().split("/").at(-1) ?? "";

        // 팀장의 실행 기록에는 하루 끝 정리 하나가 채널 머리의 단추와 같은 「팀장의 하루」로 서고, 그 실행이 연 세션이 그날 채널 세션이다
        await page.goto(`/agents/${lead.agentId}`);
        await page.getByRole("tab", { name: "배포" }).click();

        const card = page.getByRole("list", { name: "배포" }).getByRole("listitem").filter({ hasText: `팀장 ${stamp}` });

        await card.getByRole("button", { name: "실행 기록" }).click();

        const runs = card.getByRole("list", { name: "실행 기록" }).getByRole("listitem");

        await expect(runs).toHaveCount(1);
        await expect(runs.first()).toContainText("팀장의 하루");
        await expect(runs.first().getByRole("link", { name: "세션 열기" })).toHaveAttribute("href", `/sessions/${daySession}`);
    });
});
