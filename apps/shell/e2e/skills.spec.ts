import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { ledTeam, openTeamDetails } from "./helpers";

/**
 * 켜기(2026-11-11). 독립 스킬을 만들면 붙이지 않아도 팀 채널의 「커넥터와 스킬」에 켜진 채로 서고, 끄면 다시 열어도 꺼져 있다. 세션이 로드하는 것은
 * 커널 시험(`seat-load.test.ts` · `toggles.test.ts`)이 확인한다.
 * 스킬 폴더(2026-11-07). 폴더를 선택해 스킬을 만들고, 버전의 파일 나무 · 미리보기 · 앞 버전과 비교한 바뀜을 본다.
 * 스킬 메뉴(2026-11-08). 조직의 스킬은 앱 메뉴 밖의 제 루트 메뉴에 서고 옛 주소는 그리로 간다. 앱에 든 스킬을 어느 버전에서 읽는지는 커널 시험이 확인한다.
 * 버전의 점검(2026-11-07). e2e 의 커널은 녹화를 재생해 리뷰어가 실행되지 않는다. 점검 결과는 창구의 답에 얹어 화면이 그리는 것만 확인한다(리뷰어는 커널 시험이 확인한다).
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

test.describe("스킬", () =>
{
    test("스킬을 만들면 팀 정보 다이얼로그의 「설정」 탭에 켜진 채로 서고, 끄면 다시 열어도 꺼져 있다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `e2e-skill-${stamp}`;
        const { teamId } = await ledTeam(request, `켜기 팀 ${stamp}`);

        // 조직의 스킬은 루트 메뉴 「사용자 지정」 › 위쪽 탭 「스킬」이다(메뉴의 턴은 `paths.test.ts` 가 확인한다)
        await page.goto("/sessions");
        await page.getByRole("list", { name: "루트 메뉴" }).getByRole("link", { name: "사용자 지정", exact: true }).click();
        await page.getByRole("navigation", { name: "사용자 지정" }).getByRole("link", { name: "스킬", exact: true }).click();
        await expect(page).toHaveURL(/\/customize\/skills$/);
        await page.locator('[data-slot="customize-bar"]').getByRole("button", { name: "추가", exact: true }).click();
        await page.getByRole("menuitem", { name: "스킬 만들기" }).click();
        await page.getByLabel("이름").fill(name);
        await page.getByLabel("SKILL.md").fill(`---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n\n본문\n`);
        await page.getByRole("button", { name: "새 파일", exact: true }).click();
        // 버튼을 누르면 이름 칸이 바로 초점을 받아 키보드 입력이 들어간다(대화 상자가 초점을 되돌리지 못한다)
        await expect(page.getByLabel("새 파일 이름")).toBeFocused();
        await page.keyboard.type("notes.md");
        await page.keyboard.press("Enter");
        await expect(page.getByRole("navigation", { name: "만들 파일" })).toBeVisible();
        await page.getByLabel("notes.md 내용").fill("참고 글");
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page.getByRole("heading", { name })).toBeVisible();
        await page.getByRole("tab", { name: "내용" }).click();
        await expect(page.getByRole("navigation", { name: "v1 파일" }).getByRole("button", { name: /notes\.md/ })).toBeVisible();
        await page.getByRole("tab", { name: "버전" }).click();
        await expect(page.getByText("지금 버전", { exact: true })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skill.png") });

        await page.goto("/customize/skills?view=mine");
        await expect(page.getByRole("list", { name: "직접 만든 스킬", exact: true }).getByText(name)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skills.png") });

        // 「탐색」 보기: 게시된 앱에 든 스킬이 그룹마다 카드로 서고(없으면 빈 화면), 내가 만든 스킬 목록은 서지 않는다
        await page.goto("/customize/skills");
        await expect(page.getByRole("group", { name: "보기" }).getByRole("radio", { name: "탐색" }).or(page.getByRole("button", { name: "탐색" }))).toBeVisible();
        await expect(page.getByRole("list", { name: "직접 만든 스킬", exact: true })).toHaveCount(0);

        // 팀 정보 다이얼로그의 「설정」 탭: 붙이지 않아도 켜진 채로 선다. 끄면 다시 열어도 꺼져 있다
        const toggleOf = () => page.locator('[data-slot="channel-toggles"]').getByRole("switch", { name });

        await openTeamDetails(page, teamId, "설정");
        await expect(toggleOf()).toBeChecked();
        await page.screenshot({ path: test.info().outputPath("channel-toggles.png") });
        await toggleOf().click();
        await expect(toggleOf()).not.toBeChecked();
        await page.keyboard.press("Escape");
        await openTeamDetails(page, teamId, "설정");
        await expect(toggleOf()).not.toBeChecked();
    });

    test("파일 나무에서 폴더와 파일을 만들어 스킬을 만들고, 새 버전의 파일 나무에서 바뀐 파일과 내용을 본다", async ({ page }) =>
    {
        const name = `e2e-folder-${Date.now()}`;

        await page.goto("/customize/skills?view=mine");
        await page.locator('[data-slot="customize-bar"]').getByRole("button", { name: "추가", exact: true }).click();
        await page.getByRole("menuitem", { name: "스킬 만들기" }).click();
        await page.getByLabel("이름").fill(name);
        // 나무에서 폴더 → 그 안의 파일을 만든다(VS Code 처럼). 선택한 폴더 안에 새 파일이 생긴다
        await page.getByRole("button", { name: "새 폴더", exact: true }).click();
        await page.getByLabel("새 폴더 이름").fill("scripts");
        await page.getByLabel("새 폴더 이름").press("Enter");
        await page.getByRole("button", { name: "새 파일", exact: true }).click();
        await page.getByLabel("새 파일 이름").fill("run.sh");
        await page.getByLabel("새 파일 이름").press("Enter");
        await page.getByLabel("scripts/run.sh 내용").fill("echo 첫 버전");
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page.getByRole("heading", { name })).toBeVisible();

        await page.getByRole("tab", { name: "내용" }).click();

        const first = page.getByRole("navigation", { name: "v1 파일" });

        await first.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 첫 버전");

        await page.getByRole("tab", { name: "버전" }).click();
        await page.getByLabel("새 버전 폴더").setInputFiles(skillFolder(name, "echo 둘째 버전"));
        await page.getByRole("button", { name: "버전 업로드" }).click();

        const second = page.getByRole("navigation", { name: "v2 파일" });

        await expect(second).toBeVisible();
        // 만들기 다이얼로그의 본보기 SKILL.md 와 업로드한 폴더의 SKILL.md 가 달라 둘 다 바뀐 것으로 선다
        await expect(second.locator("[data-change=changed]")).toHaveCount(2);
        await second.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 둘째 버전");
        await page.screenshot({ path: test.info().outputPath("skill-folder.png"), fullPage: true });

        // 점검 결과의 배지 · 이유 · 승인과 거절 버튼은 이제 서버가 상세를 읽어 그리므로 브라우저의 창구 호출을 바꿔치는 이 테스트에서 확인할 수 없다.
        // 같은 그림을 `SkillVersionsTab.test.tsx` 가 처음 그린 모습으로 확인한다. 이 시험은 사람이 업로드한 버전에 점검 배지가 달리지 않는 것까지 본다.
        await expect(page.locator("[data-version='1'] [data-review]")).toHaveCount(0);
        await expect(page.locator("[data-version='2'] [data-review]")).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath("skill-review.png"), fullPage: true });
    });
});
