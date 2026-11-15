import { expect, test } from "@playwright/test";

/**
 * 사용자 지정의 탭 줄(2026-11-15). 「내 항목 / 탐색」 · 검색 · 「추가」는 프레임이 주소만 보고 그려서, 탭을 오가는 동안 본문이 읽히는 중에도 같은 자리에 서 있다.
 *
 * 「탐색」은 경로 끝의 `/explore` 라 미리 굽는 틀에도 맞는 보기가 선다(2026-11-15, `components/customize/view.ts`).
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
                const box = document.querySelector('[data-slot="customize-bar"] input')?.getBoundingClientRect();

                record(box === undefined ? null : `${Math.round(box.left)},${Math.round(box.top)}`);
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
        expect(new Set(log)).toEqual(new Set([log[0]]));
        expect(log[0]).not.toBeNull();
    });

    test("탐색 주소로 처음 열면 첫 틀부터 「탐색」이 선택돼 있고, 옛 ?view=store 주소도 그 주소로 간다", async ({ page }) =>
    {
        // 문서가 서는 첫 틀부터 눌린 보기를 적는다. 도구 줄이 아직 없으면 적지 않는다
        const pressed: Array<string> = [];

        await page.exposeFunction("recordCustomizeView", (label: string) => pressed.push(label));
        await page.addInitScript(() =>
        {
            const record = Reflect.get(window, "recordCustomizeView") as (label: string) => void;
            const sample = (): void =>
            {
                const label = document.querySelector('[data-slot="customize-bar"] [aria-pressed="true"]')?.textContent;

                if (label !== undefined && label !== null)
                {
                    record(label);
                }

                requestAnimationFrame(sample);
            };

            requestAnimationFrame(sample);
        });

        await page.goto("/customize/connectors?view=store&q=노션");
        await expect(page).toHaveURL(/\/customize\/connectors\/explore\?/);
        await expect(page.getByRole("textbox", { name: "커넥터 찾기" })).toHaveValue("노션");
        await expect(page.locator("[aria-busy]")).toHaveCount(0);

        expect(pressed.length).toBeGreaterThan(0);
        expect(new Set(pressed)).toEqual(new Set(["탐색"]));
    });
});
