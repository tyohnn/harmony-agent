import { expect, test, type APIRequestContext } from "@playwright/test";

import { ME } from "./auth";
import { openTeamDetails } from "./helpers";

/**
 * 11b 의 완료 조건. 배포된 에이전트 둘과 팀장이 있는 팀에서 템플릿을 뽑고, 설명 · 목적 · 채울 칸 · 필요한 앱 · 승인 자리 · 프로젝트의 목적과
 * 폴더를 고쳐 v2 로 저장한 뒤, 버전을 선택하고 v1 과 v2 의 차이를 본다. 넣기 마법사로 칸을 채우고 승인자를 선택해 넣으면 새 팀의 채널에
 * 팀원의 소개가 서고, 그 팀의 템플릿으로 프로젝트를 연다. 넣은 팀과 연 프로젝트의 목적은 칸을 채운 글이다(2026-11-06).
 *
 * ⚠ 팀과 배포된 에이전트는 창구로 세운다. 팀을 꾸리는 화면은 `teams.spec.ts` 가 잰다.
 * ⚠ 화면 사진은 `TEMPLATE_SHOTS` 를 주면 그 폴더에도 남긴다(구성 탭 · 계획 보기 · 소개가 선 팀 채널).
 */
const SHOTS = process.env.TEMPLATE_SHOTS;

const json = async <T>(response: Promise<{ json: () => Promise<unknown>; ok: () => boolean }>): Promise<T> =>
{
    const settled = await response;

    expect(settled.ok()).toBe(true);

    return await settled.json() as T;
};

/** 에이전트 정의 하나와 그 배포된 에이전트 하나를 세우고 배포된 에이전트의 번호를 돌려준다 */
const deploy = async (request: APIRequestContext, agent: string, description: string, deployment: Record<string, unknown>): Promise<string> =>
{
    const created = await json<{ id: string }>(request.post("/api/agents", {
        data: { name: agent, description, model: { id: "claude-opus-5-5" }, tools: [], mcp_servers: [], skills: [], hooks: [] },
    }));

    return (await json<{ id: string }>(request.post(`/api/agents/${created.id}/instances`, { data: deployment }))).id;
};

test.describe("팀 템플릿", () =>
{
    test("팀에서 뽑은 템플릿을 고쳐 v2 로 저장하고 두 버전의 차이를 본 뒤, 넣기 마법사로 넣으면 새 팀 채널에 소개가 서고 템플릿으로 프로젝트를 연다", async ({ page }) =>
    {
        test.setTimeout(120_000);

        const stamp = Date.now();
        const team = `콘텐츠 ${stamp}`;
        const planner = `기획자 ${stamp}`;
        const writer = `작성자 ${stamp}`;
        const injected = `가나 콘텐츠 ${stamp}`;

        // 배포된 에이전트 둘과 팀장이 있는 팀. 배포된 에이전트는 일정을 들지 않아(2026-11-18, 일정은 프로젝트의 트리거) 팀 일정은 템플릿에서 더한다
        const plannerId = await deploy(page.request, `기획 에이전트 ${stamp}`, "이번 주 글감을 정한다", { name: planner });
        const writerId = await deploy(page.request, `작성 에이전트 ${stamp}`, "브리프대로 원고를 쓴다", {
            name: writer,
            initialMessage: "이번 주 글을 써 주세요.",
        });
        const teamId = (await json<{ id: string }>(page.request.post("/api/teams", { data: { name: team, purpose: "매주 글감을 정하고 원고를 써요." } }))).id;

        for (const instanceId of [plannerId, writerId])
        {
            await json(page.request.post(`/api/teams/${teamId}/members`, { data: { member: { type: "instance", instanceId } } }));
        }

        await json(page.request.put(`/api/teams/${teamId}/lead`, { data: { instanceId: plannerId } }));

        // 팀 정보 창 「설정」 탭의 「이 팀으로 템플릿 만들기」가 버전 1 을 저장하고 그 상세로 간다
        await (await openTeamDetails(page, teamId, "설정")).getByRole("button", { name: "이 팀으로 템플릿 만들기" }).click();
        await expect(page).toHaveURL(/\/customize\/templates\/[0-9a-f-]{36}$/);

        const templateUrl = new URL(page.url()).pathname;

        await expect(page.getByRole("heading", { level: 1, name: team })).toBeVisible();
        await expect(page.getByRole("navigation", { name: "이동 경로" })).toContainText(`사용자 지정/템플릿/${team}`);
        await expect(page.getByRole("tab")).toHaveText(["구성", "팀원", "일정", "공간 템플릿", "버전 기록"]);
        await expect(page.getByRole("combobox", { name: "버전" })).toHaveValue("1");
        await expect(page.getByRole("navigation", { name: "이동 경로" }).getByRole("link", { name: "사용자 지정" })).toBeVisible();

        // 구성: 설명 · 채울 칸 · 필요한 앱 · 승인 자리
        const general = page.getByRole("region", { name: "일반" });

        await general.getByRole("textbox", { name: /^설명/ }).fill("주간 콘텐츠를 기획하고 쓰는 팀");
        // 팀에서 뽑은 템플릿은 그 팀의 목적을 담는다. 채울 칸을 넣어 고친다
        await expect(general.getByRole("textbox", { name: /^목적/ })).toHaveValue("매주 글감을 정하고 원고를 써요.");
        await general.getByRole("textbox", { name: /^목적/ }).fill("{{company}}의 글감을 매주 정하고 원고를 써요.");

        const variables = page.getByRole("region", { name: "채울 칸" });

        await variables.getByRole("button", { name: "칸 추가" }).click();
        await variables.getByRole("textbox", { name: "이름", exact: true }).fill("company");
        await variables.getByRole("textbox", { name: "표시 이름" }).fill("회사 이름");

        const apps = page.getByRole("region", { name: "필요한 앱" });

        await apps.getByRole("button", { name: "앱 추가" }).click();
        await apps.getByRole("textbox", { name: "앱 번호" }).fill("search-console");
        await apps.getByRole("checkbox", { name: "대화 읽기" }).click();

        const approvals = page.getByRole("region", { name: "승인 자리" });

        await approvals.getByRole("button", { name: "자리 추가" }).click();
        await approvals.getByRole("textbox", { name: "키" }).fill("marketer");
        await approvals.getByRole("textbox", { name: "자리 이름" }).fill("승인 마케터");

        // 팀원: 팀장의 설명에 채울 칸을 넣는다. 일정: 팀 일정을 하나 더하면 다음 실행이 선다
        await page.getByRole("tab", { name: "팀원" }).click();

        const lead = page.getByRole("region", { name: planner });

        await expect(lead.getByRole("checkbox", { name: "팀 코디네이터로 정하기" })).toBeChecked();
        await lead.getByRole("textbox", { name: /^설명/ }).fill("{{company}}의 이번 주 글감을 정한다");
        await page.getByRole("tab", { name: "일정" }).click();
        await page.getByRole("region", { name: "팀 일정" }).getByRole("button", { name: "일정 추가" }).click();
        await page.getByRole("region", { name: "팀 일정" }).getByRole("textbox", { name: "cron" }).fill("0 9 * * 1");
        await page.getByRole("region", { name: "팀 일정" }).getByRole("textbox", { name: "보낼 메시지" }).fill("이번 주 글감을 정해 주세요.");
        await expect(page.getByRole("region", { name: "팀 일정" }).getByRole("textbox", { name: "cron" })).toHaveValue("0 9 * * 1");
        await expect(page.getByRole("region", { name: "팀 일정" })).toContainText("다음 실행:");

        // 공간 템플릿: 프로젝트 템플릿에 목적과 폴더 하나
        await page.getByRole("tab", { name: "공간 템플릿" }).click();
        await page.getByRole("region", { name: "프로젝트 템플릿" }).getByRole("textbox", { name: /^목적/ }).fill("{{company}}의 이번 달 글을 내요.");
        await page.getByRole("region", { name: "프로젝트 템플릿" }).getByRole("textbox", { name: "폴더" }).fill("원고");
        await page.getByRole("region", { name: "프로젝트 템플릿" }).getByRole("textbox", { name: "폴더" }).press("Enter");

        // 새 버전으로 저장하면 v2 가 최신이고, v1 을 선택하면 읽기만 한다
        await page.locator('[data-slot="save-bar"]').getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(page.getByText("새 버전으로 저장했어요 · v2")).toBeVisible();
        await page.getByRole("tab", { name: "구성" }).click();
        const config = page.getByRole("tabpanel", { name: "구성" });
        await expect(config.getByRole("combobox", { name: "버전" })).toHaveValue("2");
        await expect(page.getByRole("paragraph").filter({ hasText: /^주간 콘텐츠를 기획하고 쓰는 팀$/ })).toBeVisible();
        await config.getByRole("combobox", { name: "버전" }).selectOption("1");
        await expect(config.getByText("지난 버전(v1)을 보고 있어요.", { exact: false })).toBeVisible();
        await expect(config.getByRole("region", { name: "채울 칸" }).getByRole("textbox")).toHaveCount(0);
        await config.getByRole("button", { name: "원본", exact: true }).click();
        await expect(config.getByText("template v1.json")).toBeVisible();
        await config.getByRole("button", { name: "렌더링됨" }).click();
        await config.getByRole("combobox", { name: "버전" }).selectOption("2");
        await expect(config.getByRole("region", { name: "채울 칸" }).getByRole("textbox", { name: "표시 이름" })).toHaveValue("회사 이름");

        if (SHOTS !== undefined)
        {
            await page.screenshot({ path: `${SHOTS}/template-config.png`, fullPage: true });
        }

        // 버전 내력: v1 → v2 의 차이
        await page.getByRole("tab", { name: "버전 기록" }).click();

        const diff = page.getByRole("region", { name: "두 버전의 차이" });

        await expect(page.getByRole("table", { name: "버전", exact: true }).getByRole("row")).toHaveCount(3);
        await expect(diff.getByRole("combobox", { name: "앞 버전" })).toHaveValue("1");
        await expect(diff.getByRole("combobox", { name: "뒤 버전" })).toHaveValue("2");
        await expect(diff.getByRole("list", { name: "일반의 차이" })).toContainText("설명");
        await expect(diff.getByRole("list", { name: "일반의 차이" })).toContainText("주간 콘텐츠를 기획하고 쓰는 팀");
        await expect(diff.getByRole("list", { name: "일반의 차이" })).toContainText("「매주 글감을 정하고 원고를 써요.」 → 「{{company}}의 글감을 매주 정하고 원고를 써요.」");
        await expect(diff.getByRole("list", { name: "프로젝트 템플릿의 차이" })).toContainText("목적");
        await expect(diff.getByRole("list", { name: "팀원의 차이" })).toContainText(`바뀜${planner}에이전트 정의`);
        await expect(diff.getByRole("list", { name: "채울 칸의 차이" })).toContainText("더함회사 이름");
        await expect(diff.getByRole("list", { name: "필요한 앱의 차이" })).toContainText("search-console");
        await expect(diff.getByRole("list", { name: "승인 자리의 차이" })).toContainText("승인 마케터");
        await expect(diff.getByRole("list", { name: "프로젝트 템플릿의 차이" })).toContainText("원고/");
        await diff.getByRole("button", { name: "원본" }).click();
        await expect(diff.getByRole("table", { name: "v1 → v2 차이" })).toContainText('"description": "주간 콘텐츠를 기획하고 쓰는 팀"');

        // 템플릿 목록에 선다
        await page.getByRole("navigation", { name: "이동 경로" }).getByRole("link", { name: "템플릿", exact: true }).click();
        await expect(page.getByRole("table", { name: "템플릿" }).getByRole("row", { name: new RegExp(team) })).toContainText("v2");
        await page.goto(templateUrl);

        // 넣기: 조직 → 채울 칸 → 승인자 → 계획 보기
        await page.getByRole("button", { name: "넣기" }).click();
        await expect(page).toHaveURL(new RegExp(`${templateUrl}/inject$`));
        await expect(page.getByRole("heading", { level: 1, name: "템플릿 넣기" })).toBeVisible();
        await expect(page.getByRole("combobox", { name: "넣을 조직" }).locator("option:checked")).toHaveText("Playground");
        await expect(page.getByRole("combobox", { name: "버전", exact: true }).locator("option:checked")).toHaveText("v2 최신");
        await page.getByRole("textbox", { name: "팀 이름" }).fill(injected);
        await page.getByRole("button", { name: "다음" }).click();

        const values = page.getByRole("region", { name: "채울 칸" });

        await expect(values.getByRole("textbox", { name: "회사 이름" })).toBeVisible();
        await page.getByRole("button", { name: "다음" }).click();
        await expect(values.getByText("채워 주세요.")).toBeVisible();
        // 칸을 채워 목적이 200자를 넘으면 계획 보기에서 알리고 넣지 않는다
        await values.getByRole("textbox", { name: "회사 이름" }).fill("가".repeat(190));
        await page.getByRole("button", { name: "다음" }).click();

        const approvers = page.getByRole("region", { name: "승인자" });

        await expect(approvers.getByRole("combobox", { name: "승인 마케터" })).toBeVisible();
        await expect(approvers.getByText("이 자리를 맡을 사람을 선택해 주세요.")).toHaveCount(0);
        await page.getByRole("button", { name: "다음" }).click();
        await expect(approvers.getByText("이 자리를 맡을 사람을 선택해 주세요.")).toBeVisible();
        await approvers.getByRole("combobox", { name: "승인 마케터" }).selectOption({ label: ME.name });
        await page.getByRole("button", { name: "다음" }).click();

        const review = page.getByRole("region", { name: "계획 보기" });

        await expect(review.getByRole("list", { name: "고칠 곳" })).toContainText("일반 · 목적: 채운 값을 넣으면 200자를 넘어요.");
        await expect(page.getByRole("button", { name: "넣기", exact: true })).toBeDisabled();
        await page.getByRole("button", { name: "이전" }).click();
        await page.getByRole("button", { name: "이전" }).click();
        await values.getByRole("textbox", { name: "회사 이름" }).fill("가나 커피");
        await page.getByRole("button", { name: "다음" }).click();
        await expect(approvers.getByRole("combobox", { name: "승인 마케터" })).toBeVisible();
        await page.getByRole("button", { name: "다음" }).click();

        await expect(review.getByRole("region", { name: "팀", exact: true })).toContainText("가나 커피의 글감을 매주 정하고 원고를 써요.");
        await expect(review.getByRole("region", { name: "팀", exact: true })).toContainText("가나 커피의 이번 달 글을 내요.");

        await expect(review.getByRole("table", { name: "넣을 팀원" }).getByRole("row")).toHaveCount(3);
        await expect(review.getByRole("table", { name: "넣을 팀원" })).toContainText("지금 실행할 때 첫 메시지");
        await expect(review.getByRole("region", { name: "승인자" })).toContainText(`승인 마케터 · ${ME.name}`);
        await expect(review.getByRole("list", { name: "빠진 앱" })).toContainText("search-console");
        await expect(review.getByRole("list", { name: "빠진 앱" }).getByRole("button", { name: "설치하기" })).toHaveAttribute("href", "/apps");
        await expect(review.getByRole("list", { name: "소개" })).toContainText("가나 커피의 이번 주 글감을 정한다");

        if (SHOTS !== undefined)
        {
            await page.screenshot({ path: `${SHOTS}/inject-review.png`, fullPage: true });
        }

        // 넣으면 새 팀의 채널로 가고, 팀장부터 팀원의 소개가 그 배포된 에이전트의 메시지로 선다
        await page.getByRole("button", { name: "넣기", exact: true }).click();
        await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="channel-header"]').getByRole("heading", { name: injected })).toBeVisible();

        const plannerIntro = page.getByRole("article", { name: `${planner}의 메시지` });
        const writerIntro = page.getByRole("article", { name: `${writer}의 메시지` });

        await expect(plannerIntro).toContainText("이 팀의 팀 코디네이터예요.");
        await expect(plannerIntro).toContainText("하는 일: 가나 커피의 이번 주 글감을 정한다");
        await expect(writerIntro).toContainText("하는 일: 브리프대로 원고를 쓴다");
        await expect(page.locator('[data-slot="message"]').filter({ hasText: "안녕하세요" }).first()).toHaveAttribute("aria-label", `${planner}의 메시지`);
        await expect(plannerIntro.locator('[data-slot="thread-footer"]')).toHaveCount(0);

        if (SHOTS !== undefined)
        {
            await page.screenshot({ path: `${SHOTS}/team-introductions.png` });
        }

        // 그 팀의 정보 창에서 출처를 보고, 설정 탭에서 템플릿으로 프로젝트를 연다
        await page.locator('[data-slot="channel-header"]').locator('[aria-haspopup="dialog"]').click();
        await expect(page.locator('[data-slot="team-template"]')).toContainText(`${team} v2 템플릿에서 넣은 팀이에요.`);
        await expect(page.getByRole("textbox", { name: "목적" })).toHaveValue("가나 커피의 글감을 매주 정하고 원고를 써요.");
        await page.getByRole("tab", { name: "설정" }).click();
        await page.getByRole("button", { name: "템플릿으로 프로젝트 만들기" }).click();

        const dialog = page.getByRole("dialog");

        await expect(dialog.getByRole("list", { name: "생길 폴더와 파일" })).toContainText("원고/");
        await dialog.getByRole("textbox", { name: "이름" }).fill(`11월 콘텐츠 ${stamp}`);
        await dialog.getByRole("button", { name: "만들기" }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="project-header"]').getByRole("heading", { name: `11월 콘텐츠 ${stamp}` })).toBeVisible();
        await expect(page.getByRole("region", { name: "코디네이터 소개" })).toContainText("하모니에게 일을 맡기면");

        const projectId = new URL(page.url()).pathname.split("/").at(-1) ?? "";

        expect(await json<{ purpose: string }>(page.request.get(`/api/channels/project/${projectId}/purpose`))).toMatchObject({ purpose: "가나 커피의 이번 달 글을 내요." });
    });
});
