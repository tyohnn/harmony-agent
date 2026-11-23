import { expect, test } from "@playwright/test";

/**
 * 프로젝트 보드 화면(2026-11-23, 보드 4단계). 보드 탭에서 작업을 누르면 오른쪽 스레드 패널이 그 작업의 머리와 함께 열리고 주소에 남는 것,
 * 손잡이를 누르면 서버가 다시 그려 머리가 바뀌는 것, 가운데의 뿌리 작업 카드가 같은 패널을 여는 것을 브라우저에서 잰다.
 *
 * ⚠ 규칙(상태 라벨 · 손잡이 · 트리 · 패널 고르기 · 카드의 자리)은 `src/lib/board.test.ts` · `taskCards.test.ts` 가 잰다. 여기서는 주소 상태와 다시 그리기만 본다.
 * ⚠ 작업은 창구로 만든다. 에이전트가 없는 새 프로젝트라 작업 감시자가 맡길 이가 없어 할 일 그대로 선다.
 */
test.describe("프로젝트 보드", () =>
{
    test("보드 탭에서 작업을 누르면 오른쪽 스레드 패널에 그 작업의 머리(상태 · 손잡이)와 내용이 서고 주소에 남으며, 담당하기를 누르면 진행 중으로 바뀌고, 다시 열어도 같은 패널이 서며, 가운데의 뿌리 작업 카드도 같은 패널을 연다", async ({ page }) =>
    {
        const request = page.request;
        const project = await (await request.post("/api/projects", { data: { name: `보드 ${crypto.randomUUID().slice(0, 8)}`, visibility: "public" } })).json() as { id: string };
        const make = async (data: Record<string, unknown>): Promise<string> =>
        {
            const made = await request.post(`/api/projects/${project.id}/tasks`, { data });

            expect(made.status()).toBe(200);

            return (await made.json() as { task: { id: string } }).task.id;
        };
        const goal = await make({ title: "가을 랜딩 개편" });
        const copy = await make({ title: "카피 쓰기", brief: "가을 카피 세 줄", parent: goal });

        await page.goto(`/projects/${project.id}`);

        // ⚠ 화면이 깨어나기 전에 누르면 놓친다. 눌림이 설 때까지 다시 누른다
        const boardTab = page.getByRole("toolbar", { name: "사이드 패널" }).getByRole("button", { name: /^보드/ });

        await expect(async () =>
        {
            await boardTab.click();
            await expect(boardTab).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
        }).toPass();
        await expect(page).toHaveURL(/[?&]tab=board/);

        const tree = page.getByRole("list", { name: "작업 목록" });

        await expect(tree.getByRole("button", { name: "가을 랜딩 개편, 할 일" })).toBeVisible();
        await tree.getByRole("button", { name: "카피 쓰기, 할 일" }).click();

        const head = page.locator('[data-slot="task-head"]');

        await expect(page).toHaveURL(new RegExp(`[?&]task=${copy}`));
        await expect(page.getByRole("button", { name: "보드로" })).toBeVisible();
        await expect(head).toContainText("할 일");
        await expect(page.locator('[data-slot="task-content"]')).toContainText("가을 카피 세 줄");

        await head.getByRole("button", { name: "담당하기" }).click();
        await expect(head).toContainText("진행 중");
        await expect(head).toContainText("담당 · ");

        // 다시 열어도 주소가 같은 패널을 되살린다
        await page.reload();
        await expect(page.locator('[data-slot="task-head"]')).toContainText("진행 중");

        // ⚠ 다시 연 화면이 깨어나기 전에 누르면 놓친다. 주소에서 작업이 걷힐 때까지 다시 누른다
        await expect(async () =>
        {
            await page.getByRole("button", { name: "보드로" }).click({ timeout: 1000 });
            await expect(page).not.toHaveURL(/[?&]task=/, { timeout: 1000 });
        }).toPass();

        // 가운데의 뿌리 작업 카드(작은 작업은 서지 않는다)를 누르면 같은 패널이 그 뿌리 작업으로 열린다
        const cards = page.getByRole("list", { name: "작업 카드" });

        await expect(cards.getByRole("button")).toHaveCount(1);
        await cards.getByRole("button", { name: /^작업 가을 랜딩 개편, / }).click();
        await expect(page).toHaveURL(new RegExp(`[?&]task=${goal}`));
        await expect(page.locator('[data-slot="task-head"]')).toContainText("할 일");
    });
});
