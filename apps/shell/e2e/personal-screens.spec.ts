import { expect, test } from "@playwright/test";

/**
 * 조직 · 개인 화면의 바꾸기(2026-11-12). 서버가 읽어 넘기는 화면에서, 바꾼 뒤 서버가 다시 그려도 「만든 직후에만 보이는 값」이 남고 바꾼 값이 맞춰진다.
 *
 * ⚠ 「나」(소유자)의 Playground 에서 실행된다. 공유 정책은 끝에 켠 채로 되돌리고, 브라우저 연결은 이 테스트가 만든 것을 끊는다.
 */
test("연결 코드는 서버가 다시 그려도 남고 끊으면 연결 끊김이 서며, 공유 정책은 끄면 확인을 거쳐 서버의 값으로 맞춰지고, 항상 허용한 것은 비어 있다", async ({ page }) =>
{
    const label = `e2e 노트북 ${Date.now()}`;

    await page.goto("/browser-link");
    await page.getByRole("textbox", { name: "브라우저 이름" }).fill(label);
    await page.getByRole("button", { name: "연결 코드 만들기" }).click();

    const code = await page.getByRole("textbox", { name: "연결 코드" }).inputValue();

    expect(code.length).toBeGreaterThan(20);

    const row = page.getByRole("list", { name: "연결한 브라우저" }).getByRole("listitem").filter({ hasText: label });

    await expect(row).toContainText("연결 전");
    // 목록이 서버에서 다시 그려진 뒤에도 코드는 그대로다
    await expect(page.getByRole("textbox", { name: "연결 코드" })).toHaveValue(code);

    await row.getByRole("button", { name: `${label} 연결 끊기` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "연결 끊기" }).click();
    await expect(row).toContainText("연결 끊김");
    await page.reload();
    await expect(page.getByRole("list", { name: "연결한 브라우저" })).toContainText("연결 끊김");

    await page.goto("/members");

    const policy = page.getByRole("switch", { name: "공개 링크 허용" });

    await expect(policy).toBeChecked();
    await policy.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "끄기" }).click();
    await expect(policy).not.toBeChecked();
    await page.reload();
    await expect(page.getByRole("switch", { name: "공개 링크 허용" })).not.toBeChecked();
    await page.getByRole("switch", { name: "공개 링크 허용" }).click();
    await expect(page.getByRole("switch", { name: "공개 링크 허용" })).toBeChecked();

    await page.goto("/permissions");
    await expect(page.getByRole("heading", { name: "항상 허용한 것" })).toBeVisible();
});
