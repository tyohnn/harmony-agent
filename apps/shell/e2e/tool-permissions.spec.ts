import { expect, test } from "@playwright/test";

import { SAMPLE_APP_URL } from "./ports";

/**
 * 커넥터의 도구 권한(2026-11-08)의 초안. 조직 소유자가 설치한 앱의 도구마다 정책을 적으면 에이전트 정의의 MCP 서버 줄이 조직 한계를 회색으로 적고,
 * 에이전트가 그 한계를 넘어 「늘 허용」으로 넓히는 칸을 끈다.
 *
 * ⚠ 초안이다. 이 에이전트의 구현 조각에서는 돌리지 않았다(포트 3801 을 다른 조각과 나눠 쓴다). 통합 뒤 한 번 돌려 본다.
 * ⚠ 좁히기 규칙의 표는 도메인(`packages/apps/src/tool-permission.test.ts`)이, 장부와 소유자 판정은 커널(`tool-permissions.test.ts`)이 잰다.
 *    이 스펙은 브라우저에서만 보이는 것(메뉴 칸이 꺼지는지)만 맡는다.
 * ⚠ 앱 번호 `sample-todo` 는 다른 e2e 와 같다. 매니페스트만 보낸 설치는 동의를 바꾸지 않는다. 정책은 이 테스트가 도구 하나만 적고, 실패해도 끝에 지운다.
 * ⚠ 다른 e2e 가 같은 서버 주소로 다른 앱(`link-board` 등)을 설치한다. 서버 줄은 이름(앱 번호)으로 짝을 먼저 찾아야 이 앱의 한계가 선다(`limitOfServer`).
 */
const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    permissions: ["conversation.read"],
};

test.describe("커넥터 도구 권한", () =>
{
    test("소유자가 도구 하나를 늘 묻기로 정하면 에이전트의 같은 서버 줄이 조직 한계를 적고 늘 허용 칸을 끈다", async ({ page, request }) =>
    {
        const stamp = Date.now();

        expect((await request.post("/api/apps", { data: MANIFEST })).ok()).toBe(true);

        const put = await request.put("/api/apps/sample-todo/tool-permissions", { data: { changes: [{ tool: "add_card", policy: "ask" }] } });

        expect(put.status()).toBe(200);
        expect(await put.json()).toMatchObject({ policies: { add_card: "ask" }, canManage: true });

        const created = await request.post("/api/agents", {
            data: {
                name: `카드 비서 ${stamp}`,
                model: { id: "claude-opus-5-5" },
                tools: [{ type: "mcp_toolset", mcp_server_name: "sample-todo" }],
                mcp_servers: [{ type: "url", name: "sample-todo", url: MANIFEST.server.url }],
                skills: [],
                hooks: [],
            },
        });
        const agent = (await created.json()) as { readonly id: string };

        try
        {
            await page.goto(`/agents/${agent.id}`);

            const server = page.locator('[data-slot="mcp-server"]').filter({ hasText: "sample-todo" });

            await expect(server.locator('[data-slot="org-limit"]')).toHaveText("조직: 늘 묻기 1");
            await server.getByRole("button", { name: "sample-todo 도구 권한" }).click();
            await expect(page.getByRole("menuitem", { name: "늘 허용" })).toHaveAttribute("aria-disabled", "true");
            await expect(page.getByRole("menuitem", { name: "늘 묻기" })).not.toHaveAttribute("aria-disabled", "true");
        }
        finally
        {
            // 정리: 실패해도 정책을 지워 다른 e2e 가 같은 앱을 지금처럼 쓰게 한다
            await request.put("/api/apps/sample-todo/tool-permissions", { data: { changes: [{ tool: "add_card" }] } });
        }
    });
});
