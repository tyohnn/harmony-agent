/**
 * PDF 를 pdf.js 로 페이지마다 캔버스에 그리고, 텍스트를 선택하고 복사할 수 있게 투명한 텍스트 층을 얹는다.
 *
 * ⚠ **워커를 실행하지 않는다.** 미리 보기 프레임은 출처가 없어(`sandbox allow-scripts`) 같은 출처의 워커 스크립트를 실행할 수 없다. 그래서 워커의
 *    처리기를 같은 꾸러미로 묶어 `globalThis.pdfjsWorker` 에 두고, pdf.js 가 이 문서 안에서 바로 실행되게 한다. 파일이 4MB 까지라 견딜 만하다.
 * ⚠ 표준 글꼴 · CMap · wasm 디코더를 받으러 나가지 않는다(프레임의 CSP 가 `connect-src 'none'`). 글꼴을 품지 않은 PDF 는 비슷한 시스템
 *    글꼴로, JPEG 2000 그림은 빈 칸으로 선다.
 * ⚠ 앞의 `MAX_PAGES` 쪽만 그린다.
 */
export const MAX_PAGES = 50;

export interface PdfResult
{
    readonly pages: number;
    readonly drawn: number;
}

export const renderPdf = async (bytes: ArrayBuffer, container: HTMLElement, width: number): Promise<PdfResult> =>
{
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs");

    Object.assign(globalThis, { pdfjsWorker: worker });

    const pdfjs = await import("pdfjs-dist");
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, stopAtErrors: false }).promise;
    const drawn = Math.min(doc.numPages, MAX_PAGES);
    const ratio = window.devicePixelRatio || 1;

    for (let number = 1; number <= drawn; number += 1)
    {
        const page = await doc.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / base.width });
        const sheet = document.createElement("div");
        const canvas = document.createElement("canvas");
        const text = document.createElement("div");

        sheet.className = "pdf-page";
        sheet.style.width = `${viewport.width}px`;
        sheet.style.height = `${viewport.height}px`;
        // ⚠ 텍스트 층은 이 값들로 제 크기와 글자 크기를 측정한다(pdf.js 의 보기 화면이 페이지마다 거는 CSS 변수)
        sheet.style.setProperty("--total-scale-factor", String(viewport.scale));
        sheet.style.setProperty("--scale-round-x", "1px");
        sheet.style.setProperty("--scale-round-y", "1px");
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `${number}페이지`);
        text.className = "textLayer";
        sheet.append(canvas, text);
        container.append(sheet);

        const context = canvas.getContext("2d");

        if (context === null)
        {
            throw new Error("캔버스를 열지 못했다");
        }

        await page.render({ canvasContext: context, canvas, viewport, ...(ratio === 1 ? {} : { transform: [ratio, 0, 0, ratio, 0, 0] }) }).promise;
        await new pdfjs.TextLayer({ textContentSource: await page.getTextContent(), container: text, viewport }).render();
    }

    return { pages: doc.numPages, drawn };
};
