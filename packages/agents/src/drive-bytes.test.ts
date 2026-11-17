import { describe, expect, it } from "vitest";

import { byteStoreContract } from "./contract-bytes";
import { DRIVE_FILE_LIMIT, driveObjectKey, inlineSafe, isTextMedia, mediaTypeOf, memoryBytes, plainMediaType, skillObjectKey, validMediaType, validObjectKey } from "./drive-bytes";

const FILE = "00000000-0000-4000-8000-0000000000f1";

describe("바이트 저장소의 계약(메모리)", () =>
{
    byteStoreContract(async () => memoryBytes());
});

describe("객체 키", () =>
{
    it("키는 조직 · 공간 · 파일 번호 · 버전 번호로 지어, 같은 파일의 버전마다 다르고 경로(한글)가 키에 들어가지 않는다", () =>
    {
        const key = driveObjectKey({ tenantId: "t-1", spaceId: "s-1", fileId: FILE, versionId: "v-1" });

        expect(key).toBe(`drive/t-1/s-1/${FILE}/v-1`);
        expect(validObjectKey(key)).toBe(true);
        expect(driveObjectKey({ tenantId: "t-1", spaceId: "s-1", fileId: FILE, versionId: "v-2" })).not.toBe(key);
    });

    it("드라이브 키의 모양이 아니면 받지 않는다: 다른 접두사 · 빈 조각 · 나가는 조각 · 경로 · 한글 · 조각 수가 다른 키", () =>
    {
        for (const key of ["", "drive", `other/t/s/${FILE}/v`, `drive/t//${FILE}/v`, `drive/../s/${FILE}/v`, "drive/t/s/브리프.md/v", "drive/t/s/briefs.md/v", `drive/t/s/${FILE}/v/x`, `drive/t/s/${FILE}`])
        {
            expect(validObjectKey(key)).toBe(false);
        }
    });

    it("스킬 파일의 키는 조직과 sha256 이고, 해시 모양이 아니거나 조각 수가 다르면 받지 않는다", () =>
    {
        const sha = "a".repeat(64);

        expect(validObjectKey(skillObjectKey("t-1", sha))).toBe(true);

        for (const key of [`skills/t-1/${"A".repeat(64)}`, "skills/t-1/abc", `skills/../${sha}`, `skills/t-1/${sha}/x`, `skills/${sha}`])
        {
            expect(validObjectKey(key)).toBe(false);
        }
    });
});

describe("미디어 형식", () =>
{
    it("경로의 확장자로 형식을 선택하고, 모르는 확장자는 텍스트로 쓴 파일이면 text/plain, 올린 파일이면 넘겨준 기본값이다", () =>
    {
        expect(mediaTypeOf("briefs/가을.md")).toBe("text/markdown");
        expect(mediaTypeOf("그림/표지.PNG")).toBe("image/png");
        expect(mediaTypeOf("보고서.pdf")).toBe("application/pdf");
        expect(mediaTypeOf("Makefile")).toBe("text/plain");
        expect(mediaTypeOf("data.bin", "application/octet-stream")).toBe("application/octet-stream");
    });

    it("링크 파일(.link)의 형식은 링크의 형식 하나이고 텍스트로 넘긴다", () =>
    {
        expect(mediaTypeOf("자료/분기 계획.link")).toBe("application/vnd.os-playground.link+json");
        expect(mediaTypeOf("자료/분기 계획.link", "application/octet-stream")).toBe("application/vnd.os-playground.link+json");
        expect(isTextMedia("application/vnd.os-playground.link+json")).toBe(true);
    });

    it("텍스트로 넘길 수 있는 형식은 text/* 와 JSON · YAML · XML 계열이고, SVG 와 그림 · PDF 는 아니다", () =>
    {
        expect(["text/markdown", "text/csv", "application/json", "application/ld+json", "application/yaml"].every(isTextMedia)).toBe(true);
        expect(["image/svg+xml", "image/png", "application/pdf", "application/octet-stream"].some(isTextMedia)).toBe(false);
    });

    it("셸이 그대로 보여 주는 형식은 스크립트를 품지 못하는 그림뿐이다. SVG · HTML · PDF 는 다운로드하기로 준다", () =>
    {
        expect(inlineSafe("image/png")).toBe(true);
        expect(["image/svg+xml", "text/html", "application/pdf"].some(inlineSafe)).toBe(false);
    });

    it("Content-Type 의 매개변수를 떼고 소문자로 바꿔 비교한다. 모양이 아닌 형식은 받지 않는다", () =>
    {
        expect(plainMediaType("Text/Markdown; charset=utf-8")).toBe("text/markdown");
        expect(validMediaType("image/png")).toBe(true);
        expect(["", "image", "image/png; x=1", "../png", "a/b c"].some(validMediaType)).toBe(false);
    });

    it("파일 하나의 상한은 4MB 다", () =>
    {
        expect(DRIVE_FILE_LIMIT).toBe(4 * 1024 * 1024);
    });
});
