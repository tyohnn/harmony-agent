import { expect, test } from "@playwright/test";

import { ME } from "./auth";
import { deployChannelAgent, transcript } from "./helpers";

/**
 * 10c-4 의 말 전하기. 팀원의 스레드에서 팀원이 `coordinator_send` 로 팀장에게 묻고, 팀장의 채널 세션(채널마다 하나)이 그 말을 받아 다른 팀원에게
 * 스레드를 열어 맡기는 장면을 테이프 `recordings/channel-relay` 로 실행한다.
 *
 * ⚠ 테이프는 도구를 진짜로 실행한다(2026-11-10). 팀장의 채널 세션 · 리서처의 스레드 세션은 에이전트가 연 세션이라 첫 메시지를 모델이 지었고, 테이프에 적힌
 *    세션의 첫 메시지로 제 줄을 찾는다. 이름과 순서가 녹화할 때와 같도록 테스트마다 새 조직에 「마케팅」 · 「팀장」 · 「카피」 · 「리서처」를 세운다.
 * ⚠ 리서처는 웹을 쓰지 않도록 시나리오의 말이 맡겼다. 재생에서 바깥 주소를 호출하지 않게 하려는 것이다.
 */
const ASK = "가을 캠핑 광고 카피를 쓰기 전에 20대 캠핑 인구 근거가 필요해. 코디네이터에게 리서처한테서 근거를 받아 달라고 전해 줘. 리서처는 웹을 쓰지 말고 채널과 드라이브만 보고, 자료가 없으면 없다고 짧게 답하면 돼. 카피는 아직 쓰지 마.";

test.describe("말 전하기", () =>
{
    // ⚠ 일지의 날짜는 채널의 시간대(기본 Asia/Seoul)로 센다. 브라우저도 같은 시간대로 돌려 날짜 알약이 어긋나지 않게 한다
    test.use({ timezoneId: "Asia/Seoul" });

    test("팀원이 스레드에서 팀장에게 전하면 그 스레드에 「팀장에게 전했어요」와 팀장의 답이 서고, 채널 헤더의 「팀 코디네이터」로 연 채널 세션에 「카피가 전했어요」를 단 말과 다른 팀원에게 넘긴 줄, 그 팀원이 끝낸 뒤 깨어난 답이 선다", async ({ page }) =>
    {
        // ⚠ 새 조직으로 옮긴다(조직 쿠키는 이 테스트의 문맥에만 적용된다)
        const request = page.request;

        expect((await request.post("/api/orgs", { data: { name: `말 전하기 ${crypto.randomUUID().slice(0, 8)}` } })).ok()).toBe(true);

        const lead = await deployChannelAgent(request, "팀장");
        const copy = await deployChannelAgent(request, "카피");
        const research = await deployChannelAgent(request, "리서처");
        const team = await (await request.post("/api/teams", { data: { name: "마케팅", visibility: "public" } })).json() as { id: string };

        for (const instanceId of [lead, copy, research])
        {
            expect((await request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "instance", instanceId } } })).ok()).toBe(true);
        }

        expect((await request.put(`/api/teams/${team.id}/lead`, { data: { instanceId: lead } })).ok()).toBe(true);

        // 카피를 멘션하면 카피의 스레드가 열리고, 카피가 팀장에게 전했다는 줄이 그 스레드에 선다
        await page.goto(`/teams/${team.id}`);
        await page.getByRole("textbox", { name: "메시지" }).fill(`@카피 ${ASK}`);
        await page.getByRole("textbox", { name: "메시지" }).press("Enter");

        const thread = page.getByRole("region", { name: "스레드" });
        const answering = thread.getByRole("group", { name: "답하는 에이전트" });

        // 팀장의 답은 카피가 보낸 이 스레드에 팀장의 말로 선다(10c-5). 카피의 대화는 이름을 눌러 본다
        await expect(thread.locator('[data-slot="coordinator-lines"] li[data-role="coordinator"]')).toContainText(`${ME.name}님 요청을 리서처에게 넘겼습니다`);
        await expect(thread.locator('[data-slot="coordinator-lines"] li[data-role="relay"]')).toContainText("카피");
        await answering.getByRole("button", { name: /^카피/ }).click();
        await expect(thread.getByText("채널 브리핑을 함께 보냈어요")).toBeVisible();
        await expect(thread.getByText("팀장에게 전했어요")).toBeVisible();

        // 그 말이 팀장의 채널 세션을 열어 채널 헤더에 「팀 코디네이터」가 서고, 누르면 그 세션으로 간다
        await page.getByRole("button", { name: "팀 코디네이터 세션 열기", exact: true }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);

        const daySession = page.url().split("/").at(-1) ?? "";

        // 채널 세션에는 카피가 전한 메시지가 「카피가 전했어요」(이 · 가는 이름의 받침으로 선택한다)를 달고 서고, 팀장이 리서처에게 스레드를 연 줄과
        // 리서처의 스레드가 끝나 깨어난 턴에 카피에게 돌려 전한 줄이 선다
        await expect(transcript(page).locator("[data-slot=relayed-by]")).toContainText("카피가 전했어요");
        await expect(transcript(page)).toContainText("리서처가 스레드를 완료했어요");
        await expect(transcript(page)).toContainText("카피에게 전했어요");
        await expect(transcript(page)).toContainText("카피에게 이 결과를 전하고");

        // 채널 세션은 DM 과 「최근 세션」에 서지 않는다
        await expect(page.locator(`[data-slot="home-layer"] a[href="/sessions/${daySession}"]`)).toHaveCount(0);
    });
});
