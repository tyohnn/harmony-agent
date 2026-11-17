import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { driveReady } from "./helpers";

/**
 * 드라이브의 바이트(바이트 저장소). 사람이 공용 공간에 텍스트 파일을 쓰고 고치면 지난 버전도 그 내용으로 읽히고, 그림 · PDF 를 업로드하면 바이트
 * 그대로 서며 그림은 미리 보이고 PDF 는 다운로드로만 받는다. e2e 의 서버는 로컬 바이트 저장소(`.sessions/bytes`)로 실행된다.
 * PDF · DOCX · PPTX · XLSX 는 출처 없는 미리 보기 프레임(`/drive-preview`) 안에서 그려지고, 그리지 못하면 「받기」 안내로 넘어간다.
 */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n%✓\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

const fixture = (name: string): Buffer => readFileSync(join(__dirname, "fixtures", name));

const OFFICE = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** 파일을 업로드하고, 그 파일의 미리 보기 프레임이 그린 뒤(`data-state="shown"`)의 프레임을 돌려준다 */
const uploadAndPreview = async (page: Page, name: string, mimeType: string, buffer: Buffer): Promise<{ readonly region: Locator; readonly frame: Locator }> =>
{
    await driveReady(page);
    await page.getByLabel("업로드할 파일").setInputFiles({ name, mimeType, buffer });

    const region = page.getByRole("region", { name });
    const frame = region.locator(`iframe[title="${name} 미리 보기"]`);

    await expect(frame).toHaveAttribute("data-state", "shown");

    return { region, frame };
};

const raw = (path: string, version?: number): string => `/api/drive/raw?space=org&path=${encodeURIComponent(path)}${version === undefined ? "" : `&version=${version}`}`;

test.describe("드라이브의 바이트", () =>
{
    test("텍스트 파일을 고치면 지난 버전을 눌러 그 버전의 내용을 읽고, 그림을 업로드하면 미리 보이며 PDF 는 다운로드로만 받는다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const note = `메모-${stamp}.md`;
        const cover = `표지-${stamp}.png`;
        const report = `보고서-${stamp}.pdf`;

        await page.goto("/drive");

        // 1. 텍스트 파일: 쓰고 고친 뒤 버전 1 을 누르면 첫 버전의 내용이 선다
        await driveReady(page);
        await page.getByRole("button", { name: "새 파일" }).first().click();
        await page.getByRole("textbox", { name: "경로" }).fill(note);
        await page.getByRole("textbox", { name: "내용" }).fill("# 첫 버전");
        await page.getByRole("button", { name: "파일 만들기" }).click();

        const file = page.getByRole("region", { name: note });

        await file.getByRole("button", { name: "고치기" }).click();
        await file.getByRole("textbox", { name: "내용" }).fill("# 둘째 버전");
        await file.getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(file.getByLabel("파일 내용")).toHaveText("# 둘째 버전");
        await file.getByRole("button", { name: /^버전 1/ }).click();
        await expect(file.getByLabel("파일 내용")).toHaveText("# 첫 버전");
        await expect(file.getByRole("button", { name: "고치기" })).toHaveCount(0);

        // 2. 그림 업로드: 바이트 그대로 서고 미리 보이며, 고치기는 없다
        await driveReady(page);
        await page.getByLabel("업로드할 파일").setInputFiles({ name: cover, mimeType: "image/png", buffer: PNG });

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

        // 3. PDF 업로드: 미리 볼 수 없고, 받으면 다운로드(attachment)다
        await driveReady(page);
        await page.getByLabel("업로드할 파일").setInputFiles({ name: report, mimeType: "application/pdf", buffer: PDF });
        await expect(page.getByRole("region", { name: report }).getByLabel("파일 내용")).toContainText("미리 볼 수 없는 파일이에요");

        const pdf = await request.get(raw(report));

        expect(pdf.headers()["content-disposition"]).toMatch(/^attachment;/);
        expect(pdf.headers()["content-type"]).toBe("application/octet-stream");
        expect(Buffer.compare(await pdf.body(), PDF)).toBe(0);

        // 4. 같은 이름으로 다시 업로드하면 덮지 않고 그 파일을 연다
        await driveReady(page);
        await page.getByLabel("업로드할 파일").setInputFiles({ name: cover, mimeType: "image/png", buffer: PDF });
        await expect(page.locator('[data-slot="drive"]').getByRole("alert")).toHaveText("같은 이름의 파일이 이미 있어서 그 파일을 열었어요.");
        expect(Buffer.compare(await (await request.get(raw(cover, 1))).body(), PNG)).toBe(0);
    });

    test("4MB 를 넘는 파일은 업로드하지 않고, 다른 조직 사람처럼 읽지 못하는 공간의 바이트는 없는 것으로 답한다", async ({ request }) =>
    {
        const big = await request.post("/api/drive/raw?space=org&path=big.bin&baseVersion=0", { data: Buffer.alloc(4 * 1024 * 1024 + 1), headers: { "content-type": "application/octet-stream" } });

        expect(big.status()).toBe(413);
        expect((await request.get(raw("big.bin"))).status()).toBe(404);
        expect((await request.get("/api/drive/raw?space=team:00000000-0000-4000-8000-00000000dead&path=a.png")).status()).toBe(404);
    });

    test("PDF · DOCX · PPTX · XLSX 를 업로드하면 출처 없는 미리 보기 프레임 안에 내용이 서고, 지난 버전도 미리 보며 그리지 못하는 버전은 받기 안내로 넘어간다", async ({ page, request }) =>
    {
        const stamp = Date.now();

        await page.goto("/drive");

        // 1. PDF: 페이지가 캔버스로 서고 텍스트 층에 텍스트가 있다. 프레임은 sandbox="allow-scripts" 이고 출처가 없다
        const pdfName = `분기-${stamp}.pdf`;
        const pdf = await uploadAndPreview(page, pdfName, "application/pdf", fixture("preview.pdf"));
        const pdfFrame = pdf.frame.contentFrame();

        await expect(pdf.frame).toHaveAttribute("sandbox", "allow-scripts");
        await expect(pdfFrame.getByRole("img", { name: "1페이지" })).toBeVisible();
        await expect(pdfFrame.getByText("Quarterly report")).toBeAttached();
        expect(await (await pdf.frame.elementHandle())?.contentFrame().then((frame) => frame?.evaluate(() => window.origin))).toBe("null");

        // 2. DOCX: 제목과 문단이 쪽 모양으로 선다
        const docx = await uploadAndPreview(page, `기획-${stamp}.docx`, OFFICE.docx, fixture("preview.docx"));

        await expect(docx.frame.contentFrame().getByText("가을 캠페인 기획")).toBeVisible();
        await expect(docx.frame.contentFrame().getByText("목표는 신규 가입 20% 늘리기예요.")).toBeVisible();

        // 3. PPTX: 슬라이드마다 자리 표시자와 텍스트 상자의 텍스트가 선다
        const pptx = await uploadAndPreview(page, `발표-${stamp}.pptx`, OFFICE.pptx, fixture("preview.pptx"));

        await expect(pptx.frame.contentFrame().getByRole("region", { name: "슬라이드 1" })).toContainText("분기 발표");
        await expect(pptx.frame.contentFrame().getByRole("region", { name: "슬라이드 1" })).toContainText("3분기 실적 요약");
        await expect(pptx.frame.contentFrame().getByRole("region", { name: "슬라이드 2" })).toContainText("다음 분기 계획");

        // 4. XLSX: 시트가 표로 서고, 시트 탭으로 다른 시트를 본다
        const xlsx = await uploadAndPreview(page, `예산-${stamp}.xlsx`, OFFICE.xlsx, fixture("preview.xlsx"));
        const sheet = xlsx.frame.contentFrame();

        await expect(sheet.getByRole("table", { name: "예산" })).toContainText("광고");
        await expect(sheet.getByRole("cell", { name: "1200000" })).toBeVisible();
        await sheet.getByRole("tab", { name: "메모" }).click();
        await expect(sheet.getByRole("table", { name: "메모" })).toContainText("검토 필요");

        // 5. 그리지 못하는 새 버전은 받기 안내로 넘어가고, 버전 1 을 누르면 그 버전의 바이트로 다시 미리 본다
        const next = await request.post(`/api/drive/raw?space=org&path=${encodeURIComponent(pdfName)}&baseVersion=1`, { data: PDF, headers: { "content-type": "application/pdf" } });

        expect(next.status()).toBe(201);
        await page.reload();
        await page.getByRole("navigation", { name: "파일" }).getByRole("button", { name: pdfName }).click();

        const report = page.getByRole("region", { name: pdfName });

        await expect(report.getByLabel("파일 내용")).toContainText("미리 볼 수 없는 파일이에요");
        await report.getByRole("button", { name: /^버전 1/ }).click();
        await expect(report.locator(`iframe[title="${pdfName} 미리 보기"]`)).toHaveAttribute("data-state", "shown");
        await expect(report.locator("iframe").contentFrame().getByRole("img", { name: "1페이지" })).toBeVisible();
    });

    test("미리 보기 프레임은 주소로 바로 열어도 출처 없이 서고, 나가는 요청을 막는 CSP 를 단다", async ({ request }) =>
    {
        const response = await request.get("/drive-preview");
        const csp = response.headers()["content-security-policy"] ?? "";

        expect(response.status()).toBe(200);
        expect(csp).toMatch(/^sandbox allow-scripts;/);
        expect(csp).not.toContain("allow-same-origin");
        expect(csp).toContain("connect-src 'none'");
        expect(csp).toContain("frame-ancestors 'self'");
    });
});
