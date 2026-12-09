import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

/**
 * e2e 가 함께 쓰는 걸음. 창은 녹화를 재생하는 커널(`KERNEL_MODE=replay`)과 함께 뜬다(`playwright.config.ts`).
 *
 * ⚠ 단언한 글과 수치는 `recordings/` 의 실물 녹화에서 왔다. 녹화를 다시 뜨면 새 녹화에 맞춰 고친다.
 */
export const README = "README 의 오타를 고쳐 줘";
export const REMOVE = "할 일을 지우는 remove 명령을 더해 줘";
export const REMOVE_FOLLOW_UP = "README 에도 그 명령을 적어 줘";

/** 테이프 시나리오 `recordings/readme-typo` 의 첫 메시지. 재생하면 모델만 테이프가 답하고 도구는 진짜로 실행된다(2026-11-09) */
export const TAPED_README = "README 의 오타를 찾아서 고쳐 줘";

export const IDLE = "Claude에게 질문하거나 작업을 시작하세요...";
export const BUSY = "↵ 키로 보내기, ⌘↵ 키로 대기열에 추가하여 나중에 보내기";

export const composer = (page: Page) => page.getByRole("textbox", { name: "메시지" });

export const transcript = (page: Page) => page.getByRole("region", { name: "대화" });

/** 대화 안에 선 앱 화면. `appWidgets` 와 `pressInWidget` 이 함께 쓴다 */
const APP_WIDGET = '[data-slot="widget-overlay"] [data-slot="app-widget"]';

/**
 * 대화 안에 선 앱 화면들. 화면(iframe)은 대화의 DOM 이 아니라 무대의 층에 서고 대화에는 빈 자리만 남으므로(2026-11-11) 층에서 찾는다.
 * 층에 뜬 화면(사이드 패널 · 크게 보기 · 작은 창)은 `app-widget-overlay` 라 여기에 들지 않는다. 턴은 화면이 처음 선 차례다.
 */
export const appWidgets = (page: Page) => page.locator(APP_WIDGET);

/** 대화 안의 화면들이 이만큼의 프레임 동안 같은 자리 · 크기여야 멈춘 것으로 본다 */
const STILL_FRAMES = 8;

/** 대화 안의 화면들이 이만큼 기다려도 멈추지 않으면 실패한다 */
const STILL_TIMEOUT_MS = 5000;

/**
 * 대화 안의 화면 속 단추를 누른다. 단추를 보이는 곳까지 굴린 뒤, 대화 안의 화면들이 창에서 멈추면 누른다.
 *
 * ⚠ 대화 안의 화면은 대화의 빈 자리를 프레임마다 따라가는 층에 선다(`useInlineSlot`). 앞 걸음의 답으로 화면의 높이가 바뀌거나 대화가 밀리면
 *    화면이 몇 프레임 움직인다. Playwright 는 단추가 제 프레임 안에서 멈췄는지만 보고 그 프레임이 창에서 움직이는 것은 보지 못해, 움직이는 중에
 *    누르고 누름을 놓친다(전체 e2e 에서 화면의 단추가 흔들리던 실패, 2026-12-09). 층에 뜬 화면(모달 · 크게 보기 · 사이드 패널)은 대화를 따라가지
 *    않으므로 그냥 누른다.
 * ⚠ 굴림도 화면을 움직인다(화면 안의 굴림은 대화의 스크롤러로 넘어간다). 그래서 먼저 굴리고 그 뒤에 멈추기를 기다린다.
 *    굴림은 화면의 문서에서 `scrollIntoView` 로 한다. Playwright 의 `scrollIntoViewIfNeeded` 는 단추가 멈췄는지를 그 프레임의 애니메이션 프레임으로
 *    재는데, 창 밖에 선 다른 출처의 iframe 은 브라우저가 애니메이션 프레임을 멈춰 끝없이 기다린다.
 */
export const pressInWidget = async (target: Locator): Promise<void> =>
{
    await target.waitFor();
    await target.evaluate((element) => element.scrollIntoView({ block: "nearest", inline: "nearest" }));
    await target.page().evaluate(({ selector, frames, timeout }) => new Promise<void>((resolve, reject) =>
    {
        let pending = 0;
        const giveUp = window.setTimeout(() =>
        {
            window.cancelAnimationFrame(pending);
            reject(new Error(`대화 안의 화면이 ${timeout}ms 동안 멈추지 않았습니다`));
        }, timeout);
        let last = "";
        let still = 0;

        const tick = (): void =>
        {
            const widgets = [...document.querySelectorAll(selector)];

            // 단추가 화면 안에 섰는데 화면을 찾지 못하면 셀렉터가 어긋난 것이다. 아무것도 재지 않고 통과하지 않게 실패한다
            if (widgets.length === 0)
            {
                window.clearTimeout(giveUp);
                reject(new Error(`대화 안의 화면(${selector})을 찾지 못했습니다`));

                return;
            }

            const now = widgets.map((widget) => JSON.stringify(widget.getBoundingClientRect())).join(" ");

            still = now === last ? still + 1 : 0;
            last = now;

            if (still >= frames)
            {
                window.clearTimeout(giveUp);
                resolve();

                return;
            }

            pending = window.requestAnimationFrame(tick);
        };

        pending = window.requestAnimationFrame(tick);
    }), { selector: APP_WIDGET, frames: STILL_FRAMES, timeout: STILL_TIMEOUT_MS });
    await target.click();
};

/** 사이드바 머리의 조직 이름. 「조직 선택, 지금 <조직>」으로 읽힌다(`OrgMenu`) */
export const orgMenuTrigger = (page: Page) => page.getByRole("button", { name: /^조직 선택, 지금 / });

/** 지금 조직이 `name` 인지 잰다 */
export const expectCurrentOrg = async (page: Page, name: string): Promise<void> =>
{
    await expect(orgMenuTrigger(page)).toHaveAccessibleName(`조직 선택, 지금 ${name}`);
};

/**
 * 조직 이름을 눌러 조직 선택를 펼친다. 서버가 그린 단추는 하이드레이션 전에도 보여서, 그때 누르면 아무 일도 없다.
 * 펼쳐질 때까지 다시 누른다.
 */
export const openOrgMenu = async (page: Page): Promise<void> =>
{
    const create = page.getByRole("menuitem", { name: "조직 만들기" });

    await expect(async () =>
    {
        if (!(await create.isVisible()))
        {
            await orgMenuTrigger(page).click();
        }

        await expect(create).toBeVisible({ timeout: 1_000 });
    }).toPass();
};

/**
 * 아이콘 줄의 「계정과 조직」 메뉴를 펼치고 그 항목(`item`)을 누른다. 조직 이름처럼 서버가 그린 단추라 하이드레이션 전에 누르면 아무 일도 없어
 * 항목이 설 때까지 다시 누른다(`openOrgMenu` 와 같다, 나란히 도는 e2e 에서만 드러났다).
 */
export const openAccountMenu = async (page: Page, item: string): Promise<void> =>
{
    const target = page.getByRole("menuitem", { name: item });

    await expect(async () =>
    {
        if (!(await target.isVisible()))
        {
            await page.getByRole("button", { name: "계정과 조직" }).click();
        }

        await expect(target).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await target.click();
};

/** 조직을 바꾼 뒤 「홈」이 보내는 곳. 그 조직의 마지막 프로젝트이고, 없으면 프로젝트 목록이다(`homeLanding`) */
const LANDING = /\/projects(\/[0-9a-f-]{36})?$/;

/**
 * 조직 선택에서 다른 조직으로 옮겨 간다. 옮기면 「홈」(`/sessions`) 문서를 다시 읽고, 「홈」은 그 조직의 마지막 프로젝트로 보낸다.
 *
 * ⚠ **보내기가 끝날 때까지 기다린다.** 「홈」은 `<Suspense>` 안에서 `redirect()` 하므로, 머리(조직 이름)가 먼저 서고 보내기는 스트림 끝의
 *    `<meta http-equiv="refresh" content="1;url=…">` 로 1초 뒤에 온다. 조직 이름만 보고 돌아가면 그다음 `page.goto` 가 이 보내기에 끊긴다
 *    (「navigation interrupted by another navigation」, 전체 e2e 처럼 부하가 클 때만 드러났다). 그래서 새 조직의 이름이 선 뒤 주소가 「홈」을 떠나
 *    프로젝트에 닿고, 그 문서에서도 새 조직의 이름이 설 때까지 기다린다.
 */
export const switchOrg = async (page: Page, name: string): Promise<void> =>
{
    await openOrgMenu(page);
    await page.getByRole("menuitem", { name, exact: true }).click();
    await expectCurrentOrg(page, name);
    await expect(page).toHaveURL(LANDING);
    await expectCurrentOrg(page, name);
};

/**
 * 드라이브 칸이 하이드레이션을 마칠 때까지 기다린다. 서버가 그린 단추는 동작이 붙기 전에도 보여서, 그때 누르거나 파일을 업로드하면 아무 일도 없다.
 * 드라이브의 단추(새 파일 · 링크 붙여 넣기)를 누르거나 파일을 업로드 전에 호출한다.
 */
export const driveReady = async (page: Page): Promise<void> =>
{
    await expect(page.locator('[data-slot="drive"][data-hydrated]').first()).toBeVisible();
};

/**
 * 디버그 모드를 켠 채로 화면을 연다(2026-11-17). 세션 정보 레일(환경 · 컨텍스트 · 메모리 · 커넥터)은 디버그 모드에서만 서므로, 레일을 재는 테스트가
 * 첫 이동 전에 부른다. 값은 그 브라우저 문맥의 저장소에만 있다(`lib/debugMode.ts`).
 */
export const debugMode = async (page: Page): Promise<void> =>
{
    await page.addInitScript(() => window.localStorage.setItem("os-playground:debug", "on"));
};

/**
 * 새 프로젝트를 열고 그 화면으로 간다(2026-11-17). 첫 메시지 화면은 걷었으므로 입력칸 자체를 재는 테스트는 프로젝트의 입력칸(하모니에게 보내는 말)을 쓴다.
 */
export const openProjectPage = async (page: Page): Promise<string> =>
{
    const project = await (await page.request.post("/api/projects", { data: { name: `입력칸 ${crypto.randomUUID().slice(0, 8)}` } })).json() as { readonly id: string };

    await page.goto(`/projects/${project.id}`);
    await expect(composer(page)).toHaveAttribute("placeholder", "하모니에게 말해 보세요");

    return project.id;
};

/** 세션에 함께 보낼 파일(창구의 몸 그대로: 이름 · 형식 · base64) */
export interface UploadBody
{
    readonly name: string;
    readonly mediaType: string;
    readonly data: string;
}

/** 프로젝트의 공개 여부. 창구는 주지 않으면 공개로 연다 */
export type ProjectVisibility = "public" | "private";

/**
 * `send` 의 선택: 함께 보낼 파일, 고용한 에이전트의 이름, 세션을 열 프로젝트의 공개 여부. 이름을 주지 않으면 「비서 ○○」이고,
 * 공개 여부를 주지 않으면 공개 프로젝트다. 동료가 볼 수 없는 세션이 필요하면 `visibility: "private"` 을 준다
 */
export interface SendOptions
{
    readonly uploads?: ReadonlyArray<UploadBody>;
    readonly agentName?: string;
    readonly visibility?: ProjectVisibility;
}

/**
 * 새 고용한 에이전트 하나를 새 프로젝트에 더하고 그 고용한 에이전트에게 첫 메시지를 보내 세션을 연 뒤 그 세션 화면으로 간다(2026-11-17). DM 을 걷어 세션은 프로젝트
 * 안에서만 열고(`POST /api/sessions` 의 `projectId`), 테스트마다 새 프로젝트 · 새 고용한 에이전트라 다른 실행과 섞이지 않는다. 녹화는 세션의 첫 메시지로
 * 짝지어지므로 DM 으로 뜬 테이프도 같은 말이면 재생된다. 연 세션의 번호를 돌려준다.
 */
export const send = async (page: Page, text: string, { uploads = [], agentName, visibility }: SendOptions = {}): Promise<string> =>
{
    const stamp = crypto.randomUUID().slice(0, 8);
    const deployment = await deploy(page.request, agentName ?? `비서 ${stamp}`);
    const project = await openProject(page.request, { name: `세션 ${stamp}`, visibility }, [deployment]);

    const opened = await page.request.post("/api/sessions", { data: { text, instanceId: deployment, projectId: project.id, ...(uploads.length === 0 ? {} : { uploads }) } });

    expect(opened.status()).toBe(201);

    const session = await opened.json() as { readonly id: string };

    await page.goto(`/sessions/${session.id}`);

    return session.id;
};

/** 앱을 쓰는 말로 세션을 연다. 고용한 에이전트의 세션은 설치한 앱을 모두 싣는다(2026-11-11). `appId` 는 그 말이 쓸 앱이다 */
export const sendWithApp = async (page: Page, text: string, _appId: string, options: SendOptions = {}): Promise<string> => send(page, text, options);

/**
 * 테이프로 실행되는 프로젝트 채널의 고용한 에이전트 정의. 녹화 뜨기(`scripts/record/channel.mjs`)와 같게 셸과 웹을 끈다. 재생이 자리의 디스크와 바깥 주소에 기대지 않게 한다
 */
export const CHANNEL_AGENT = {
    model: { id: "claude-haiku-5-5" },
    tools: [{
        type: "agent_toolset_20260401",
        default_config: { enabled: true },
        configs: [{ name: "bash", enabled: false }, { name: "web_fetch", enabled: false }, { name: "web_search", enabled: false }],
    }],
    hooks: [],
};

/** 테이프로 실행되는 프로젝트 채널의 고용한 에이전트 하나. 이름은 시나리오의 이름 그대로다 */
export const deployChannelAgent = async (request: APIRequestContext, name: string): Promise<string> =>
{
    const agent = await (await request.post("/api/agents", { data: { name, ...CHANNEL_AGENT } })).json() as { id: string };
    const instance = await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name } })).json() as { id: string };

    return instance.id;
};

export const say = async (page: Page, text: string): Promise<void> =>
{
    await composer(page).fill(text);
    await composer(page).press("Enter");
};

/** 지금 화면의 세션이 일하는 작업 폴더의 README. 테이프로 실행된 턴은 도구가 진짜로 돌아서 파일로 잰다 */
export const readmeText = async (page: Page): Promise<string> =>
{
    const id = page.url().split("/").at(-1) ?? "";
    const body = (await (await page.request.get(`/api/sessions/${id}/files/content?path=README.md`)).json()) as { readonly text?: string };

    return body.text ?? "";
};

/**
 * 승인 카드가 몇 번 설지 모를 때. 답하지 않은 카드의 「허용」을 누르고, 입력칸이 쉬면 멈춘다. 답한 카드의 단추는 꺼진 채 남는다.
 * ⚠ 주소가 막 바뀐 화면은 이벤트를 받기 전이라 입력칸이 쉬는 것처럼 보인다. 턴이 실행되는 표시나 카드가 먼저 서기를 기다리고, 쉬는 것도 두 번 이어 볼 때만 믿는다
 */
export const approveUntilIdle = async (page: Page): Promise<void> =>
{
    const allow = page.getByRole("button", { name: "허용", exact: true, disabled: false });

    await expect(page.getByRole("status").or(allow).first()).toBeVisible({ timeout: 15_000 }).catch(() => undefined);

    let quiet = 0;

    for (let round = 0; round < 120 && quiet < 2; round += 1)
    {
        if (await allow.first().isVisible())
        {
            await allow.first().click();
            quiet = 0;

            continue;
        }

        const resting = (await composer(page).getAttribute("placeholder")) === IDLE && (await page.getByRole("status").count()) === 0;

        quiet = resting ? quiet + 1 : 0;
        await page.waitForTimeout(500);
    }

    await idle(page);
};

/** 채널 스레드 칸처럼 입력칸이 따로 없는 자리에서, 서는 카드마다 「허용」을 누르고 답(마크다운)이 서면 멈춘다 */
export const approveIn = async (scope: Locator): Promise<void> =>
{
    const allow = scope.getByRole("button", { name: "허용", exact: true, disabled: false });
    const answer = scope.locator('[data-slot="markdown"]');
    let quiet = 0;

    for (let round = 0; round < 120 && quiet < 4; round += 1)
    {
        if (await allow.first().isVisible())
        {
            await allow.first().click();
            quiet = 0;

            continue;
        }

        quiet = (await answer.count()) > 0 ? quiet + 1 : 0;
        await scope.page().waitForTimeout(500);
    }

    await expect(answer.last()).toBeVisible();
};

/**
 * 세션이 쉴 때까지 기다린다.
 *
 * ⚠ 세션이 서기 전의 얼굴(`SessionScreenPending`)도 쉴 때 문구를 단 입력칸을 세우고 status 가 없다. 그 얼굴에서 통과하면 턴이 도는 중에
 *    화면을 누르고, 턴이 끝나며 대화가 밀려 누름을 놓친다(전체 e2e 에서 화면의 단추가 흔들리던 실패, 2026-12-09). 뼈대가 걷히고 입력칸이
 *    열린 뒤에 쉴 때를 본다.
 */
export const idle = async (page: Page): Promise<void> =>
{
    await expect(page.locator('[data-slot="conversation-skeleton"]')).toHaveCount(0);
    await expect(composer(page)).toBeEnabled();
    await expect(composer(page)).toHaveAttribute("placeholder", IDLE);
    await expect(page.getByRole("status")).toHaveCount(0);
};

/** 빈 에이전트 정의. 이름만 바꿔 고용한 에이전트 하나를 세울 때 쓴다 */
export const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }],
    hooks: [],
};

/** 그 이름의 에이전트를 만들고 고용해 고용한 에이전트 번호를 돌려준다 */
export const deploy = async (request: APIRequestContext, name: string): Promise<string> =>
{
    const agent = await (await request.post("/api/agents", { data: { name, ...BLANK } })).json() as { id: string };
    const instance = await (await request.post(`/api/agents/${agent.id}/instances`, { data: { name } })).json() as { id: string };

    return instance.id;
};

/**
 * 프로젝트를 창구로 연다. 프로젝트는 팀 없이만 열리고 코디네이터는 늘 하모니다(2026-11-20). 연 사람은 구성원으로 초대된다.
 * 일을 맡길 에이전트가 필요하면 `agents` 의 고용한 에이전트를 더한다(`POST /api/projects/[id]/invitees`).
 */
export const openProject = async (
    request: APIRequestContext,
    project: { readonly name: string; readonly visibility?: ProjectVisibility; readonly purpose?: string },
    agents: ReadonlyArray<string> = [],
): Promise<{ readonly id: string }> =>
{
    const opened = await request.post("/api/projects", { data: project });

    expect(opened.status()).toBe(201);

    const made = await opened.json() as { id: string };

    for (const instanceId of agents)
    {
        expect((await request.post(`/api/projects/${made.id}/invitees`, { data: { invitee: { type: "instance", instanceId } } })).status()).toBe(201);
    }

    return made;
};

/**
 * 서버 액션의 답을 기다린다. 누르기 전에 불러 두고, 누른 뒤에 기다린다.
 *
 * ⚠ 먼저 바뀌어 보이는 화면(`useOptimistic`)은 저장의 답보다 앞선다. 답을 받기 전에 화면을 다시 열면 저장이 끊긴다.
 */
export const serverActionDone = (page: Page): Promise<unknown> =>
    page.waitForResponse((response) => response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined);
