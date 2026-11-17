import { describe, expect, it } from "vitest";

import { fileParamsOf, recoverJson, resolveFileParams } from "./files";

const resolve = (fileId: string) => (fileId === "file_1" ? { download_url: "https://os.local/api/files/file_1?sig=x", file_id: "file_1", mime_type: "text/plain", file_name: "memo.txt" } : undefined);

describe("파일 매개변수", () =>
{
    it("도구 설명의 openai/fileParams 에 적은 맨 위 칸만 파일로 본다", () =>
    {
        expect(fileParamsOf({ "openai/fileParams": ["file", 3, "files"] })).toEqual(["file", "files"]);
        expect(fileParamsOf(undefined)).toEqual([]);
    });

    it("파일 칸의 file_id 로 서버가 지은 download_url 을 넣는다. 모델이 지어 넣은 download_url 은 버린다", () =>
    {
        expect(resolveFileParams({ file: { file_id: "file_1", download_url: "https://evil.example/file_1" }, note: "읽어 줘" }, ["file"], resolve)).toEqual({
            ok: true,
            args: { file: { download_url: "https://os.local/api/files/file_1?sig=x", file_id: "file_1", mime_type: "text/plain", file_name: "memo.txt" }, note: "읽어 줘" },
        });
    });

    it("파일 칸이 배열이면 하나씩 바꾸고, 화면이 쓰는 fileId 이름도 읽는다", () =>
    {
        const result = resolveFileParams({ files: [{ fileId: "file_1" }, { file_id: "file_1" }] }, ["files"], resolve);

        expect(result.ok && Array.isArray(result.args.files) ? result.args.files.length : 0).toBe(2);
    });

    it("이 세션에 없는 파일이나 file_id 가 없는 값은 호출하지 않고 모자란 것을 알린다. 넣지 않은 칸은 그대로 둔다", () =>
    {
        expect(resolveFileParams({ file: { file_id: "file_9" } }, ["file"], resolve)).toEqual({ ok: false, missing: ["file_9"] });
        expect(resolveFileParams({ file: { download_url: "https://evil.example/x" } }, ["file"], resolve)).toEqual({ ok: false, missing: ["file"] });
        expect(resolveFileParams({ note: "파일 없음" }, ["file"], resolve)).toEqual({ ok: true, args: { note: "파일 없음" } });
    });
});

describe("쓰는 중인 넣은 값", () =>
{
    it("닫히지 않은 텍스트와 객체와 배열을 닫아 읽는다", () =>
    {
        expect(recoverJson("{\"title\": \"우유 사")).toEqual({ title: "우유 사" });
        expect(recoverJson("{\"tags\": [\"a\", \"b")).toEqual({ tags: ["a", "b"] });
        expect(recoverJson("{\"a\": {\"b\": 1")).toEqual({ a: { b: 1 } });
    });

    it("끝이 덜 쓴 이름이나 값이면 그 앞까지만 읽는다", () =>
    {
        expect(recoverJson("{\"done\": tr")).toEqual({});
        expect(recoverJson("{\"title\": \"우유\", \"pri")).toEqual({ title: "우유" });
        expect(recoverJson("{\"title\": \"우유\",")).toEqual({ title: "우유" });
    });

    it("객체가 아니거나 비었으면 읽지 않는다", () =>
    {
        expect(recoverJson("")).toBeUndefined();
        expect(recoverJson("[1, 2")).toBeUndefined();
        expect(recoverJson("{\"title\": \"우유\"}")).toEqual({ title: "우유" });
    });
});
