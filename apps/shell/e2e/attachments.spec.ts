import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { ledTeam, openTeamDetails } from "./helpers";

/**
 * 붙이기(2026-11-06). 독립 스킬을 만들고 팀에 붙였다가 뗀다. 세션이 싣는 것은 커널 시험(`attach-seat.test.ts`)이 잰다.
 * 스킬 폴더(2026-11-07). 폴더를 골라 스킬을 만들고, 판의 파일 나무 · 미리보기 · 앞 판과 견준 바뀜을 본다.
 * 스킬 메뉴(2026-11-08). 조직의 스킬은 앱 메뉴 밖의 제 루트 메뉴에 서고 옛 주소는 그리로 간다. 앱에 든 스킬을 어느 판에서 읽는지는 커널 시험이 잰다.
 * 판의 점검(2026-11-07). e2e 의 커널은 녹취를 재생해 리뷰어가 돌지 않는다. 점검 결과는 창구의 답에 얹어 화면이 그리는 것만 잰다(리뷰어는 커널 시험이 잰다).
 */
const skillFolder = (name: string, script: string): string =>
{
    const root = join(mkdtempSync(join(tmpdir(), "e2e-skill-")), name);

    mkdirSync(join(root, "scripts"), { recursive: true });
    writeFileSync(join(root, "SKILL.md"), `---\nname: ${name}\ndescription: 폴더로 올린 스킬\n---\n\nscripts/run.sh 를 돌린다\n`);
    writeFileSync(join(root, "scripts", "run.sh"), script);
    writeFileSync(join(root, ".DS_Store"), "x");

    return root;
};

test.describe("스킬 붙이기", () =>
{
    test("스킬을 만들어 팀 정보 창의 「설정」 탭에서 붙이고 뗀다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `e2e-skill-${stamp}`;
        const { teamId } = await ledTeam(request, `붙이기 팀 ${stamp}`);

        // 조직의 스킬은 루트 메뉴 「사용자 지정」 › 위쪽 탭 「스킬」이다(메뉴의 차례는 `paths.test.ts` 가 잰다)
        await page.goto("/sessions");
        await page.getByRole("list", { name: "루트 메뉴" }).getByRole("link", { name: "사용자 지정", exact: true }).click();
        await page.getByRole("navigation", { name: "사용자 지정" }).getByRole("link", { name: "스킬", exact: true }).click();
        await expect(page).toHaveURL(/\/customize\/skills$/);
        await page.getByRole("button", { name: "추가" }).click();
        await page.getByRole("menuitem", { name: "스킬 만들기" }).click();
        await page.getByLabel("이름").fill(name);
        await page.getByLabel("SKILL.md").fill(`---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n\n본문\n`);
        await page.getByRole("button", { name: "새 파일", exact: true }).click();
        // 단추를 누르면 이름 칸이 바로 초점을 받아 키보드 입력이 들어간다(대화 상자가 초점을 되돌리지 못한다)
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

        await page.goto("/customize/skills");
        await expect(page.getByRole("list", { name: "직접 만든 스킬", exact: true }).getByText(name)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skills.png") });

        // 「탐색」 보기: 게시된 앱에 든 스킬이 묶음마다 카드로 서고(없으면 빈 화면), 내가 만든 스킬 목록은 서지 않는다
        await page.goto("/customize/skills?view=store");
        await expect(page.getByRole("group", { name: "보기" }).getByRole("radio", { name: "탐색" }).or(page.getByRole("button", { name: "탐색" }))).toBeVisible();
        await expect(page.getByRole("list", { name: "직접 만든 스킬", exact: true })).toHaveCount(0);

        // 팀 정보 창의 「설정」 탭에서 붙인다
        await openTeamDetails(page, teamId, "설정");
        await expect(page.getByText("붙인 것이 없어요")).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("attached-empty.png") });

        await page.getByRole("button", { name: "붙이기" }).click();
        await page.getByRole("menuitem", { name }).click();

        const attached = page.getByRole("list", { name: "붙인 앱과 스킬" });

        await expect(attached.getByText(name)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("attached.png") });

        await page.getByRole("button", { name: `${name} 떼기` }).click();
        await expect(page.getByText("붙인 것이 없어요")).toBeVisible();
    });

    test("파일 나무에서 폴더와 파일을 만들어 스킬을 만들고, 새 버전의 파일 나무에서 바뀐 파일과 내용을 보며, 버전마다 리뷰어의 점검 결과를 본다", async ({ page }) =>
    {
        const name = `e2e-folder-${Date.now()}`;

        await page.goto("/customize/skills");
        await page.getByRole("button", { name: "추가" }).click();
        await page.getByRole("menuitem", { name: "스킬 만들기" }).click();
        await page.getByLabel("이름").fill(name);
        // 나무에서 폴더 → 그 안의 파일을 만든다(VS Code 처럼). 고른 폴더 안에 새 파일이 생긴다
        await page.getByRole("button", { name: "새 폴더", exact: true }).click();
        await page.getByLabel("새 폴더 이름").fill("scripts");
        await page.getByLabel("새 폴더 이름").press("Enter");
        await page.getByRole("button", { name: "새 파일", exact: true }).click();
        await page.getByLabel("새 파일 이름").fill("run.sh");
        await page.getByLabel("새 파일 이름").press("Enter");
        await page.getByLabel("scripts/run.sh 내용").fill("echo 첫 판");
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page.getByRole("heading", { name })).toBeVisible();

        await page.getByRole("tab", { name: "내용" }).click();

        const first = page.getByRole("navigation", { name: "v1 파일" });

        await first.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 첫 판");

        await page.getByRole("tab", { name: "버전" }).click();
        await page.getByLabel("새 버전 폴더").setInputFiles(skillFolder(name, "echo 둘째 판"));
        await page.getByRole("button", { name: "버전 올리기" }).click();

        const second = page.getByRole("navigation", { name: "v2 파일" });

        await expect(second).toBeVisible();
        // 만들기 창의 본보기 SKILL.md 와 올린 폴더의 SKILL.md 가 달라 둘 다 바뀐 것으로 선다
        await expect(second.locator("[data-change=changed]")).toHaveCount(2);
        await second.getByRole("button", { name: /run\.sh/ }).click();
        await expect(page.getByLabel("scripts/run.sh 내용")).toHaveText("echo 둘째 판");
        await page.screenshot({ path: test.info().outputPath("skill-folder.png"), fullPage: true });

        // 점검 결과는 창구의 답에 얹는다. 둘째 버전은 에이전트가 낸 제안으로 바꿔 사람이 정하기를 기다리게 한다
        const id = page.url().split("/").at(-1) ?? "";

        await page.route(`**/api/skills/${id}`, async (route) =>
        {
            if (route.request().method() !== "GET")
            {
                await route.continue();

                return;
            }

            const response = await route.fetch();
            const detail: { current: number; versions: Array<Record<string, unknown>> } = await response.json();
            const reviewedAt = new Date().toISOString();

            detail.current = 1;
            detail.versions = detail.versions.map((version) => version.version === 1
                ? { ...version, review: { status: "passed", summary: "안전해요.", findings: [], reviewer: "claude-sonnet-5-5", reviewedAt } }
                : {
                    ...version,
                    status: "proposed",
                    decidedBy: undefined,
                    decidedAt: undefined,
                    authoredBy: { type: "instance", instanceId: "agent", name: "카피" },
                    review: { status: "flagged", summary: "환경 변수를 밖으로 보내라는 글이 있어요.", findings: [{ path: "SKILL.md", severity: "high", reason: "API 열쇠를 외부 주소로 보내라고 해요." }], reviewer: "claude-sonnet-5-5", reviewedAt },
                });
            await route.fulfill({ response, json: detail });
        });
        await page.reload();
        await page.getByRole("tab", { name: "버전" }).click();

        await expect(page.locator("[data-version='1'] [data-review=passed]")).toHaveText("점검 통과");
        await expect(page.locator("[data-version='2'] [data-review=flagged]")).toHaveText("점검 걸림");

        const note = page.getByRole("note", { name: "버전 2 점검 결과" });

        await expect(note).toContainText("API 열쇠를 외부 주소로 보내라고 해요.");
        await expect(note).toContainText("내용을 확인하고 승인하거나 거절해 주세요.");
        await expect(page.getByRole("button", { name: "버전 2 승인" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("skill-review.png"), fullPage: true });
    });
});
