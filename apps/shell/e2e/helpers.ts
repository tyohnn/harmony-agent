import { expect, type Page } from "@playwright/test";

/**
 * e2e 가 함께 쓰는 걸음. 창은 녹취를 재생하는 커널(`KERNEL_MODE=replay`)과 함께 뜬다(`playwright.config.ts`).
 *
 * ⚠ 단언한 글과 수치는 `recordings/` 의 실물 녹취에서 왔다. 녹취를 다시 뜨면 새 녹취에 맞춰 고친다.
 */
export const README = "README 의 오타를 고쳐 줘";
export const REMOVE = "할 일을 지우는 remove 명령을 더해 줘";
export const REMOVE_FOLLOW_UP = "README 에도 그 명령을 적어 줘";

export const IDLE = "Claude에게 질문하거나 작업을 시작하세요...";
export const BUSY = "↵ 키로 보내기, ⌘↵ 키로 대기열에 추가하여 나중에 보내기";

export const composer = (page: Page) => page.getByRole("textbox", { name: "메시지" });

export const transcript = (page: Page) => page.getByRole("region", { name: "대화" });

export const send = async (page: Page, text: string): Promise<void> =>
{
    await page.goto("/sessions");
    await composer(page).fill(text);
    await composer(page).press("Enter");
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
};

export const say = async (page: Page, text: string): Promise<void> =>
{
    await composer(page).fill(text);
    await composer(page).press("Enter");
};

/** 승인 카드가 서는 대로 「허용」을 누르고, 차례가 끝나 입력칸이 쉴 때까지 기다린다 */
export const approveAll = async (page: Page, count: number): Promise<void> =>
{
    for (let index = 0; index < count; index += 1)
    {
        await page.getByRole("button", { name: "허용", exact: true }).click();
    }

    await idle(page);
};

export const idle = async (page: Page): Promise<void> =>
{
    await expect(composer(page)).toHaveAttribute("placeholder", IDLE);
    await expect(page.getByRole("status")).toHaveCount(0);
};
