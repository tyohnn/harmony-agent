import { expect, test } from "@playwright/test";

/**
 * 커넥터 「내 항목」 표(`ConnectorsTable`)와 상세의 가운데 판(`ConnectorStatusPanel`)의 초안.
 *
 * ⚠ 표는 통합 단계에서 `/customize/connectors` 에 붙는다. 그전까지 이 스펙은 서지 않는 주소를 가리킨다.
 * ⚠ 줄의 차례 · 칸 상태 고르기는 규칙 층(`components/apps/connectorRows.test.ts`)이 잰다. 여기서는 브라우저에서만 보이는 것(줄을 눌러 상세로 가기,
 *    칸 안의 단추는 상세로 가지 않기)과 안 붙은 커넥터의 판으로 이어지는 흐름만 본다.
 * ⚠ 노션은 두드리지 않는다. 설치만 하고 키는 넣지 않아 「안 붙음」 그대로 둔다.
 */
const TABLE = "/customize/connectors";
const DETAIL = /\/customize\/connectors\/notion$/;

test("설치만 한 커넥터는 표에 안 붙음으로 서고, 줄을 누르면 상세의 안 붙은 판이 서며, 칸의 단추는 상세로 보내지 않는다", async ({ page }) =>
{
    await page.request.delete("/api/apps/notion");
    await page.goto("/customize/connectors/notion");
    await page.getByRole("button", { name: "조직에 설치하기" }).click();
    await expect(page.getByRole("region", { name: "연결" })).toBeVisible();

    await page.goto(TABLE);

    const table = page.getByRole("table", { name: "커넥터" });
    const row = table.locator('[data-app="notion"]');

    await expect(table.getByRole("columnheader")).toHaveText(["커넥터", "종류", "조직 연결", "내 연결"]);
    await expect(row).toContainText("기본 제공");
    await expect(row).toContainText("연결 안 됨");

    await row.getByRole("button", { name: "노션 내 연결 API 키 넣기" }).click();
    await expect(page).not.toHaveURL(DETAIL);
    await page.getByRole("dialog").getByRole("button", { name: "닫기" }).first().click();

    await row.getByRole("cell").first().click();
    await expect(page).toHaveURL(DETAIL);
    await expect(page.getByText("아직 노션에 연결하지 않았어요")).toBeVisible();
    await expect(page.getByRole("button", { name: "노션 API 키 넣기" })).toHaveCount(1);
});
