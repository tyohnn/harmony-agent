import { expect, test } from "@playwright/test";

import { openProjectWithTeam } from "./helpers";

/**
 * 드라이브 파일의 공유(`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`). 나는 비공개 팀 공간의 파일을
 * 내 프로젝트 공간에 보기로 공유하고, 그 프로젝트 공간의 「공유받은 파일」과 채널의 「파일 및 링크」에서 그 파일을 열며, 공유를 거두면 그 파일이 사라진다.
 *
 * ⚠ 프로젝트는 연 사람 한 명만 본다(2026-11-17). 그래서 다른 사람이 공유받은 파일을 읽는 장면은 두지 않는다. 보기로 공유받은 파일을 남이 고치지
 *    못하는 규칙은 도메인 시험(`drive-share.test.ts`)과 커널 시험(`drive-shares.test.ts`)이 잰다.
 */
const json = async <T>(response: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await response).json()) as T;

test.describe("드라이브 파일의 공유", () =>
{
    test("팀 공간의 파일을 내 프로젝트에 보기로 공유하면 프로젝트 공간의 「공유받은 파일」과 채널의 「파일 및 링크」에 서고, 거두면 사라진다", async ({ page }) =>
    {
        const stamp = Date.now();
        const team = await json<{ id: string }>(page.request.post("/api/teams", { data: { name: `디자인 ${stamp}`, visibility: "private" } }));
        const project = await openProjectWithTeam(page.request, { name: `캠페인 ${stamp}` });
        const file = `시안-${stamp}.md`;
        const space = encodeURIComponent(`team:${team.id}`);

        expect((await page.request.put(`/api/drive/file?space=${space}`, { data: { path: file, content: "# 첫 시안", baseVersion: 0 } })).status()).toBe(201);

        // 1. 팀 공간에서 파일을 열고 프로젝트에 보기로 공유한다
        await page.goto(`/drive/teams/${team.id}`);
        await page.getByRole("button", { name: file }).click();

        const mine = page.getByRole("region", { name: file });
        const dialog = page.getByRole("dialog");

        await mine.getByRole("button", { name: "공유" }).click();
        await dialog.getByLabel("공유할 공간").selectOption({ label: `캠페인 ${stamp}` });
        await dialog.getByLabel("권한").selectOption({ label: "보기" });
        await dialog.getByRole("button", { name: "공유하기" }).click();
        await expect(dialog.getByRole("list", { name: "공유한 공간" })).toContainText(`캠페인 ${stamp}보기`);
        await dialog.getByRole("button", { name: "닫기" }).click();

        // 2. 프로젝트 공간의 「공유받은 파일」에서 열면 어느 공간에서 왔는지가 선다
        await page.goto(`/drive/projects/${project.id}`);
        await page.getByRole("list", { name: "공유받은 파일" }).getByRole("button", { name: new RegExp(file) }).click();

        const shared = page.getByRole("region", { name: file });

        await expect(shared.getByLabel("파일 내용")).toHaveText("# 첫 시안");
        await expect(shared.getByText(`디자인 ${stamp}에서 공유`)).toBeVisible();

        // 3. 프로젝트 화면 오른쪽 「드라이브」 탭에도 공유받은 파일이 선다. 연 파일이 주소에 있으면 그 탭으로 연다
        await page.goto(`/projects/${project.id}?file=${encodeURIComponent(file)}&from=${encodeURIComponent(`team:${team.id}`)}`);
        await expect(page.getByRole("region", { name: "드라이브" }).getByRole("list", { name: "공유받은 파일" })).toContainText(file);

        // 4. 팀 공간에서 공유를 거두면 프로젝트 공간에서 사라진다
        await page.goto(`/drive/teams/${team.id}`);
        await page.getByRole("button", { name: file }).click();
        await mine.getByRole("button", { name: "공유" }).click();
        await dialog.getByRole("button", { name: `캠페인 ${stamp} 공유 끊기` }).click();
        await expect(dialog.getByRole("list", { name: "공유한 공간" })).toHaveText("아직 공유한 공간이 없어요.");
        await page.goto(`/drive/projects/${project.id}`);
        await expect(page.getByRole("list", { name: "공유받은 파일" })).toHaveCount(0);
    });
});
