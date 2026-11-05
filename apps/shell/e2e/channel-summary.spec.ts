import { expect, test, type APIRequestContext } from "@playwright/test";

import { README, transcript } from "./helpers";

/**
 * 10c 채널 컨텍스트의 완료 조건. 팀장이 있는 팀 채널에서 팀원을 @멘션하면 그 스레드 세션이 브리핑과 함께 열리고, 차례가 끝나면 커널이
 * 그날 일지와 스레드 파일을 그 팀 공간(「파일 및 링크」)에 쓰고 팀장을 깨운다. 깨어난 팀장의 세션은 실물 녹취 `20261105-075601`
 * (thread-finished.json 을 읽고 summary_update 로 요약을 쓴 차례)을 재생한다.
 *
 * ⚠ 재생에서는 도구가 돌지 않아 요약 파일은 서지 않는다. 캔버스 탭의 「요약」은 사람이 드라이브 창구로 쓴 요약으로 잰다.
 * ⚠ 일지와 스레드 파일의 날짜는 채널의 시간대(설정이 없으면 서울)로 센다.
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

test.describe("채널 컨텍스트", () =>
{
    test("팀원을 멘션하면 브리핑과 함께 스레드가 열리고, 끝나면 그날 일지와 스레드 파일이 「파일 및 링크」에 서며 팀장이 깨어나 요약을 고치는 녹취가 재생된다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const lead = await deploy(request, `팀장 ${stamp}`);
        const member = await deploy(request, `리서처 ${stamp}`);
        const team = await (await request.post("/api/teams", { data: { name: `요약 ${stamp}` } })).json() as { id: string };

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

        // 차례가 끝나면 그날 일지와 스레드 파일이 팀 공간에 선다. 본문에는 파일 카드로 서지 않는다
        const day = seoulDay();
        const files = page.getByRole("navigation", { name: "파일" });

        await expect(async () =>
        {
            await page.reload();
            await page.getByRole("tab", { name: "파일 및 링크" }).click();
            await expect(files.getByRole("button", { name: ".channel" })).toBeVisible({ timeout: 2_000 });
        }).toPass();
        await files.getByRole("button", { name: ".channel" }).click();
        await files.getByRole("button", { name: "요약", exact: true }).click();
        await files.getByRole("button", { name: `${day}.md` }).click();
        await expect(page.getByRole("region", { name: `.channel/요약/${day}.md` }).getByLabel("파일 내용")).toContainText(`리서처 ${stamp} · README 의 오타를 고쳐 줘`);
        await files.getByRole("button", { name: "스레드", exact: true }).click();
        await files.getByRole("button", { name: `${day}-README-의-오타를-고쳐-줘.md` }).click();
        await expect(page.getByRole("region", { name: `.channel/스레드/${day}-README-의-오타를-고쳐-줘.md` }).getByLabel("파일 내용")).toContainText("## 처음 말");
        await page.getByRole("tab", { name: "메시지" }).click();
        await expect(page.getByRole("article").filter({ hasText: ".channel/" })).toHaveCount(0);

        // 캔버스 탭의 「요약」은 요약이 없으면 비어 있고, 요약이 서면 그 글을 보인다
        await page.getByRole("tab", { name: "캔버스" }).click();
        await page.getByRole("group", { name: "캔버스와 요약" }).getByRole("button", { name: "요약" }).click();
        await expect(page.getByText("아직 요약이 없어요")).toBeVisible();
        expect((await request.put(`/api/drive/file?space=${encodeURIComponent(`team:${team.id}`)}`, { data: { path: ".channel/요약.md", content: "## 진행 중\n- README 고치기", baseVersion: 0 } })).ok()).toBe(true);
        await page.getByRole("group", { name: "캔버스와 요약" }).getByRole("button", { name: "캔버스" }).click();
        await page.getByRole("group", { name: "캔버스와 요약" }).getByRole("button", { name: "요약" }).click();
        await expect(page.getByRole("region", { name: ".channel/요약.md" }).getByLabel("파일 내용")).toContainText("README 고치기");

        // 팀장의 실행 기록에 채널이 깨운 실행이 서고, 그 세션은 thread-finished.json 을 받아 요약을 고치는 녹취를 재생한다
        await page.goto(`/agents/${lead.agentId}`);
        await page.getByRole("tab", { name: "배포" }).click();

        const card = page.getByRole("list", { name: "배포" }).getByRole("listitem").filter({ hasText: `팀장 ${stamp}` });

        await card.getByRole("button", { name: "실행 기록" }).click();

        const runs = card.getByRole("list", { name: "실행 기록" }).getByRole("listitem");

        await expect(runs).toHaveCount(1);
        await expect(runs.first()).toContainText("채널 · 스레드");
        await runs.first().getByRole("link", { name: "세션 열기" }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(transcript(page)).toContainText("thread-finished.json");
        await expect(transcript(page)).toContainText("채널의 요약(.channel/요약.md)을 새로 썼습니다");
    });
});
