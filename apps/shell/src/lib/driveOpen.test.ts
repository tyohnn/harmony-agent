import { describe, expect, it } from "vitest";

import { listedOpened, openedFrom, withOpened } from "./driveOpen";
import { paramsOf } from "./urlState";

/**
 * 파일 칸에서 연 파일은 주소에 둔다. 서버가 그 주소로 파일을 읽고, 뒤로 가기가 연 파일을 되살린다.
 */
describe("연 파일의 주소", () =>
{
    it("경로가 없으면 연 파일이 없다", () =>
    {
        expect(openedFrom(new URLSearchParams("thread=1"))).toBeUndefined();
        expect(openedFrom(new URLSearchParams("file="))).toBeUndefined();
    });

    it("경로 · 주인 공간 · 버전 번호를 읽는다", () =>
    {
        expect(openedFrom(new URLSearchParams("file=docs%2Fa.md&from=team%3At1&version=3"))).toEqual({ path: "docs/a.md", from: "team:t1", version: 3 });
    });

    it("버전 번호가 1 이상의 정수가 아니면 지금 버전이다", () =>
    {
        expect(openedFrom(new URLSearchParams("file=a.md&version=0"))).toEqual({ path: "a.md" });
        expect(openedFrom(new URLSearchParams("file=a.md&version=1.5"))).toEqual({ path: "a.md" });
        expect(openedFrom(new URLSearchParams("file=a.md&version=x"))).toEqual({ path: "a.md" });
    });

    it("서버의 searchParams 도 같은 모양으로 읽고, 값이 여럿이면 처음 것이다", () =>
    {
        expect(openedFrom(paramsOf({ file: ["a.md", "b.md"], version: "2" }))).toEqual({ path: "a.md", version: 2 });
    });

    it("파일을 열면 다른 값은 두고 연 파일만 바꾼다", () =>
    {
        expect(withOpened("?thread=9&file=old.md&version=2", { path: "새 파일.md" })).toBe("?thread=9&file=%EC%83%88+%ED%8C%8C%EC%9D%BC.md");
    });

    it("파일을 닫으면 연 파일의 값만 빼고, 남은 것이 없으면 빈 문자열이다", () =>
    {
        expect(withOpened("?file=a.md&from=org&version=2", undefined)).toBe("");
        expect(withOpened("thread=9&file=a.md", undefined)).toBe("?thread=9");
    });
});

describe("공유받은 파일을 주소로 열기", () =>
{
    const entries = [{ path: "a.md" }, { path: "notes.md", shared: { space: "project:B" } }];

    it("이 공간의 파일은 그대로 연다", () =>
    {
        expect(listedOpened({ path: "a.md" }, entries)).toEqual({ path: "a.md" });
    });

    it("목록에 그 주인 공간 · 경로의 공유받은 줄이 있으면 주인 공간으로 연다", () =>
    {
        expect(listedOpened({ path: "notes.md", from: "project:B" }, entries)).toEqual({ path: "notes.md", from: "project:B" });
    });

    it("공유받은 줄이 없는 주인 공간을 주소에 실으면 열지 않는다", () =>
    {
        expect(listedOpened({ path: "notes.md", from: "project:C" }, entries)).toBeUndefined();
        expect(listedOpened({ path: "a.md", from: "project:B" }, entries)).toBeUndefined();
    });
});
