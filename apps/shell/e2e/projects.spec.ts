import { expect, test } from "@playwright/test";

import { ME } from "./auth";
import { composer, deploy, ledTeam } from "./helpers";

/**
 * 프로젝트 화면에서 여는 프로젝트. 프로젝트는 팀장이 있는 팀과 함께 열고 그 팀장이 코디네이터를 맡는다. 아무도 부르지 않은 말은 코디네이터의
 * 채널 세션이 받아 그 메시지의 스레드에 답한다. 실물 녹취 `20261105-213334`(팀장의 채널 세션이 사람의 말에 답한 차례)를 재생한다.
 *
 * ⚠ 팀 화면의 「프로젝트 열기」 · 멘션 · 파일 및 링크는 `teams.spec.ts` 가 잰다.
 * ⚠ 재생은 채널 세션의 차례마다 같은 말로 녹취의 차례를 찾는다. 그래서 남기는 말은 녹취의 말 그대로다.
 */
const ASK = "이번 주에 할 일을 한 줄로 알려 줘";

test.describe("프로젝트 채널", () =>
{
    test("프로젝트 화면에서 팀장이 있는 팀을 골라 열면 공개 채널로 서고 연 사람이 구성원이며, 팀장이 코디네이터라 멘션 없이 남긴 말을 그 스레드에서 받아 답한다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `프로젝트 ${stamp}`;
        const { teamId, lead } = await ledTeam(request, `연 팀 ${stamp}`);

        await page.goto("/projects");
        await page.getByRole("button", { name: "새 프로젝트" }).click();

        const dialog = page.getByRole("dialog", { name: "새 프로젝트" });

        await dialog.getByRole("combobox", { name: "팀", exact: true }).selectOption(teamId);
        await dialog.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(name);
        await dialog.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="channel-header"]').getByRole("heading", { name })).toBeVisible();
        await expect(page.getByRole("list", { name: "프로젝트", exact: true }).getByRole("link", { name: new RegExp(name) })).toBeVisible();
        await expect(page.getByRole("region", { name: "채널의 시작" })).toContainText(`코디네이터(${lead})`);

        await composer(page).fill(ASK);
        await composer(page).press("Enter");

        const message = page.getByRole("article", { name: `${ME.name} 님의 메시지` }).filter({ hasText: ASK });
        const lines = page.getByRole("region", { name: "스레드" }).locator('[data-slot="coordinator-lines"]');

        await expect(message).toBeVisible();
        await expect(lines.locator('li[data-role="human"]')).toContainText(ASK);
        await expect(lines.locator('li[data-role="coordinator"]')).toContainText("가을 캠핑 인스타그램 광고 카피");
    });

    test("사이드바의 「+」로 연 창에서 팀 없음을 고르고 코디네이터 에이전트를 골라 열면 공개 채널로 서고 그 에이전트가 코디네이터다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `팀 없는 프로젝트 ${stamp}`;
        const coordinator = `혼자 맡는 이 ${stamp}`;

        await deploy(request, coordinator);
        await page.goto("/sessions");
        await page.getByRole("button", { name: "프로젝트 만들기" }).click();

        const dialog = page.getByRole("dialog", { name: "새 프로젝트" });

        await dialog.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(name);
        await dialog.getByRole("combobox", { name: "팀", exact: true }).selectOption({ label: "팀 없음" });
        await expect(dialog.getByRole("button", { name: "만들기", exact: true })).toBeDisabled();
        await dialog.getByRole("combobox", { name: "코디네이터" }).selectOption({ label: coordinator });
        await dialog.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        await expect(page.getByRole("region", { name: "채널의 시작" })).toContainText(`코디네이터(${coordinator})`);
    });

    test("팀 없이 코디네이터를 고르지 않으면 열지 않고, 코디네이터로 사람을 고르면 열지 않는다", async ({ request }) =>
    {
        const stamp = Date.now();
        const { teamId } = await ledTeam(request, `거절 ${stamp}`);
        const { me } = await (await request.get(`/api/teams/${teamId}`)).json() as { readonly me: { readonly userId: string } };

        const teamless = await request.post("/api/projects", { data: { name: `팀 없는 프로젝트 ${stamp}` } });
        const human = await request.post("/api/projects", { data: { name: `사람이 맡는 프로젝트 ${stamp}`, originTeamId: teamId, teamIds: [], coordinator: { type: "user", userId: me.userId } } });

        expect(teamless.status()).toBe(400);
        expect(await teamless.json()).toEqual({ error: "팀 없이 열려면 코디네이터로 맡을 에이전트를 골라 주세요." });
        expect(human.status()).toBe(400);
        expect(await human.json()).toEqual({ error: "코디네이터는 에이전트만 맡을 수 있어요. 함께하는 팀의 에이전트를 골라 주세요." });
    });
});
