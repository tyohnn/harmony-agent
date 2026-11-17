import { expect, test } from "@playwright/test";

import { README, send } from "./helpers";
import { BROWSER_STREAM_URL } from "./ports";

/**
 * 자리의 브라우저(13b). 셸의 커널은 가짜 스트림(`e2e/browser-stream.mjs`)을 자리의 브라우저로 돌려준다. 사이드 패널이 첫 메시지로 보기 키를 보내고,
 * 프레임을 그리고, 클릭을 페이지의 좌표로 되돌려 `input_mouse` 로 보내며, 브라우저의 콘솔을 Web Preview 의 콘솔에 넣는지 확인한다.
 */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const received = async (): Promise<ReadonlyArray<Record<string, unknown>>> =>
{
    const response = await fetch(`${BROWSER_STREAM_URL}/received`);
    const lines: unknown = await response.json();

    return Array.isArray(lines) ? lines.map((line): unknown => JSON.parse(String(line))).filter(isRecord) : [];
};

test.describe("자리의 브라우저", () =>
{
    test("브라우저 패널은 탭 줄과 프레임을 그리고 클릭을 input_mouse 로 보내며, 메뉴로 콘솔을 펼쳐 보이고 띠가 항상 선다", async ({ page }) =>
    {
        await send(page, README);
        await page.getByRole("button", { name: "브라우저", exact: true }).click();

        const panel = page.getByRole("region", { name: "브라우저" });
        const screen = panel.getByLabel("에이전트의 브라우저 화면");

        await expect(panel.getByRole("note")).toContainText("여기서 로그인하면 그 계정을 모두 함께 써요");
        await expect(screen).toHaveAttribute("data-frames", "1");
        await expect(panel.getByRole("textbox", { name: "주소" })).toHaveValue("https://docs.example.com/start");
        await expect(panel.getByRole("button", { name: "새 탭으로 열기" })).toBeEnabled();
        await expect(panel.getByRole("tab", { name: "시작" })).toHaveAttribute("aria-selected", "true");

        // 사이드 패널의 가운데는 페이지의 가운데다. 프레임(실물 example.com, 1280 × 577)은 deviceHeight 를 720 으로 적지만 페이지는 그림이 보이는 쪽이다
        await screen.click();
        await expect.poll(async () => (await received()).find((message) => message.type === "input_mouse" && message.eventType === "mousePressed")).toMatchObject({ x: 640, button: "left", clickCount: 1 });

        const pressed = (await received()).find((message) => message.type === "input_mouse" && message.eventType === "mousePressed");

        expect(Math.abs(Number(pressed?.y) - 288)).toBeLessThanOrEqual(1);

        const messages = await received();

        expect(messages.some((message) => message.type === "viewer" && typeof message.token === "string")).toBe(true);
        expect(messages).toContainEqual({ type: "ack", seq: 1 });
        expect(messages).toContainEqual({ type: "config", pacing: "ack" });

        await panel.getByRole("button", { name: "브라우저 메뉴" }).click();
        await page.getByRole("menuitemcheckbox", { name: "콘솔" }).click();
        await expect(panel.locator("[data-level=warn]")).toContainText("느린 요청이 있어요");
    });
});
