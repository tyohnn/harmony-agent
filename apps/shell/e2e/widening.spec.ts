import { expect, test } from "@playwright/test";

import { idle, transcript } from "./helpers";

/**
 * DM 에서 더 넓은 자리에 쓰기는 사람에게 묻는다(12b 의 쓰기 쪽, 사람의 결정 2026-11-06). 실물 녹취 `recordings/20261106-005657.jsonl` 을 재생한다:
 * 마케팅 팀의 팀원 카피를 DM 으로 불러 팀 공간에 메모를 써 달라고 하면, 자동 방식이어도 승인 카드가 그 공간의 이름으로 묻는다.
 *
 * ⚠ 재생은 도구를 돌리지 않는다. 카드의 자리(공간 이름 · 파일)도 녹취를 뜬 날의 것이고, 허락해도 지금의 장부에는 쓰지 않는다. 쓰는 길은 커널
 *    테스트(`packages/kernel/src/widening.test.ts`)가 잰다.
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
    test("DM 의 에이전트가 팀 공간에 쓰려 하면 자동 방식이어도 그 공간의 이름으로 묻고, 항상 허용 없이 허용 · 거부만 두며, 허용하면 차례가 끝난다", async ({ page }) =>
    {
        const stamp = Date.now();
        const agent = (await (await page.request.post("/api/agents", { data: { name: `카피 ${stamp}`, ...BLANK } })).json()) as { readonly id: string };
        const deployment = (await (await page.request.post(`/api/agents/${agent.id}/instances`, { data: { name: `카피 ${stamp}` } })).json()) as { readonly id: string };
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
        await expect(transcript(page).getByText("한 줄을 적었습니다", { exact: false })).toBeVisible();
    });
});
