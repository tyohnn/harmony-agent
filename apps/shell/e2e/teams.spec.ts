import { expect, test, type Page } from "@playwright/test";

import { ME } from "./auth";
import { composer, driveReady, openTeamDetails, README } from "./helpers";

/**
 * 10b 의 완료 조건. 팀을 만들고 배포를 팀원으로 더해 @멘션하면 그 메시지 아래 스레드로 답하고, 그 배포를 팀장으로 정해 팀과 함께
 * 프로젝트를 열면 사이드바의 「채널」에 팀 배지와 함께 서며, 그 채널의 「파일 및 링크」에서 판이 쌓인다. 루트 메뉴로 2차 겹에
 * 들어갔다 돌아온다.
 *
 * ⚠ 멘션은 팀장을 정하기 전에 잰다. 팀장이 없는 팀 채널에서 아무도 부르지 않은 말은 아무도 받지 않으므로, 스레드가 섰다면 멘션이
 *    부른 것이다.
 */
const deploy = async (page: Page, name: string): Promise<void> =>
{
    await page.goto("/agents/new");
    await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
    await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);
    await page.goto(`${new URL(page.url()).pathname}/deploy`);
    await page.getByRole("textbox", { name: "배포 이름" }).fill(name);
    await page.getByRole("button", { name: "배포 만들기" }).click();
    await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);
};

test.describe("팀 · 채널", () =>
{
    test("팀을 만들어 배포를 더하고 @멘션하면 스레드로 답하며, 팀장을 정해 연 프로젝트가 채널에 팀 배지와 함께 서고 파일의 판이 쌓인다", async ({ page }) =>
    {
        const stamp = Date.now();
        const agent = `리서처 ${stamp}`;
        const team = `콘텐츠 ${stamp}`;
        const project = `캠페인 ${stamp}`;

        await deploy(page, agent);

        // 팀 만들기: 사이드바 「팀」 묶음의 「+」
        await page.goto("/sessions");
        await page.getByRole("button", { name: "팀 만들기" }).click();
        await page.getByRole("textbox", { name: "팀 이름" }).fill(team);
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="channel-header"]').getByRole("heading", { name: team })).toBeVisible();
        await expect(page.getByRole("list", { name: "팀", exact: true }).getByRole("link", { name: team })).toBeVisible();

        // 배포를 팀원으로 더한다
        await page.getByRole("button", { name: /^팀원 \d+명$/ }).click();

        const members = page.getByRole("dialog");

        await members.getByRole("button", { name: "팀원 추가" }).click();
        await page.getByRole("menuitem", { name: new RegExp(agent) }).click();
        await expect(members.getByRole("list", { name: "팀원" })).toContainText(agent);
        await page.keyboard.press("Escape");

        // 팀장이 없는 채널에서 @멘션한 배포가 그 메시지 아래 스레드로 답한다
        await composer(page).fill(`@${agent} ${README}`);
        await composer(page).press("Enter");

        const message = page.getByRole("article", { name: `${ME.name} 님의 메시지` }).filter({ hasText: README });
        const thread = page.getByRole("region", { name: "스레드" });

        await expect(message.locator('[data-slot="mention"]')).toHaveText(`@${agent}`);
        await expect(thread.getByRole("group", { name: "답하는 에이전트" }).getByRole("button", { name: new RegExp(agent) })).toBeVisible();
        await thread.getByRole("button", { name: "허용", exact: true }).click();
        await expect(thread.getByText("의 오타를 고쳤습니다", { exact: false })).toBeVisible();
        await expect(message.getByRole("button", { name: /답글 1개/ })).toContainText(agent, { timeout: 15_000 });

        // 그 배포를 팀 코디네이터로 정한다
        await page.getByRole("button", { name: /^팀원 \d+명$/ }).click();
        await members.getByRole("button", { name: "팀 코디네이터로 정하기" }).click();
        await expect(members.getByRole("button", { name: "팀 코디네이터에서 빼기" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("region", { name: "채널의 시작" })).toContainText(`팀 코디네이터(${agent})`);

        // 팀과 함께 프로젝트를 열면 사이드바의 「채널」에 팀 배지와 함께 선다
        await page.getByRole("region", { name: "채널의 시작" }).getByRole("button", { name: "프로젝트 만들기" }).click();
        await page.getByRole("textbox", { name: "이름", exact: true }).fill(project);
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);

        const channel = page.getByRole("list", { name: "채널", exact: true }).getByRole("link", { name: new RegExp(project) });

        await expect(channel).toContainText(team);
        await page.goto("/sessions");
        await channel.click();
        await expect(page.locator('[data-slot="channel-header"]').getByRole("heading", { name: project })).toBeVisible();
        await expect(page.getByRole("tab")).toHaveText(["메시지", "계획", "메모리", "파일 및 링크"]);
        await expect(page.getByRole("region", { name: "채널의 시작" })).toContainText(`코디네이터(${agent})`);
        await page.getByRole("tab", { name: "메모리" }).click();
        await expect(page.getByText("아직 메모리가 없어요")).toBeVisible();

        // 「파일 및 링크」에서 파일을 쓰고 고치면 판이 1 에서 2 로 오른다
        await page.getByRole("tab", { name: "파일 및 링크" }).click();
        await driveReady(page);
        await page.getByRole("button", { name: "새 파일" }).first().click();
        await page.getByRole("textbox", { name: "경로" }).fill("브리프.md");
        await page.getByRole("textbox", { name: "내용" }).fill("# 첫 판");
        await page.getByRole("button", { name: "파일 만들기" }).click();

        const file = page.getByRole("region", { name: "브리프.md" });

        await expect(file.getByText("버전 1", { exact: true }).first()).toBeVisible();
        await file.getByRole("button", { name: "고치기" }).click();
        await file.getByRole("textbox", { name: "내용" }).fill("# 둘째 판");
        await file.getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(file.getByRole("list", { name: "버전 기록" }).getByRole("listitem")).toHaveCount(2);
        await expect(file.getByRole("button", { name: /버전 2.*지금 버전/ })).toBeVisible();

        // 루트 메뉴 「에이전트」로 들어갔다가 「←」로 맨 위 겹으로 돌아온다
        await page.getByRole("list", { name: "루트 메뉴" }).getByRole("link", { name: "에이전트" }).click();
        await expect(page).toHaveURL(/\/agents\/overview$/);
        await expect(page.getByRole("combobox", { name: "작업 공간" })).toHaveValue("default");
        await expect(page.getByRole("list", { name: "채널", exact: true })).toHaveCount(0);
        await page.getByRole("button", { name: "에이전트", exact: true }).click();
        await expect(page.getByRole("list", { name: "채널", exact: true }).getByRole("link", { name: new RegExp(project) })).toBeVisible();
        await expect(page).toHaveURL(/\/agents\/overview$/);
    });

    test("조직의 「전체」 팀은 사이드바에 서고, 나는 처음부터 팀원이며, 사람에게는 「팀에서 빼기」가 없다", async ({ page }) =>
    {
        await page.goto("/sessions");
        await page.getByRole("list", { name: "팀", exact: true }).getByRole("link", { name: "전체", exact: true }).click();
        await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}$/);
        await page.getByRole("button", { name: /^팀원 \d+명$/ }).click();

        const members = page.getByRole("dialog");

        await expect(members.getByText("조직의 모든 사람이 들어 있는 팀이에요.", { exact: false })).toBeVisible();
        await expect(members.getByRole("list", { name: "팀원" })).toContainText(ME.name);
        await expect(members.getByRole("button", { name: "팀에서 빼기" })).toHaveCount(0);
    });

    test("머리의 팀 이름(⌄)이 팀 정보 창을 열고 탭(정보 · 멤버 · 설정)이 서며, 사이드바의 「팀 둘러보기」 창에서 팀을 찾아 연다", async ({ page, request }) =>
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
        await page.keyboard.press("Escape");

        // 팀 둘러보기: 찾아서 연다
        await page.getByRole("button", { name: "팀 둘러보기" }).click();

        const browse = page.getByRole("dialog", { name: "팀 둘러보기" });

        await browse.getByRole("textbox", { name: "팀 찾기" }).fill(name);
        await expect(browse.getByRole("list", { name: "팀" }).getByRole("listitem")).toHaveCount(1);
        await browse.getByRole("button", { name: /열기$/ }).click();
        await expect(page).toHaveURL(new RegExp(`/teams/${team.id}$`));
    });
});
