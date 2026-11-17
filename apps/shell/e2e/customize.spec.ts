import { expect, test } from "@playwright/test";

/**
 * 사용자 지정의 탭 줄(2026-11-15). 「내 항목 / 탐색」 · 검색 · 「추가」는 프레임이 주소만 보고 그려서, 탭을 오가는 동안 본문이 읽히는 중에도 같은 자리에 서 있다.
 *
 * ⚠ 기다림이 보이도록 탭의 RSC 응답을 늦춘다. 화면이 그리는 모든 틀(프레임 하나)마다 도구 줄의 위치를 적어 두고, 탭을 오간 뒤 한 번에 견준다.
 */
test.describe("사용자 지정", () =>
{
    test("스킬 · 커넥터 · 팀 템플릿을 오가는 동안 탭 줄의 도구가 사라지거나 움직이지 않는다", async ({ page }) =>
    {
        await page.route("**/customize/**", async (route) =>
        {
            if (route.request().headers()["rsc"] !== undefined)
            {
                await new Promise((resolve) => setTimeout(resolve, 800));
            }

            await route.continue();
        });
        await page.goto("/customize/skills");
        await expect(page.getByRole("textbox", { name: "스킬 찾기" })).toBeVisible();

        // 틀마다 도구 줄(검색칸)의 자리를 적는다. 없으면 `null` 이다
        const log: Array<string | null> = [];

        await page.exposeFunction("recordCustomizeBar", (place: string | null) => log.push(place));
        await page.evaluate(() =>
        {
            const record = Reflect.get(window, "recordCustomizeBar") as (place: string | null) => void;
            const sample = (): void =>
            {
                const input = document.querySelector('[data-slot="customize-bar"] input');
                const box = input?.getBoundingClientRect();

                // 탭마다 오른쪽 끝의 단추 수가 달라(필터 · 정렬) 검색칸의 왼쪽이 다르다. 탭(검색칸의 이름)마다 자리가 하나인지 본다
                record(box === undefined ? null : `${input?.getAttribute("aria-label") ?? ""}|${Math.round(box.left)},${Math.round(box.top)}`);
                requestAnimationFrame(sample);
            };

            requestAnimationFrame(sample);
        });

        const tabs = page.getByRole("navigation", { name: "사용자 지정" });

        for (const [tab, label] of [["커넥터", "커넥터 찾기"], ["팀 템플릿", "템플릿 찾기"], ["스킬", "스킬 찾기"]] as const)
        {
            await tabs.getByRole("link", { name: tab, exact: true }).click();
            await expect(page.getByRole("textbox", { name: label })).toBeVisible();
            await expect(page.locator("[aria-busy]")).toHaveCount(0);
        }

        expect(log.length).toBeGreaterThan(0);
        expect(log).not.toContain(null);

        // 탭(검색칸의 이름)마다 자리는 하나다
        const placesByTab = new Map<string, Set<string>>();

        for (const entry of log)
        {
            const [tab = "", place = ""] = (entry ?? "").split("|");

            placesByTab.set(tab, (placesByTab.get(tab) ?? new Set()).add(place));
        }

        expect([...placesByTab.values()].map((places) => places.size)).toEqual([...placesByTab.values()].map(() => 1));
    });
});
