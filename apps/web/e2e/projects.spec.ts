import { expect, test, type Locator, type Page } from "@playwright/test";

import { composer, deploy, deployChannelAgent, transcript } from "./helpers";

/**
 * 프로젝트(2026-11-17). 코디네이터는 늘 하모니이고 가운데에 하모니의 채널 세션이 선다. 하모니는 이 프로젝트의 에이전트에게 일을 맡기고, 그 에이전트는
 * 제 세션에서 일하며 그 세션이 오른쪽 「세션」 탭에 선다. 첫 테스트는 테이프 `recordings/project-harmony` 로 실행된다.
 *
 * ⚠ 테이프로 도는 테스트는 새 조직에 시나리오와 같은 이름(「팀장」 · 「리서처」 · 프로젝트 「가을 캠페인」)을 같은 차례로 세운다. 팀은 걷어(2026-11-20)
 *    리서처는 프로젝트에 바로 더한다. 모델이 도구에 실은 번호는
 *    테이프에 이름표로 적혀 재생할 때 지금의 번호로 바뀌는데, 이름과 순서가 뜰 때와 같아야 맞는다(2026-11-10).
 */
const ASK = "리서처에게 20대 캠핑 인구에 대해 아는 것을 세 줄로 정리해 달라고 맡겨 줘. 리서처는 웹을 쓰지 말고 아는 것만 세 줄로 답하면 돼. 스레드는 내가 확인하고 끝낼게.";

/**
 * 코디네이터가 적힌 프로젝트의 가운데 머리.
 *
 * ⚠ 기다리는 얼굴(`ProjectWorkspacePending`)도 같은 `project-header` 를 세우고, 스트리밍으로 화면이 드러나는 동안은 숨은 진짜 머리와 잠깐
 *    함께 있다. 둘을 만나면 strict 위반이 재시도 없이 터지므로(전체 e2e 에서 흔들리던 실패, 2026-12-09) 코디네이터가 적힌 머리만 고른다.
 */
const projectHeader = (page: Page): Locator => page.locator('[data-slot="project-header"]').filter({ hasText: "하모니 · 코디네이터" });

test.describe("프로젝트", () =>
{
    test("프로젝트를 열면 하모니가 코디네이터로 가운데에 서고, 하모니에게 맡긴 일을 프로젝트의 에이전트(리서처)가 제 세션에서 하며, 그 세션을 오른쪽 「세션」 탭에서 누르면 리서처와의 대화와 답할 입력칸이 오른쪽에 서고, 사람이 「완료하기」로 끝내면 그 세션이 「해결됨」에 서며 하모니가 끝난 스레드의 알림으로 다시 실행된다", async ({ page }) =>
    {
        const request = page.request;

        // ⚠ 새 조직으로 옮긴다(조직 쿠키는 이 테스트의 문맥에만 실린다). 테이프 `recordings/project-harmony` 와 같은 이름 · 같은 차례로 세운다
        expect((await request.post("/api/orgs", { data: { name: `프로젝트 ${crypto.randomUUID().slice(0, 8)}` } })).ok()).toBe(true);

        const leadId = await deployChannelAgent(request, "팀장");
        const researcherId = await deployChannelAgent(request, "리서처");
        const project = await (await request.post("/api/projects", { data: { name: "가을 캠페인", visibility: "public" } })).json() as { id: string };

        // ⚠ 팀장은 뜬 장면과 고용 차례를 맞추려고만 고용하고 프로젝트에는 더하지 않는다(테이프의 번호 이름표가 고용 차례를 따른다)
        expect(leadId).not.toBe("");
        expect((await request.post(`/api/projects/${project.id}/invitees`, { data: { invitee: { type: "instance", instanceId: researcherId } } })).status()).toBe(201);

        await page.goto(`/projects/${project.id}`);
        await expect(projectHeader(page)).toBeVisible();
        await expect(page.getByRole("region", { name: "코디네이터 소개" })).toContainText("하모니에게 일을 맡기면");

        // 「에이전트」 탭: 하모니가 맨 위이고 더한 리서처가 이 프로젝트의 에이전트다
        // ⚠ 화면이 깨어나기 전에 누르면 놓친다. 눌림이 설 때까지 다시 누른다
        const agentsTab = page.getByRole("tablist", { name: "사이드 패널" }).getByRole("tab", { name: /^에이전트/ });

        await expect(async () =>
        {
            await agentsTab.click();
            await expect(agentsTab).toHaveAttribute("aria-selected", "true", { timeout: 1000 });
        }).toPass();
        await expect(page.getByRole("list", { name: "이 프로젝트의 에이전트" })).toContainText("하모니");
        await expect(page.getByRole("list", { name: "이 프로젝트의 에이전트" })).toContainText("리서처");

        // 패널 머리: 닫으면 가운데 머리에 「사이드 패널 열기」가 서고 누르면 마지막에 연 탭으로 다시 연다. 「크게 보기」는 가운데 대화를 내리고 패널이 창을 다 쓴다
        await page.getByRole("button", { name: "사이드 패널 닫기" }).click();
        await expect(page.getByRole("tablist", { name: "사이드 패널" })).toHaveCount(0);
        await page.getByRole("button", { name: "사이드 패널 열기" }).click();
        await expect(agentsTab).toHaveAttribute("aria-selected", "true");
        await page.getByRole("button", { name: "크게 보기" }).click();
        await expect(page.getByRole("region", { name: "코디네이터 소개" })).toHaveCount(0);
        await page.getByRole("button", { name: "원래 크기로" }).click();
        await expect(page.getByRole("region", { name: "코디네이터 소개" })).toBeVisible();
        await page.getByRole("tablist", { name: "사이드 패널" }).getByRole("tab", { name: /^세션/ }).click();

        await composer(page).fill(ASK);
        await composer(page).press("Enter");

        // 가운데: 사람의 말이 하모니의 대화에 선다. 하모니가 맡기는 말은 녹화마다 달라 단언하지 않는다
        await expect(transcript(page)).toContainText(ASK);

        // 오른쪽: 리서처가 제 세션에서 답하면 그 세션이 「유휴」에 선다. 누르면 리서처와의 대화와 「완료하기」가 오른쪽에 선다
        // ⚠ 2026-11-23 의 녹화에서 리서처는 「내가 끝낼게」라는 말대로 스스로 끝내지 않았고, 사람이 「완료하기」로 끝냈다(시나리오의 `complete`, docs/findings.md)
        await expect(page.getByRole("button", { name: /^유휴 · 1/ })).toBeVisible({ timeout: 30_000 });
        await page.getByRole("button", { name: /리서처, 쉬는 중$/ }).click();
        await expect(page).toHaveURL(/[?&]session=[0-9a-f-]{36}/);
        await expect(page.getByRole("button", { name: "세션 목록으로" })).toBeVisible();
        await expect(page.getByText("20대", { exact: false }).last()).toBeVisible();
        await page.getByRole("button", { name: "완료하기" }).click();
        // 끝낸 세션에는 「완료하기」가 서지 않고, 리서처에게 답할 입력칸은 선다(답하면 스레드를 다시 연다). 목록에서는 「해결됨」에 선다
        await expect(page.getByRole("button", { name: "완료하기" })).toHaveCount(0);
        await expect(page.getByRole("textbox").last()).toHaveAttribute("placeholder", /리서처에게 답하기/);
        await page.getByRole("button", { name: "세션 목록으로" }).click();
        await expect(page.getByRole("button", { name: /^해결됨 · 1/ })).toBeVisible();

        // 가운데(첫 대화 칸): 하모니가 끝난 스레드의 알림으로 다시 실행되어 정리하고 턴을 마친다
        await expect(transcript(page).first()).toContainText("끝난 스레드를 보고 다시 실행했어요");
        await expect(composer(page).first()).toHaveAttribute("placeholder", "하모니에게 말해 보세요", { timeout: 30_000 });
        await expect(transcript(page).first()).not.toContainText("테이프");
    });

    test("사이드바의 「프로젝트 만들기」 창은 이름 · 목적 · 공개 범위만 받고(팀 · 코디네이터를 고르지 않는다), 만들면 하모니가 코디네이터인 프로젝트로 간다", async ({ page }) =>
    {
        const name = `팀 없는 프로젝트 ${Date.now()}`;

        await page.goto("/projects");
        await page.getByRole("button", { name: "프로젝트 만들기" }).click();

        const dialog = page.getByRole("dialog", { name: "새 프로젝트" });

        await expect(dialog.getByRole("combobox")).toHaveCount(0);
        await dialog.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(name);
        await dialog.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        await expect(projectHeader(page)).toBeVisible();
    });

    test("코디네이터를 넘겨 열면 400 이고, 연 프로젝트의 코디네이터는 바꿀 수 없어 409 이며, 사람을 프로젝트에 초대하는 창구는 없어 404 다", async ({ request }) =>
    {
        const stamp = Date.now();
        const agent = await deploy(request, `맡고 싶은 이 ${stamp}`);
        const refused = await request.post("/api/projects", { data: { name: `코디네이터를 고른 프로젝트 ${stamp}`, coordinator: { type: "instance", instanceId: agent } } });
        const opened = await (await request.post("/api/projects", { data: { name: `하모니의 프로젝트 ${stamp}` } })).json() as { readonly id: string };
        const changed = await request.put(`/api/projects/${opened.id}/coordinator`, { data: { coordinator: { type: "instance", instanceId: agent } } });

        expect(refused.status()).toBe(400);
        expect(await refused.json()).toEqual({ error: "프로젝트의 코디네이터는 늘 하모니예요. 코디네이터를 빼고 다시 보내 주세요." });
        expect(changed.status()).toBe(409);
        // ⚠ 프로젝트의 사람은 연 사람 한 명이다(2026-11-17). 에이전트는 그대로 더한다
        expect((await request.post(`/api/projects/${opened.id}/invitees`, { data: { invitee: { type: "user", userId: crypto.randomUUID() } } })).status()).toBe(404);
        expect((await request.post(`/api/projects/${opened.id}/invitees`, { data: { invitee: { type: "instance", instanceId: agent } } })).status()).toBe(201);
    });
});
