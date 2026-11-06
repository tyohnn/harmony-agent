import { expect, test } from "@playwright/test";

/**
 * 드라이브의 바이트(바이트 저장소). 사람이 공용 공간에 글 파일을 쓰고 고치면 지난 판도 그 내용으로 읽히고, 그림 · PDF 를 올리면 바이트
 * 그대로 서며 그림은 미리 보이고 PDF 는 내려받기로만 받는다. e2e 의 서버는 로컬 바이트 저장소(`.sessions/bytes`)로 돈다.
 */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n%✓\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

const raw = (path: string, version?: number): string => `/api/drive/raw?space=org&path=${encodeURIComponent(path)}${version === undefined ? "" : `&version=${version}`}`;

test.describe("드라이브의 바이트", () =>
{
    test("글 파일을 고치면 지난 판을 눌러 그 판의 내용을 읽고, 그림을 올리면 미리 보이며 PDF 는 내려받기로만 받는다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const note = `메모-${stamp}.md`;
        const cover = `표지-${stamp}.png`;
        const report = `보고서-${stamp}.pdf`;

        await page.goto("/drive");

        // 1. 글 파일: 쓰고 고친 뒤 판 1 을 누르면 첫 판의 글이 선다
        await page.getByRole("button", { name: "새 파일" }).first().click();
        await page.getByRole("textbox", { name: "경로" }).fill(note);
        await page.getByRole("textbox", { name: "내용" }).fill("# 첫 판");
        await page.getByRole("button", { name: "파일 만들기" }).click();

        const file = page.getByRole("region", { name: note });

        await file.getByRole("button", { name: "고치기" }).click();
        await file.getByRole("textbox", { name: "내용" }).fill("# 둘째 판");
        await file.getByRole("button", { name: "새 판으로 저장" }).click();
        await expect(file.getByLabel("파일 내용")).toHaveText("# 둘째 판");
        await file.getByRole("button", { name: /^판 1/ }).click();
        await expect(file.getByLabel("파일 내용")).toHaveText("# 첫 판");
        await expect(file.getByRole("button", { name: "고치기" })).toHaveCount(0);

        // 2. 그림 올리기: 바이트 그대로 서고 미리 보이며, 고치기는 없다
        await page.getByLabel("올릴 파일").setInputFiles({ name: cover, mimeType: "image/png", buffer: PNG });

        const image = page.getByRole("region", { name: cover });

        await expect(image.getByRole("img", { name: cover })).toBeVisible();
        await expect.poll(() => image.getByRole("img", { name: cover }).evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1);
        await expect(image.getByRole("button", { name: "고치기" })).toHaveCount(0);

        const png = await request.get(raw(cover));

        expect(png.status()).toBe(200);
        expect(png.headers()["content-type"]).toBe("image/png");
        expect(png.headers()["x-content-type-options"]).toBe("nosniff");
        expect(Buffer.compare(await png.body(), PNG)).toBe(0);
        expect(await (await request.get(`/api/drive/file?space=org&path=${encodeURIComponent(cover)}`)).json()).toMatchObject({ content: null, mediaType: "image/png", size: PNG.length, version: 1 });

        // 3. PDF 올리기: 미리 볼 수 없고, 받으면 내려받기(attachment)다
        await page.getByLabel("올릴 파일").setInputFiles({ name: report, mimeType: "application/pdf", buffer: PDF });
        await expect(page.getByRole("region", { name: report }).getByLabel("파일 내용")).toContainText("미리 볼 수 없는 파일이에요");

        const pdf = await request.get(raw(report));

        expect(pdf.headers()["content-disposition"]).toMatch(/^attachment;/);
        expect(pdf.headers()["content-type"]).toBe("application/octet-stream");
        expect(Buffer.compare(await pdf.body(), PDF)).toBe(0);

        // 4. 같은 이름으로 다시 올리면 덮지 않고 그 파일을 연다
        await page.getByLabel("올릴 파일").setInputFiles({ name: cover, mimeType: "image/png", buffer: PDF });
        await expect(page.locator('[data-slot="drive"]').getByRole("alert")).toHaveText("같은 이름의 파일이 이미 있어서 그 파일을 열었어요.");
        expect(Buffer.compare(await (await request.get(raw(cover, 1))).body(), PNG)).toBe(0);
    });

    test("4MB 를 넘는 파일은 올리지 않고, 다른 조직 사람처럼 읽지 못하는 공간의 바이트는 없는 것으로 답한다", async ({ request }) =>
    {
        const big = await request.post("/api/drive/raw?space=org&path=big.bin&baseVersion=0", { data: Buffer.alloc(4 * 1024 * 1024 + 1), headers: { "content-type": "application/octet-stream" } });

        expect(big.status()).toBe(413);
        expect((await request.get(raw("big.bin"))).status()).toBe(404);
        expect((await request.get("/api/drive/raw?space=team:00000000-0000-4000-8000-00000000dead&path=a.png")).status()).toBe(404);
    });
});
