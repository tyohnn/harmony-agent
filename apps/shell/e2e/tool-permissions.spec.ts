import { expect, test } from "@playwright/test";

import { SAMPLE_APP_URL } from "./ports";

/**
 * 도구 권한의 세 겹(2026-11-18): 조직 소유자가 설치한 앱의 도구에 건 정책이 상한이고, 배포된 에이전트 상세의 「도구 권한」 탭이 그 아래에서 도구마다 기본값을 정한다.
 * 에이전트 정의는 앱 카드(이름 · 도구 이름)만 보이고 권한을 적지 않는다.
 *
 * ⚠ 겹치기 규칙은 도메인(`packages/agents/src/deployment-tools.test.ts` 의 「조직의 상한 아래에서 고를 수 있는 값」)이, 탭의 값과 저장 · 판정은 커널
 *    (`deployment-tools.test.ts`)이 잰다. 이 스펙은 브라우저에서만 보이는 것(상한을 넘는 단추가 꺼지는지 · 누른 값이 다시 열어도 서는지)과 화면을 잇는 흐름만 맡는다.
 * ⚠ 앱 번호 `sample-todo` 는 다른 e2e 와 같다. 매니페스트만 보낸 설치는 동의를 바꾸지 않는다. 정책은 이 테스트가 도구 하나만 적고, 실패해도 끝에 삭제한다.
 */
const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    permissions: ["conversation.read"],
};

test.describe("도구 권한", () =>
{
    test("에이전트 정의는 앱 카드에 도구 이름만 보이고, 배포된 에이전트의 「도구 권한」 탭은 조직이 늘 묻기로 정한 도구의 늘 허용을 끄며 누른 값을 저장한다", async ({ page, request }) =>
    {
        const stamp = Date.now();

        expect((await request.post("/api/apps", { data: MANIFEST })).ok()).toBe(true);

        const put = await request.put("/api/apps/sample-todo/tool-permissions", { data: { changes: [{ tool: "add_card", policy: "ask" }] } });

        expect(put.status()).toBe(200);

        const created = await request.post("/api/agents", {
            data: { name: `카드 비서 ${stamp}`, model: { id: "claude-opus-5-5" }, tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }], hooks: [], apps: ["sample-todo"] },
        });
        const agent = (await created.json()) as { readonly id: string };
        const deployment = (await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name: `카드 비서 ${stamp}` } })).json()) as { readonly id: string };

        try
        {
            await page.goto(`/agents/${agent.id}`);

            const card = page.locator('[data-slot="app-card"]').filter({ hasText: MANIFEST.name });

            await expect(card).toContainText("add_card");
            await expect(page.getByRole("radiogroup", { name: "bash 권한" })).toHaveCount(0);

            await page.goto(`/agents/deployments/${deployment.id}?tab=tools`);

            const tools = page.locator('[data-slot="app-tools"]').filter({ hasText: MANIFEST.name });

            await expect(tools.locator('[data-slot="org-limit"]')).toHaveText("조직: 늘 묻기 1");
            await expect(tools.getByRole("radiogroup", { name: "add_card 권한" }).getByRole("radio", { name: "늘 허용" })).toBeDisabled();
            await expect(tools.getByRole("radiogroup", { name: "add_card 권한" }).getByRole("radio", { name: "늘 묻기" })).toBeEnabled();

            await page.getByRole("radiogroup", { name: "bash 권한" }).getByRole("radio", { name: "늘 묻기" }).click();
            await expect(page.getByRole("radiogroup", { name: "bash 권한" }).getByRole("radio", { name: "늘 묻기" })).toHaveAttribute("aria-checked", "true");
            await expect.poll(async () => ((await (await request.get(`/api/deployments/${deployment.id}/tool-permissions`)).json()) as { permissions: unknown }).permissions).toEqual({ builtin: { bash: "always_ask" } });

            await page.reload();
            await expect(page.getByRole("tab", { name: "도구 권한" })).toHaveAttribute("aria-selected", "true");
            await expect(page.getByRole("radiogroup", { name: "bash 권한" }).getByRole("radio", { name: "늘 묻기" })).toHaveAttribute("aria-checked", "true");
        }
        finally
        {
            // 정리: 실패해도 정책을 삭제해 다른 e2e 가 같은 앱을 지금처럼 쓰게 한다
            await request.put("/api/apps/sample-todo/tool-permissions", { data: { changes: [{ tool: "add_card" }] } });
        }
    });
});
