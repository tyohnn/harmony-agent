import { expect, test, type Page } from "@playwright/test";

import { ME } from "./auth";
import { approveIn, composer, driveReady, openTeamDetails, README } from "./helpers";

/**
 * 10b 의 완료 조건. 팀을 만들고 고용한 에이전트를 팀원으로 더해 @멘션하면 그 메시지 아래 스레드로 답하고, 그 고용한 에이전트를 팀장으로 정해 팀과 함께
 * 프로젝트를 열면 사이드바의 「채널」에 팀 배지와 함께 서며, 그 채널의 「파일 및 링크」에서 버전이 쌓인다. 루트 메뉴로 2차 겹에
 * 들어갔다 돌아온다.
 *
 * ⚠ 멘션은 팀장을 정하기 전에 잰다. 팀장이 없는 팀 채널에서 아무도 멘션하지 않은 메시지는 아무도 받지 않으므로, 스레드가 섰다면 멘션이
 *    호출한 것이다.
 */
const deploy = async (page: Page, name: string): Promise<void> =>
{
    await page.goto("/agents/new");
    await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
    await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);
    await page.goto(`${new URL(page.url()).pathname}/hire`);
    await page.getByRole("textbox", { name: "고용한 에이전트 이름" }).fill(name);
    await page.getByRole("button", { name: "고용하기", exact: true }).click();
    await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);
};

test.describe("팀 · 채널", () =>
{
    test("팀을 만들어 고용한 에이전트를 더하고 @멘션하면 스레드로 답하며, 팀장을 정해 연 프로젝트가 사이드바에 팀 이름을 단 카드로 서고 파일의 버전이 쌓인다", async ({ page }) =>
    {
        const stamp = Date.now();
        const agent = `리서처 ${stamp}`;
        const team = `콘텐츠 ${stamp}`;
        const project = `캠페인 ${stamp}`;

        await deploy(page, agent);

        // 팀 만들기: 사이드바에 팀 묶음이 없어(2026-11-17) 창구로 만든다
        const created = await (await page.request.post("/api/teams", { data: { name: team } })).json() as { readonly id: string };

        await page.goto(`/teams/${created.id}`);
        await expect(page.locator('[data-slot="channel-header"]').getByRole("heading", { name: team })).toBeVisible();

        // 고용한 에이전트를 팀원으로 더한다
        await page.getByRole("button", { name: /^팀원 \d+명$/ }).click();

        const members = page.getByRole("dialog");

        await members.getByRole("button", { name: "팀원 추가" }).click();
        await page.getByRole("menuitem", { name: new RegExp(agent) }).click();
        await expect(members.getByRole("list", { name: "팀원" })).toContainText(agent);
        await page.keyboard.press("Escape");

        // 팀장이 없는 채널에서 @멘션한 고용한 에이전트가 그 메시지 아래 스레드로 답한다
        await composer(page).fill(`@${agent} ${README}`);
        await composer(page).press("Enter");

        const message = page.getByRole("article", { name: `${ME.name} 님의 메시지` }).filter({ hasText: README });
        const thread = page.getByRole("region", { name: "스레드" });

        await expect(message.locator('[data-slot="mention"]')).toHaveText(`@${agent}`);
        await expect(thread.getByRole("group", { name: "답하는 에이전트" }).getByRole("button", { name: new RegExp(agent) })).toBeVisible();
        // ⚠ 스레드의 턴은 README 테이프(`recordings/readme-fix`)로 실행된다. 카드가 몇 번 설지는 테이프가 정한다
        await approveIn(thread);
        await expect(message.getByRole("button", { name: /답글 1개/ })).toContainText(agent, { timeout: 15_000 });

        // 그 고용한 에이전트를 팀 코디네이터로 정한다
        await page.getByRole("button", { name: /^팀원 \d+명$/ }).click();
        await members.getByRole("button", { name: "팀 코디네이터로 정하기" }).click();
        await expect(members.getByRole("button", { name: "팀 코디네이터에서 제거" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("region", { name: "채널의 시작" })).toContainText(`팀 코디네이터(${agent})`);

        // 팀과 함께 프로젝트를 열면 사이드바에 팀 이름을 단 프로젝트 카드로 선다
        await page.getByRole("region", { name: "채널의 시작" }).getByRole("button", { name: "프로젝트 만들기" }).click();
        await page.getByRole("textbox", { name: "이름", exact: true }).fill(project);
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);

        const channel = page.getByRole("list", { name: "프로젝트", exact: true }).getByRole("link", { name: new RegExp(project) });

        await expect(channel).toContainText(team);
        await page.goto("/projects");
        await channel.click();
        // 프로젝트는 가운데 코디네이터 · 오른쪽 「세션」 탭으로 열린다(2026-11-17)
        await expect(page.locator('[data-slot="project-header"]').getByRole("heading", { name: project })).toBeVisible();
        await expect(page.getByRole("region", { name: "코디네이터 소개" })).toContainText("하모니에게 일을 맡기면");
        // 오른쪽 「드라이브」 탭은 프로젝트 공간의 파일과 메모리를 사이드 패널 안에서 보이고, 머리 도구가 같은 공간을 드라이브 화면으로 연다
        const driveTab = page.getByRole("toolbar", { name: "사이드 패널" }).getByRole("button", { name: "드라이브" });

        await expect(async () =>
        {
            await driveTab.click();
            await expect(driveTab).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
        }).toPass();

        const drive = page.getByRole("region", { name: "드라이브" });

        await expect(drive.getByRole("link", { name: "드라이브에서 보기" })).toHaveAttribute("href", /\/drive\/projects\/[0-9a-f-]{36}$/);
        await drive.getByRole("tab", { name: "메모리" }).click();
        await expect(drive.getByText("아직 메모리가 없어요")).toBeVisible();

        // 「파일」에서 파일을 쓰고 고치면 버전이 1 에서 2 로 오르고, 연 파일은 주소에 남는다
        await drive.getByRole("tab", { name: "파일" }).click();
        await driveReady(page);
        await page.getByRole("button", { name: "새 파일" }).first().click();
        await page.getByRole("textbox", { name: "경로" }).fill("브리프.md");
        await page.getByRole("textbox", { name: "내용" }).fill("# 첫 버전");
        await page.getByRole("button", { name: "파일 만들기" }).click();

        const file = page.getByRole("region", { name: "브리프.md" });

        await expect(file.getByText("버전 1", { exact: true }).first()).toBeVisible();
        await file.getByRole("button", { name: "고치기" }).click();
        await file.getByRole("textbox", { name: "내용" }).fill("# 둘째 버전");
        await file.getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(file.getByRole("list", { name: "버전 기록" }).getByRole("listitem")).toHaveCount(2);
        await expect(file.getByRole("button", { name: /버전 2.*지금 버전/ })).toBeVisible();
        await expect(page).toHaveURL(/[?&]file=/);

        // 루트 메뉴 「드라이브」로 들어갔다가 「←」로 맨 위 겹으로 돌아온다(에이전트는 2026-11-11 부터 2차 겹이 없다)
        await page.getByRole("list", { name: "루트 메뉴" }).getByRole("link", { name: "드라이브" }).click();
        await expect(page).toHaveURL(/\/drive$/);
        await expect(page.getByRole("list", { name: "프로젝트", exact: true })).toHaveCount(0);
        await page.getByRole("button", { name: "드라이브", exact: true }).click();
        await expect(page.getByRole("list", { name: "프로젝트", exact: true }).getByRole("link", { name: new RegExp(project) })).toBeVisible();
        await expect(page).toHaveURL(/\/drive$/);
    });

    test("조직의 「전체」 팀에서 나는 처음부터 팀원이며, 사람에게는 「팀에서 제거」가 없다", async ({ page }) =>
    {
        const teams = await (await page.request.get("/api/teams")).json() as ReadonlyArray<{ readonly id: string; readonly everyone?: boolean }>;
        const everyone = teams.find((team) => team.everyone === true);

        expect(everyone).toBeDefined();
        await page.goto(`/teams/${everyone?.id ?? ""}`);
        await page.getByRole("button", { name: /^팀원 \d+명$/ }).click();

        const members = page.getByRole("dialog");

        await expect(members.getByText("조직의 모든 사람이 들어 있는 팀이에요.", { exact: false })).toBeVisible();
        await expect(members.getByRole("list", { name: "팀원" })).toContainText(ME.name);
        await expect(members.getByRole("button", { name: "팀에서 제거" })).toHaveCount(0);
    });

    test("머리의 팀 이름(⌄)이 팀 정보 창을 열고 탭(정보 · 멤버 · 설정)이 선다", async ({ page, request }) =>
    {
        const name = `정보 팀 ${Date.now()}`;
        const team = await (await request.post("/api/teams", { data: { name, purpose: "주간 글감을 정해요." } })).json() as { id: string };

        const details = await openTeamDetails(page, team.id);

        await expect(details.getByRole("tab")).toHaveText(["정보", /^멤버/, "설정"]);
        await expect(details.getByRole("textbox", { name: "목적" })).toHaveValue("주간 글감을 정해요.");
        await expect(details.getByText("만든 날")).toBeVisible();
        await details.getByRole("tab", { name: /^멤버/ }).click();
        await expect(details.getByRole("list", { name: "팀원" })).toContainText(ME.name);
        await details.getByRole("tab", { name: "설정" }).click();
        await expect(details.getByRole("button", { name: "이 팀으로 템플릿 만들기" })).toBeVisible();
    });
});
