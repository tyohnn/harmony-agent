import { expect, test } from "@playwright/test";

/**
 * 「앱」의 위 줄(2026-11-15, 2026-11-16 에 사용자 지정의 탭 줄에서 옮겼다). 검색 · 갈래 칩 · 거르기 · 「추가」는 주소만 보고 그려서,
 * 갈래를 오가는 동안 본문이 읽히는 중에도 같은 자리에 서 있다.
 *
 * ⚠ 기다림이 보이도록 「앱」의 RSC 응답을 늦춘다. 화면이 그리는 모든 틀(프레임 하나)마다 도구 줄의 위치를 적어 두고, 갈래를 오간 뒤 한 번에 견준다.
 * ⚠ 채운 화면의 검색칸은 드롭다운을 거느린 combobox 다(`AppsSearch`). 그 이름으로 기다려 본문이 채워진 뒤에 견준다.
 */
test.describe("앱의 위 줄", () =>
{
    test("스토어의 앱 · 커넥터 · 스킬 갈래를 오가는 동안 위 줄의 검색칸이 사라지거나 움직이지 않는다", async ({ page }) =>
    {
        await page.route("**/apps?**", async (route) =>
        {
            if (route.request().headers()["rsc"] !== undefined)
            {
                await new Promise((resolve) => setTimeout(resolve, 800));
            }

            await route.continue();
        });
        await page.goto("/apps?view=store");
        await expect(page.getByRole("combobox", { name: "앱 찾기" })).toBeVisible();

        // 틀마다 도구 줄(검색칸)의 자리를 적는다. 없으면 `null` 이다
        const log: Array<string | null> = [];

        await page.exposeFunction("recordAppsBar", (place: string | null) => log.push(place));
        await page.evaluate(() =>
        {
            const record = Reflect.get(window, "recordAppsBar") as (place: string | null) => void;
            const sample = (): void =>
            {
                const box = document.querySelector('[data-slot="apps-bar"] input')?.getBoundingClientRect();

                record(box === undefined ? null : `${Math.round(box.left)},${Math.round(box.top)}`);
                requestAnimationFrame(sample);
            };

            requestAnimationFrame(sample);
        });

        const kinds = page.getByRole("navigation", { name: "앱 분류" });

        for (const [kind, label] of [["커넥터", "커넥터 찾기"], ["스킬", "스킬 찾기"], ["전체", "앱 찾기"]] as const)
        {
            await kinds.getByRole("link", { name: kind, exact: true }).click();
            await expect(page.getByRole("combobox", { name: label })).toBeVisible();
            await expect(page.locator("[aria-busy]")).toHaveCount(0);
        }

        expect(log.length).toBeGreaterThan(0);
        expect(new Set(log)).toEqual(new Set([log[0]]));
        expect(log[0]).not.toBeNull();
    });
});
