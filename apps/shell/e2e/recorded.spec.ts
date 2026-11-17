import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { approveUntilIdle, composer, debugMode, idle, newDm, readmeText, say, send, transcript } from "./helpers";

/**
 * 실물 녹화를 재생한다. 녹화마다 테스트 하나다.
 *
 * ⚠ 테이프(`recordings/<이름>/`)로 실행되는 테스트는 모델의 답만 테이프에서 오고 도구는 진짜로 실행된다(2026-11-09). 모델이 지은 글(명령의 설명 · 답)은 그 테이프에서 왔다.
 *   다시 뜨면(`npm run record -- <이름>`) 바뀌므로 그 글을 테이프에 맞춰 고친다. 우리가 정하는 것(카드 · 칩 · 사이드 패널의 묶음)은 그대로다.
 * ⚠ 재생은 녹화를 첫 메시지로 찾는다. 테이프는 시나리오의 모델 · 권한 방식으로 실행되고, 옛 녹화는 뜰 때 선택한 것이 이벤트에 남아 있다.
 */
const ALWAYS = "`node src/index.js` 를 실행해서 나온 한 줄을 그대로 알려 줘. 다른 명령은 실행하지 마";
const ALWAYS_AGAIN = "같은 명령을 한 번 더 실행해 줘. 다른 명령은 실행하지 마";
const LONG_COMMAND = "`node -e \"setTimeout(() => console.log('끝'), 30000)\"` 를 실행해 줘. 끝나면 끝났다고 말해 줘";
const WHAT_STOPPED = "방금 멈춘 명령이 무엇이었는지 한 줄로 말해 줘";
const PICTURE = "이 그림에 적힌 숫자와 도형의 색을 한 줄로 말해 줘";
const LINK_HAIKU = "README 의 설치 방법 절에 `npm link` 한 줄을 더해 줘";
const LINK_OPUS = "README 의 설치 방법 절에 `npm link` 한 줄을 더해 줘. 다른 곳은 고치지 마";
const BACKGROUND = "작업 목록을 세워서 차례로 해 줘. 1) `sleep 20` 을 백그라운드로 띄우기 2) 그동안 src/index.js 의 명령 수 세기 3) 백그라운드 작업이 끝나면 결과 말하기. 끝나기를 기다리는 명령은 따로 돌리지 말고, 끝났다는 알림이 오면 그때 결과를 말해 줘";
const REMEMBER = "나는 커밋 메시지를 한국어로 쓰는 걸 좋아해. 이 선호를 기억해 둬";
const RECALL = "내 커밋 메시지 선호가 뭐였는지 말해 줘";
const LOOK_UP = "메모리에 내 선호가 적혀 있는지 봐 줘";
const ASK = "README 의 설치 방법 절에 설치 명령 한 줄을 더해 줘. 고치기 전에 AskUserQuestion 도구로 npm 과 yarn 가운데 무엇으로 적을지 나에게 꼭 물어 보고, 내가 고른 것으로 적어 줘";
const SUBAGENT = "하위 에이전트(Agent)에게 src/index.js 를 읽고 `node src/index.js` 를 Bash 로 꼭 한 번 실행해 결과를 요약하게 시켜 줘. 너는 그 요약만 전해 줘";

const approvals = (page: Page) => page.locator('[data-slot="approval"]');

/** 세션 정보 레일. 디버그 모드에서(2026-11-17) 연 사이드 패널이 없으면 기본으로 서고 컨텍스트는 늘 펴져 있다. 레일이 꺼져 있을 때만 머리의 단추로 켠다 */
const contextOf = async (page: Page) =>
{
    const info = page.getByRole("region", { name: "세션 정보" });

    if (!(await info.isVisible()))
    {
        await page.getByRole("button", { name: "세션 정보" }).click();
    }

    return info;
};

/** 머리의 「더 보기」 메뉴에서 사이드 패널 하나를 켠다 */
const openFromMenu = async (page: Page, name: RegExp): Promise<void> =>
{
    await page.locator('[data-slot="session-header"]').getByRole("button", { name: "더 보기" }).click();
    await page.getByRole("menuitemcheckbox", { name }).click();
    await page.keyboard.press("Escape");
};

test.describe("실물 녹화", () =>
{
    test("「항상 허용」을 누르면 다음 턴에 같은 명령을 다시 묻지 않는다", async ({ page }) =>
    {
        await send(page, ALWAYS);
        await expect(approvals(page)).toHaveCount(1);
        await page.getByRole("button", { name: "항상 허용" }).click();
        await idle(page);

        await say(page, ALWAYS_AGAIN);
        await approveUntilIdle(page);

        await expect(transcript(page).locator('[data-slot="markdown"]').filter({ hasText: "사용법: todo add" })).toHaveCount(2);
        await expect(approvals(page)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "허용", exact: true })).toHaveCount(0);
    });

    test("실행되는 명령을 멈추면 그 호출이 실패로 접히고 「멈췄어요」만 서며, 이어 말하면 멈춘 명령을 기억한다", async ({ page }) =>
    {
        // ⚠ 테이프 `recordings/long-command` 는 명령이 실행되는 동안 「멈추기」를 누르고 떴다. 재생에서도 명령이 진짜로 실행되기 시작하면 사람이 누른다
        await send(page, LONG_COMMAND);
        // ⚠ 모델이 지은 설명에 기대지 않고, 도구 호출 줄이 서면(명령이 실행되기 시작하면) 누른다
        await expect(transcript(page).getByRole("button", { name: "펼치기" }).first()).toBeVisible({ timeout: 45_000 });
        await page.getByRole("button", { name: "멈추기" }).click();
        await expect(transcript(page).getByText("멈췄어요")).toBeVisible();
        await idle(page);

        await expect(transcript(page).getByText("실패")).toBeVisible();
        await expect(transcript(page).getByText("ede_diagnostic", { exact: false })).toHaveCount(0);

        await say(page, WHAT_STOPPED);
        await approveUntilIdle(page);
        await expect(transcript(page).getByText("방금 멈춘 명령은", { exact: false })).toBeVisible();
    });

    test("그림을 붙여 보내면 말의 줄에 그림이 서고, 모델이 그림을 읽은 답이 온다", async ({ page }) =>
    {
        await newDm(page);
        await page.getByLabel("파일 또는 사진 추가").setInputFiles(join(__dirname, "fixtures", "picture.png"));
        await composer(page).fill(PICTURE);
        await composer(page).press("Enter");
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await approveUntilIdle(page);

        await expect(transcript(page).getByRole("img", { name: "picture.png" })).toBeVisible();
        await expect(transcript(page).getByText("숫자는 37이고, 도형은 파란색 원입니다.")).toBeVisible();
    });

    test("「자동」이면 묻지 않고 고치며, 세션 정보에 실행된 모델과 비용과 문맥이 선다(Haiku · 낮음과 Opus · 중간)", async ({ page }) =>
    {
        await debugMode(page);
        await send(page, LINK_HAIKU);
        await approveUntilIdle(page);

        // ⚠ 배포의 세션은 사라져도 되는 작업 폴더(`work/`)에서 고친다. 「바뀐 파일」 카드와 세션 정보의 결과물은 드라이브에 새 버전을 올릴 때만 서므로 여기서는 서지 않는다
        await expect(approvals(page)).toHaveCount(0);

        const haiku = await contextOf(page);

        await expect(haiku.getByText(/^Haiku 5\.5 · 창/)).toBeVisible();
        await expect(haiku.getByText(/^마지막 턴 · \d+턴 · [\d.]+초 · \$[\d.]+$/)).toBeVisible();
        await expect(haiku.getByText(/^\d+% 사용됨/)).toBeVisible();
        await expect(haiku.getByText(/k \/ 1M$/)).toBeVisible();

        expect(await readmeText(page)).toContain("npm link");

        await send(page, LINK_OPUS);
        await approveUntilIdle(page);

        await expect(approvals(page)).toHaveCount(0);

        const opus = await contextOf(page);

        await expect(opus.getByText(/^Opus 5\.5 · 창/)).toBeVisible();
        await expect(opus.getByText(/^마지막 턴 · \d+턴 · [\d.]+초 · \$[\d.]+$/)).toBeVisible();
    });

    test("백그라운드 작업이 남으면 답을 마친 뒤에도 SDK 가 기다렸다가, 작업이 끝나면 다시 깨어 결과를 더하고, 턴의 끝에 칩이 서며 칩을 누르면 사이드 패널에 끝난 명령 둘이 선다", async ({ page }) =>
    {
        await send(page, BACKGROUND);
        await approveUntilIdle(page);

        const answers = transcript(page).locator('[data-slot="markdown"]');

        // ⚠ 테이프로 실행되면 `sleep 20` 이 진짜로 실행된다. 끝났다는 알림에 다시 깨어 둘째 답을 내기까지 기다린다
        await expect(answers.filter({ hasText: "작업 목록을 세웠습니다" })).toHaveCount(1);
        await expect(answers.filter({ hasText: "은 끝났습니다" })).toHaveCount(1, { timeout: 45_000 });
        await idle(page);

        // 백그라운드로 띄운 것은 `sleep 20` 하나다. 앞에서 실행된 `wc -l` 은 칩이 세지 않는다
        const chip = transcript(page).locator('[data-slot="background-chip"]');

        await expect(chip).toHaveCount(1);
        await expect(chip).toHaveText("백그라운드 명령어 1개 완료");
        await chip.click();

        const background = page.getByRole("region", { name: "백그라운드 작업" });

        await expect(background.getByRole("button", { name: "실행 중 0" })).toBeVisible();
        await expect(background.getByRole("button", { name: "완료 2" })).toBeVisible();
        await expect(background.getByText("Run sleep 20 in the background")).toBeVisible();
        await expect(background.getByText("Inspect src/index.js and count command-related lines")).toBeVisible();

        await background.getByRole("button", { name: /Inspect src\/index\.js and count command-related lines/ }).click();
        await expect(background.getByText("wc -l src/index.js", { exact: false })).toBeVisible();

        await background.getByRole("button", { name: "완료한 작업 삭제" }).click();
        await expect(background.getByRole("button", { name: "완료 0" })).toBeVisible();
        await expect(background.getByText("Run sleep 20 in the background")).toHaveCount(0);
    });

    test("에이전트가 객관식으로 물으면 질문 카드가 서고, 보기를 선택해 답하면 카드가 답한 줄로 접히며 모델이 그 답대로 README 를 고친다", async ({ page }) =>
    {
        // ⚠ 테이프 `recordings/ask-question` 은 첫 보기로 답하고 떴다. 다른 보기를 선택하면 다음 호출이 테이프와 짝지어지지 않는다
        await send(page, ASK);

        const card = transcript(page).locator('[data-slot="question"]');

        await expect(card).toBeVisible({ timeout: 30_000 });
        await expect(card.getByText("패키지 도구")).toBeVisible();

        const answer = card.getByRole("button", { name: "답하기" });

        await expect(answer).toBeDisabled();
        await card.getByRole("radio", { name: /^npm \(Recommended\)/ }).click();
        await answer.click();

        const answered = transcript(page).locator('[data-slot="question-answered"]');

        await expect(answered).toContainText("npm (Recommended)");
        await expect(card).toHaveCount(0);
        await approveUntilIdle(page);

        await expect(transcript(page).locator('[data-slot="markdown"]').filter({ hasText: "README 설치 절에 npm 명령을 적었습니다" })).toBeVisible();
        expect(await readmeText(page)).toContain("npm install");
    });

    test("하위 에이전트를 호출하면 사이드 패널에 그 에이전트가 한 줄로 서고 띄운 명령이 「작업」 아래 접히며, 줄을 누르면 사이드 패널 안에서 그 에이전트의 대화로 들어갔다가 돌아온다", async ({ page }) =>
    {
        await send(page, SUBAGENT);
        await approveUntilIdle(page);
        // ⚠ Agent 도구는 하위 에이전트를 띄우고 먼저 답한 뒤, 보고가 오면 다시 깨어 그 요약을 전한다
        await expect(transcript(page).getByText("한 번 실행한 결과입니다", { exact: false })).toBeVisible({ timeout: 45_000 });
        await idle(page);

        // 하위 에이전트가 호출한 도구는 세션의 대화에 서지 않는다. 그 에이전트의 페이지에만 선다
        await expect(transcript(page).getByText("한 번 실행한 결과입니다", { exact: false })).toBeVisible();
        await expect(transcript(page).getByText("Run src/index.js once and print exit code")).toHaveCount(0);

        await openFromMenu(page, /백그라운드 작업/);

        const background = page.getByRole("region", { name: "백그라운드 작업" });
        const agent = background.locator('li[data-kind="agent"]');

        await expect(background.getByRole("button", { name: "완료 1" })).toBeVisible();
        await expect(agent).toHaveCount(1);
        // 끝난 줄과 앞에서 실행된 셸 명령에는 멈추기가 서지 않는다
        await expect(background.getByRole("button", { name: "작업 멈추기" })).toHaveCount(0);
        await expect(agent.getByRole("button", { name: "src/index.js 실행 요약" })).toBeVisible();

        await agent.getByRole("button", { name: "작업 펼치기" }).click();
        await expect(agent.getByRole("button", { name: "작업 1개" })).toHaveAttribute("aria-expanded", "true");
        await agent.getByRole("button", { name: "종료됨 1개" }).click();
        await expect(agent.getByText("Run src/index.js once and print exit code")).toBeVisible();

        await agent.getByRole("button", { name: "src/index.js 실행 요약" }).click();

        const layer = background.locator('[data-slot="subagent"]');
        const calls = layer.locator('[data-slot="tool-calls"]');

        await expect(background.getByRole("heading", { name: /src\/index\.js 실행 요약/ })).toBeVisible();
        await expect(background.getByRole("button", { name: "완료한 작업 삭제" })).toHaveCount(0);
        await expect(background.getByRole("button", { name: "크게 보기" })).toBeVisible();
        await expect(background.getByRole("textbox")).toHaveCount(0);
        // 하위 에이전트가 넘긴 보고는 도구 호출로 세지 않고 그 에이전트의 마지막 메시지로 선다
        await expect(calls).toHaveCount(1);
        await expect(calls).toContainText(/읽음 .+, 실행됨 명령 1개/);
        await expect(calls).not.toContainText("SubagentHandback");
        await expect(layer.locator('[data-slot="markdown"]').filter({ hasText: "src/index.js 요약" })).toBeVisible();
        await calls.getByRole("button", { name: /실행됨 명령 1개/ }).click();
        await expect(layer.getByText("Run src/index.js once and print exit code")).toBeVisible();

        await background.getByRole("button", { name: "목록으로 돌아가기" }).click();
        await expect(background.getByRole("button", { name: "완료 1" })).toBeVisible();
        await expect(layer).toHaveCount(0);

        // 사이드 패널을 닫았다 다시 열면 들어가 있던 페이지가 아니라 목록부터 보인다
        await agent.getByRole("button", { name: "src/index.js 실행 요약" }).click();
        await expect(layer).toBeVisible();
        await background.getByRole("button", { name: "닫기" }).click();
        await openFromMenu(page, /백그라운드 작업/);
        await expect(background.getByRole("button", { name: "완료 1" })).toBeVisible();
        await expect(layer).toHaveCount(0);
    });

    test("배포에 기억해 두라고 하면 메모리에 적었다는 알림이 서고, 그 DM 을 보관한 뒤 같은 배포와의 새 DM 은 메모리로 기억하며 다른 배포는 비어 있다", async ({ page }) =>
    {
        const stamp = Date.now();
        const agent = await (await page.request.post("/api/agents", {
            data: {
                name: `할 일 관리인 ${stamp}`,
                model: { id: "claude-opus-5-5" },
                system: "너는 할 일 CLI 저장소를 돌보는 관리인이야. 사람이 알려 준 선호와 저장소에서 알아낸 사실은 메모리에 적어 두고, 일을 시작할 때 메모리를 먼저 읽어.",
                tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }],
                mcp_servers: [],
                skills: [],
                hooks: [],
            },
        })).json() as { id: string };
        const deploy = async (name: string): Promise<string> =>
            ((await (await page.request.post(`/api/agents/${agent.id}/instances`, { data: { name } })).json()) as { id: string }).id;
        const first = await deploy(`관리인 가 ${stamp}`);
        const second = await deploy(`관리인 나 ${stamp}`);
        const ask = async (instanceId: string, text: string): Promise<void> =>
        {
            await page.goto(`/sessions?instance=${instanceId}`);
            await expect(page.locator('[data-slot="first-message"]')).toHaveAttribute("data-recipient", instanceId);
            await composer(page).fill(text);
            await composer(page).press("Enter");
            await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
            await approveUntilIdle(page);
        };

        await ask(first, REMEMBER);
        await expect(page.locator('[data-slot="session-header"]')).toContainText(`관리인 가 ${stamp} · v1`);
        await expect(transcript(page).getByText(/^메모리에 적었어요 · /)).toBeVisible();

        // ⚠ DM 은 (배포, 사람)마다 대화 하나라 이어 물으면 대화 맥락으로 기억한다. 보관하고 새 DM 을 열어 메모리로만 기억하는지 잰다(테이프 `recordings/deployment-memory`)
        const remembered = page.url();

        expect((await page.request.patch(`/api/sessions/${remembered.split("/").at(-1) ?? ""}`, { data: { archived: true } })).ok()).toBe(true);
        await ask(first, RECALL);
        expect(page.url()).not.toBe(remembered);
        await expect(transcript(page).getByText(REMEMBER)).toHaveCount(0);
        await expect(transcript(page).getByText("커밋 메시지는 한국어로 쓰는 것이 선호", { exact: false })).toBeVisible();

        await ask(second, LOOK_UP);
        await expect(transcript(page).getByText("아직 적혀 있는 선호는 없습니다", { exact: false })).toBeVisible();
    });
});
