import { expect, test } from "@playwright/test";

import { ME } from "./auth";
import { composer, deploy, deployChannelAgent, ledTeam } from "./helpers";

/**
 * 프로젝트 화면에서 여는 프로젝트. 프로젝트는 팀장이 있는 팀과 함께 열고 그 팀장이 코디네이터를 맡는다. 아무도 멘션하지 않은 메시지는 코디네이터의
 * 채널 세션이 받아 그 메시지의 스레드에 답한다. 첫 테스트는 테이프 `recordings/project-coordinator` 로 실행된다.
 *
 * ⚠ 팀 화면의 「프로젝트 열기」 · 멘션 · 파일 및 링크는 `teams.spec.ts` 가 확인한다.
 * ⚠ 테이프로 도는 테스트는 새 조직에 시나리오와 같은 이름(「마케팅」 팀 · 「팀장」 · 프로젝트 「가을 캠페인」)을 세운다. 모델이 도구에 담은 번호는
 *    테이프에 이름표로 적혀 재생할 때 지금의 번호로 바뀌는데, 이름과 순서가 녹화할 때와 같아야 맞는다(2026-11-10).
 */
const ASK = "이 프로젝트에서 이번 주에 할 일을 한 줄로 정리해 줘";

test.describe("프로젝트 채널", () =>
{
    test("프로젝트 화면에서 팀장이 있는 팀을 선택해 열면 공개 채널로 서고 연 사람이 구성원이며, 팀장이 코디네이터라 멘션 없이 남긴 말을 그 스레드에서 받아 답한다", async ({ page }) =>
    {
        const request = page.request;

        // ⚠ 새 조직으로 옮긴다(조직 쿠키는 이 테스트의 문맥에만 적용된다)
        expect((await request.post("/api/orgs", { data: { name: `프로젝트 ${crypto.randomUUID().slice(0, 8)}` } })).ok()).toBe(true);

        const name = "가을 캠페인";
        const lead = "팀장";
        const leadId = await deployChannelAgent(request, lead);
        const team = await (await request.post("/api/teams", { data: { name: "마케팅", visibility: "public" } })).json() as { id: string };
        const teamId = team.id;

        expect((await request.post(`/api/teams/${teamId}/members`, { data: { member: { type: "instance", instanceId: leadId } } })).ok()).toBe(true);
        expect((await request.put(`/api/teams/${teamId}/lead`, { data: { instanceId: leadId } })).ok()).toBe(true);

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
        await expect(lines.locator('li[data-role="coordinator"]')).toContainText("이번 주에 할 일을 한 줄로 정리할 근거가 아직 없다");
    });

    test("사이드바의 「+」로 연 다이얼로그에서 팀 없음을 선택하고 코디네이터 에이전트를 선택해 열면 공개 채널로 서고 그 에이전트가 코디네이터다", async ({ page, request }) =>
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

    test("팀 없이 코디네이터를 선택하지 않으면 열지 않고, 코디네이터로 사람을 선택하면 열지 않는다", async ({ request }) =>
    {
        const stamp = Date.now();
        const { teamId } = await ledTeam(request, `거절 ${stamp}`);
        const { me } = await (await request.get(`/api/teams/${teamId}`)).json() as { readonly me: { readonly userId: string } };

        const teamless = await request.post("/api/projects", { data: { name: `팀 없는 프로젝트 ${stamp}` } });
        const human = await request.post("/api/projects", { data: { name: `사람이 맡는 프로젝트 ${stamp}`, originTeamId: teamId, teamIds: [], coordinator: { type: "user", userId: me.userId } } });

        expect(teamless.status()).toBe(400);
        expect(await teamless.json()).toEqual({ error: "팀 없이 열려면 코디네이터로 맡을 에이전트를 선택해 주세요." });
        expect(human.status()).toBe(400);
        expect(await human.json()).toEqual({ error: "코디네이터는 에이전트만 맡을 수 있어요. 에이전트를 선택해 주세요." });
    });
});
