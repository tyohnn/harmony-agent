import { describe, expect, it } from "vitest";

import { previewKindOf, readFrameMessage, readShowMessage } from "./drivePreview";

describe("드라이브 미리 보기의 길", () =>
{
    it("PDF · DOCX · PPTX · XLSX 의 형식이면 그 방식으로 그린다", () =>
    {
        expect(previewKindOf("application/pdf", "보고서.pdf")).toBe("pdf");
        expect(previewKindOf("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "기획.docx")).toBe("docx");
        expect(previewKindOf("application/vnd.openxmlformats-officedocument.presentationml.presentation", "발표.pptx")).toBe("pptx");
        expect(previewKindOf("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; charset=binary", "예산.xlsx")).toBe("xlsx");
    });

    it("형식이 뭉뚱그려 적혔으면 확장자로 선택하고, 다른 형식이 적혔으면 확장자를 믿지 않는다", () =>
    {
        expect(previewKindOf("application/octet-stream", "자료/예산.XLSX")).toBe("xlsx");
        expect(previewKindOf("application/zip", "발표.pptx")).toBe("pptx");
        expect(previewKindOf("text/html", "속임.pdf")).toBeUndefined();
        expect(previewKindOf("application/octet-stream", "data.bin")).toBeUndefined();
    });

    it("그림 · 텍스트 · 옛 오피스 파일은 이 방식으로 미리 보지 않는다", () =>
    {
        expect(["image/png", "text/markdown", "application/msword", "image/svg+xml"].map((type) => previewKindOf(type, "a"))).toEqual([undefined, undefined, undefined, undefined]);
        expect(previewKindOf("application/octet-stream", "옛날.doc")).toBeUndefined();
    });
});

describe("셸과 미리 보기 프레임 사이의 메시지", () =>
{
    it("프레임의 준비됨 · 그림 · 실패만 읽고 다른 모양은 버린다", () =>
    {
        expect(readFrameMessage({ type: "drive-preview/ready" })).toEqual({ type: "drive-preview/ready" });
        expect(readFrameMessage({ type: "drive-preview/failed" })).toEqual({ type: "drive-preview/failed" });
        expect(readFrameMessage({ type: "drive-preview/show" })).toBeUndefined();
        expect(readFrameMessage("setImmediate$0.1")).toBeUndefined();
    });

    it("셸이 보내는 그리기는 방식 · 이름 · 바이트가 모두 맞을 때만 읽는다", () =>
    {
        const bytes = new ArrayBuffer(4);

        expect(readShowMessage({ type: "drive-preview/show", kind: "pdf", name: "a.pdf", bytes })).toMatchObject({ kind: "pdf", name: "a.pdf" });
        expect(readShowMessage({ type: "drive-preview/show", kind: "html", name: "a.html", bytes })).toBeUndefined();
        expect(readShowMessage({ type: "drive-preview/show", kind: "pdf", name: "a.pdf", bytes: "JVBER" })).toBeUndefined();
    });
});
