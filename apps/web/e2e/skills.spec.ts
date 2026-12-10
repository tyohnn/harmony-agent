import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { openProject, serverActionDone } from "./helpers";

/**
 * 켜기(2026-11-11). 독립 스킬을 만들면 붙이지 않아도 팀 채널의 「커넥터와 스킬」에 켜진 채로 서고, 끄면 다시 열어도 꺼져 있다. 세션이 싣는 것은
 * 커널 시험(`seat-load.test.ts` · `toggles.test.ts`)이 잰다.
 * 스킬 폴더(2026-11-07). 폴더를 선택해 스킬을 만들고, 버전의 파일 나무 · 미리보기 · 앞 버전과 견준 바뀜을 본다.
 * 스킬은 조직 앱에 든다(2026-11-16). 조직 앱은 창구로 만들고(사람의 화면에서는 2026-11-18 에 걷었다) 그 상세의 「스킬 추가」로 스킬을 더한다. 앱에 든 스킬을 어느 버전에서 읽는지는 커널 시험이 잰다.
 * 스킬은 그 앱의 「파일」 탭에서 고친다(2026-11-17). 만들면 그 스킬의 `SKILL.md` 를 연 주소로 가고, 미리보기 밑에 버전(업로드 · 승인 · 버전마다의 파일)이 선다.
 * 버전의 점검(2026-11-07). e2e 의 커널은 녹화를 재생해 리뷰어가 실행되지 않는다. 점검 결과는 창구의 답에 얹어 화면이 그리는 것만 잰다(리뷰어는 커널 시험이 잰다).
 */
const skillFolder = (name: string, script: string): string =>
{
    const root = join(mkdtempSync(join(tmpdir(), "e2e-skill-")), name);

    mkdirSync(join(root, "scripts"), { recursive: true });
    writeFileSync(join(root, "SKILL.md"), `---\nname: ${name}\ndescription: 폴더로 업로드한 스킬\n---\n\nscripts/run.sh 를 실행한다\n`);
    writeFileSync(join(root, "scripts", "run.sh"), script);
    writeFileSync(join(root, ".DS_Store"), "x");

    return root;
};

/**
 * 조직 앱을 만들고(창구, 2026-11-18 에 「앱 만들기」 창은 걷었다) 루트 메뉴 「앱」을 지나 그 페이지의 「스킬 추가」 › 「스킬 만들기」 창을 연다
 */
const openSkillCreate = async (page: Page, app: string): Promise<void> =>
{
    const made = (await (await page.request.post("/api/org-apps", { data: { name: app } })).json()) as { readonly id: string };

    // ⚠ 「홈」(`/sessions`)은 마지막 프로젝트로 옮겨 가므로(2026-11-17) 옮겨 가지 않는 화면에서 시작한다
    await page.goto("/inbox");
    await page.getByRole("list", { name: "루트 메뉴" }).getByRole("link", { name: "앱", exact: true }).click();
    await expect(page).toHaveURL(/\/apps$/);
    await page.goto(`/apps/${made.id}`);
    await expect(page.getByRole("heading", { name: app })).toBeVisible();
    await page.getByRole("button", { name: "스킬 추가" }).click();
    await page.getByRole("menuitem", { name: "스킬 만들기" }).click();
};

test.describe("스킬", () =>
{
    test("앱을 만들어 스킬을 더하면 그 앱의 「파일」 탭에 열리고 개요에 서며, 프로젝트 화면의 「앱」 탭에 켜진 채로 서고, 끄면 다시 열어도 꺼져 있다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `e2e-skill-${stamp}`;
        const project = await openProject(request, { name: `켜기 ${stamp}` });

        // 조직의 스킬은 조직 앱에 든다(메뉴의 턴은 `paths.test.ts` 가 잰다)
        await openSkillCreate(page, `e2e 앱 ${stamp}`);
        await page.getByLabel("이름", { exact: true }).fill(name);
        await page.getByLabel("SKILL.md").fill(`---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n\n본문\n`);
        await page.getByRole("button", { name: "새 파일", exact: true }).click();
        // 단추를 누르면 이름 칸이 바로 초점을 받아 키보드 입력이 들어간다(대화 상자가 초점을 되돌리지 못한다)
        await expect(page.getByLabel("새 파일 이름")).toBeFocused();
        await page.keyboard.type("notes.md");
        await page.keyboard.press("Enter");
        await expect(page.getByRole("navigation", { name: "만들 파일" })).toBeVisible();
        await page.getByLabel("notes.md 내용").fill("참고 글");
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/apps/[a-z0-9-]+/files/skills/${name}/SKILL\\.md$`));
        await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
        await expect(page.getByRole("navigation", { name: "v1 파일" }).getByRole("button", { name: /notes\.md/ })).toBeVisible();
        await expect(page.getByText("지금 버전", { exact: true })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skill.png") });

        // 「개요」 탭으로 돌아가면 스킬 목록에 선다. 탭을 옮겨도 머리는 그대로다
        await page.getByRole("tab", { name: "개요" }).click();
        await expect(page.getByRole("list", { name: "앱의 스킬", exact: true }).getByText(name)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skills.png") });

        // 「앱」의 내 항목에 조직 앱이 스토어 앱처럼 「스킬 · 우리 조직」으로 선다
        await page.goto("/apps/mine");
        await expect(page.getByRole("region", { name: "설치한 앱" }).getByText(`e2e 앱 ${stamp}`)).toBeVisible();

        // 「앱」 스토어의 스킬 갈래에는 게시된 앱에 든 스킬이 묶음마다 카드로 서고(없으면 빈 화면), 설치한 목록은 서지 않는다
        await page.goto("/apps?view=store&kind=skills");
        await expect(page.getByRole("navigation", { name: "앱 분류" }).getByRole("link", { name: "스킬", exact: true })).toHaveAttribute("aria-current", "page");
        await expect(page.getByRole("region", { name: "설치한 앱", exact: true })).toHaveCount(0);

        // 프로젝트 화면의 「앱」 탭: 붙이지 않아도 켜진 채로 선다. 끄면 다시 열어도 꺼져 있다(팀 정보 창은 팀과 함께 걷었다, 2026-11-20)
        const toggleOf = () => page.locator('[data-slot="channel-toggles"]').getByRole("switch", { name });

        await page.goto(`/projects/${project.id}?tab=apps`);
        await expect(toggleOf()).toBeChecked();
        await page.screenshot({ path: test.info().outputPath("channel-toggles.png") });

        // ⚠ 스위치는 하이드레이션 전에도 보이고, 그때 누른 것은 사라진다. 동작이 붙은 뒤에 누른다
        await expect(page.locator('[data-slot="channel-toggles"][data-hydrated]')).toBeVisible();

        // ⚠ 스위치는 저장을 기다리지 않고 먼저 꺼진다(`useOptimistic`). 저장의 답을 받기 전에 다시 열면 저장이 끊기므로 답을 기다린다
        const saved = serverActionDone(page);

        await toggleOf().click();
        await expect(toggleOf()).not.toBeChecked();
        await saved;
        await page.goto(`/projects/${project.id}?tab=apps`);
        await expect(toggleOf()).not.toBeChecked();
    });

    test("파일 나무에서 폴더와 파일을 만들어 스킬을 만들고, 새 버전의 파일 나무에서 바뀐 파일과 내용을 본다", async ({ page }) =>
    {
        const name = `e2e-folder-${Date.now()}`;

        await openSkillCreate(page, `e2e 폴더 앱 ${Date.now()}`);
        await page.getByLabel("이름", { exact: true }).fill(name);
        // 나무에서 폴더 → 그 안의 파일을 만든다(VS Code 처럼). 선택한 폴더 안에 새 파일이 생긴다
        await page.getByRole("button", { name: "새 폴더", exact: true }).click();
        await page.getByLabel("새 폴더 이름").fill("scripts");
        await page.getByLabel("새 폴더 이름").press("Enter");
        await page.getByRole("button", { name: "새 파일", exact: true }).click();
        await page.getByLabel("새 파일 이름").fill("run.sh");
        await page.getByLabel("새 파일 이름").press("Enter");
        await page.getByLabel("scripts/run.sh 내용").fill("echo 첫 버전");
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();

        const first = page.getByRole("navigation", { name: "v1 파일" });

        await first.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 첫 버전");

        await page.getByLabel("새 버전 폴더").setInputFiles(skillFolder(name, "echo 둘째 버전"));
        await page.getByRole("button", { name: "버전 업로드" }).click();

        const second = page.getByRole("navigation", { name: "v2 파일" });

        await expect(second).toBeVisible();
        // 만들기 창의 본보기 SKILL.md 와 업로드한 폴더의 SKILL.md 가 달라 둘 다 바뀐 것으로 선다
        await expect(second.locator("[data-change=changed]")).toHaveCount(2);
        await second.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 둘째 버전");
        await page.screenshot({ path: test.info().outputPath("skill-folder.png"), fullPage: true });

        // 점검 결과의 배지 · 이유 · 승인과 거절 단추는 이제 서버가 상세를 읽어 그리므로 브라우저의 창구 호출을 바꿔치는 이 자리에서 잴 수 없다.
        // 같은 그림을 `SkillVersionsTab.test.tsx` 가 처음 그린 모습으로 잰다. 이 시험은 사람이 업로드한 버전에 점검 배지가 달리지 않는 것까지 본다.
        await expect(page.locator("[data-version='1'] [data-review]")).toHaveCount(0);
        await expect(page.locator("[data-version='2'] [data-review]")).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("skill-review.png"), fullPage: true });
    });
});
