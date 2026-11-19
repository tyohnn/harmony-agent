import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";
import { openProjectWithTeam } from "./helpers";

/**
 * 드라이브 파일의 공유(`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`). 같은 조직의 「나」(소유자)와
 * 「동료」(구성원)로 잰다. 나는 비공개 팀 공간의 파일을 공개 프로젝트 공간에 보기로 공유하고, 그 프로젝트를 보는 동료가 프로젝트 공간에서 그
 * 파일을 읽지만 고치지 못하며, 공유를 거두면 그 파일이 사라진다.
 *
 * ⚠ 나는 소유자라 모든 공간을 읽는다. 그래서 보지 못하는 쪽은 늘 동료로 잰다. 동료는 제 브라우저 문맥으로 들어간다.
 * ⚠ 동료는 공개 프로젝트를 보기만 하고 들어오는 길이 없다(2026-11-19). 프로젝트 공간에는 만든 사람(나)만 쓴다.
 */
const json = async <T>(response: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await response).json()) as T;

/** 새 브라우저 문맥에 그 계정으로 들어간다 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

test.describe("드라이브 파일의 공유", () =>
{
    test("팀 공간의 파일을 프로젝트에 보기로 공유하면 프로젝트만 보는 동료가 읽지만 고치지 못하고, 거두면 사라진다", async ({ page, browser }) =>
    {
        const stamp = Date.now();
        const team = await json<{ id: string }>(page.request.post("/api/teams", { data: { name: `디자인 ${stamp}`, visibility: "private" } }));
        const project = await openProjectWithTeam(page.request, { name: `캠페인 ${stamp}` });
        const file = `시안-${stamp}.md`;
        const space = encodeURIComponent(`team:${team.id}`);
        const fileApi = `/api/drive/file?space=${space}&path=${encodeURIComponent(file)}`;

        expect((await page.request.put(`/api/drive/file?space=${space}`, { data: { path: file, content: "# 첫 시안", baseVersion: 0 } })).status()).toBe(201);

        const colleague = await signedIn(browser, COLLEAGUE.email);

        expect((await colleague.request.post(`/api/channels/project/${project.id}/join`)).status()).toBe(403);
        expect((await colleague.request.get(fileApi)).status()).toBe(404);

        // 1. 나: 팀 공간에서 파일을 열고 프로젝트에 보기로 공유한다
        await page.goto(`/drive/teams/${team.id}`);
        await page.getByRole("button", { name: file }).click();

        const mine = page.getByRole("region", { name: file });
        const dialog = page.getByRole("dialog");

        await mine.getByRole("button", { name: "공유" }).click();
        await dialog.getByLabel("공유할 공간").selectOption({ label: `캠페인 ${stamp}` });
        await dialog.getByLabel("권한").selectOption({ label: "보기" });
        await dialog.getByRole("button", { name: "공유하기" }).click();
        await expect(dialog.getByRole("list", { name: "공유한 공간" })).toContainText(`캠페인 ${stamp}보기`);
        await page.screenshot({ path: test.info().outputPath("drive-share-dialog.png") });
        await dialog.getByRole("button", { name: "닫기" }).click();

        // 2. 동료: 프로젝트 공간의 「공유받은 파일」에서 열어 읽지만 「고치기」와 「공유」는 없고, 창구도 고치기 · 팀 공간 · 프로젝트 공간에 쓰기를 막는다
        await colleague.goto(`/drive/projects/${project.id}`);
        await colleague.getByRole("list", { name: "공유받은 파일" }).getByRole("button", { name: new RegExp(file) }).click();

        const shared = colleague.getByRole("region", { name: file });

        await expect(shared.getByLabel("파일 내용")).toHaveText("# 첫 시안");
        await expect(shared.getByText(`디자인 ${stamp}에서 공유`)).toBeVisible();
        await expect(shared.getByRole("button", { name: "고치기" })).toHaveCount(0);
        await expect(shared.getByRole("button", { name: "공유" })).toHaveCount(0);
        await colleague.screenshot({ path: test.info().outputPath("drive-shared-file.png") });
        expect((await colleague.request.put(`/api/drive/file?space=${space}`, { data: { path: file, content: "# 몰래 고친 시안", baseVersion: 1 } })).status()).toBe(403);
        expect((await colleague.request.get(`/api/drive?space=${space}`)).status()).toBe(404);

        const projectSpace = encodeURIComponent(`project:${project.id}`);
        const intoProject = await colleague.request.put(`/api/drive/file?space=${projectSpace}`, { data: { path: `메모-${stamp}.md`, content: "끼워 넣기", baseVersion: 0 } });

        expect(intoProject.status()).toBe(403);
        expect(await intoProject.json()).toMatchObject({ reason: "view-only" });

        // 3. 프로젝트 화면 오른쪽 「드라이브」 탭에도 공유받은 파일이 선다. 연 파일이 주소에 있으면 그 탭으로 연다
        await page.goto(`/projects/${project.id}?file=${encodeURIComponent(file)}&from=${encodeURIComponent(`team:${team.id}`)}`);
        await expect(page.getByRole("region", { name: "드라이브" }).getByRole("list", { name: "공유받은 파일" })).toContainText(file);

        // 4. 나: 팀 공간으로 돌아가 공유를 거둔다
        await page.goto(`/drive/teams/${team.id}`);
        await page.getByRole("button", { name: file }).click();
        await mine.getByRole("button", { name: "공유" }).click();
        await dialog.getByRole("button", { name: `캠페인 ${stamp} 공유 끊기` }).click();
        await expect(dialog.getByRole("list", { name: "공유한 공간" })).toHaveText("아직 공유한 공간이 없어요.");

        // 5. 동료: 다시 열면 사라지고, 파일 창구도 없는 것으로 답한다
        await colleague.goto(`/drive/projects/${project.id}`);
        await expect(colleague.getByText("아직 파일이 없어요")).toBeVisible();
        await expect(colleague.getByRole("list", { name: "공유받은 파일" })).toHaveCount(0);
        expect((await colleague.request.get(fileApi)).status()).toBe(404);
        expect((await page.request.get(fileApi)).status()).toBe(200);
    });
});
