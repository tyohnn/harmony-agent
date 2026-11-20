import { expect, test } from "@playwright/test";

/**
 * 팀을 걷었다(2026-11-20, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md`). 팀의 화면(`/teams/*` · `/drive/teams/*`)과
 * 창구(`/api/teams*` · 팀 채널 `/api/channels/team/*`)는 없는 주소와 같은 404 다. 팀 공간의 번호(`?space=team:*`)는 공간으로 읽지 않는다
 *    (창의 `drive.test.ts` 「모양이 다르거나 번호가 빈 칸은 공간으로 읽지 않는다. 걷은 팀 공간(2026-11-20)도 읽지 않는다」).
 *
 * ⚠ 주소가 어디로 가는지(라우트가 없는지)는 브라우저와 서버를 함께 띄워야 보인다. 채널 주소의 갈래를 거르는 규칙은 창의 `nav.test.ts`
 *    「프로젝트 화면은 프로젝트 채널이다. 걷은 팀 화면의 주소는 채널이 아니다」가 잰다.
 */
test("팀의 창구와 화면은 없는 주소와 같은 404 다", async ({ page, request }) =>
{
    const id = "00000000-0000-4000-8000-00000000beef";

    for (const path of ["/api/teams", `/api/teams/${id}`, `/api/teams/${id}/members`, `/api/teams/${id}/template`, "/api/templates", `/api/channels/team/${id}`])
    {
        expect((await request.get(path)).status(), path).toBe(404);
    }

    expect((await request.post("/api/teams", { data: { name: "걷은 팀" } })).status()).toBe(404);

    for (const path of [`/teams/${id}`, `/drive/teams/${id}`, "/customize/templates"])
    {
        expect((await page.goto(path))?.status(), path).toBe(404);
    }
});
