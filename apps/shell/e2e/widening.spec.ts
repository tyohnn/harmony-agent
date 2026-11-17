import { expect, test } from "@playwright/test";

import { idle, transcript } from "./helpers";

/**
 * DM 에서 더 넓은 자리에 쓰기는 사람에게 묻는다(12b 의 쓰기 쪽, 사람의 결정 2026-11-06). 테이프 `recordings/widening-team-memo` 로 실행된다:
 * 마케팅 팀의 팀원 카피를 DM 으로 호출해 팀 공간에 메모를 써 달라고 하면, 자동 방식이어도 승인 카드가 그 공간의 이름으로 묻는다.
 *
 * ⚠ 테이프는 도구를 진짜로 돌려, 허용하면 메모가 지금의 팀 공간에 선다. 모델이 도구에 담은 팀의 번호는 테이프에 이름표(`{{id:마케팅}}`)로 적혀
 *    재생할 때 지금의 번호로 바뀐다(2026-11-10). 이름이 하나뿐이도록 테스트마다 새 조직을 세운다(시나리오의 `org: "fresh"`).
 */
const PROMPT = "마케팅 팀의 드라이브 공간에 메모.md 를 만들어 「가을 캠페인은 10월에 연다」 한 줄을 써 줘.";

const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }],
    mcp_servers: [],
    skills: [],
    hooks: [],
};

test.describe("DM 에서 더 넓은 자리에 쓰기", () =>
{
    test("DM 의 에이전트가 팀 공간에 쓰려 하면 자동 방식이어도 그 공간의 이름으로 묻고, 항상 허용 없이 허용 · 거부만 두며, 허용하면 메모가 그 팀 공간에 선다", async ({ page }) =>
    {
        // ⚠ 새 조직으로 옮긴다(조직 쿠키는 이 테스트의 문맥에만 적용된다). 시나리오처럼 「마케팅」 팀에 나와 배포 「카피」를 둔다
        expect((await page.request.post("/api/orgs", { data: { name: `넓은 쓰기 ${crypto.randomUUID().slice(0, 8)}` } })).ok()).toBe(true);

        const agent = (await (await page.request.post("/api/agents", { data: { name: "카피", ...BLANK } })).json()) as { readonly id: string };
        const deployment = (await (await page.request.post(`/api/agents/${agent.id}/instances`, { data: { name: "카피" } })).json()) as { readonly id: string };
        const team = (await (await page.request.post("/api/teams", { data: { name: "마케팅", visibility: "public" } })).json()) as { readonly id: string };

        expect((await page.request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "instance", instanceId: deployment.id } } })).ok()).toBe(true);

        const dm = (await (await page.request.post("/api/sessions", { data: { text: PROMPT, instanceId: deployment.id } })).json()) as { readonly id: string };

        await page.goto(`/sessions/${dm.id}`);

        const card = transcript(page).locator('[data-slot="approval"]');

        await expect(card).toHaveAttribute("data-widening", "space");
        await expect(card).toContainText("마케팅 공간에 써도 될까요?");
        await expect(card).toContainText("다른 사람도 볼 수 있는 자리예요.");
        await expect(card.getByText("메모.md", { exact: true })).toBeVisible();
        await expect(card.getByRole("button", { name: "항상 허용" })).toHaveCount(0);
        await expect(card.getByRole("button", { name: "거부" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("widening.png") });

        await card.getByRole("button", { name: "허용" }).click();
        await idle(page);

        await expect(transcript(page).locator('[data-slot="approval"]')).toHaveCount(0);

        const memo = (await (await page.request.get(`/api/drive/file?space=${encodeURIComponent(`team:${team.id}`)}&path=${encodeURIComponent("메모.md")}`)).json()) as { readonly content?: string };

        expect(memo.content).toContain("가을 캠페인은 10월에 연다");
    });
});
