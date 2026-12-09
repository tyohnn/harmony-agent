import { describe, expect, it } from "vitest";

import { digestLine, sessionHref, threadHref, type DigestLine } from "./channel-digest";

/**
 * 그날 일지의 한 줄(10c-4). 스레드의 턴이 끝나면 커널이 모델을 호출하지 않고 때 · 스레드로 가는 링크를 단 제목 · 에이전트 · 쓴 파일 한 줄만
 * 덧붙인다. 스레드의 상세는 DB 의 메시지가 원본이라 따로 쓰지 않는다.
 */
describe("그날 일지의 한 줄(10c-4)", () =>
{
    const line = (extra: Partial<DigestLine> = {}): DigestLine => ({
        at: new Date("2026-11-05T05:32:00.000Z"),
        channel: "team:t1",
        title: "가을 카피 초안",
        agent: "카피",
        href: "/teams/t1?thread=m1",
        files: [{ space: "team:t1", path: "drafts/카피.md", version: 2 }],
        failed: false,
        ...extra,
    });

    it("한 줄은 때 · 스레드로 가는 링크를 단 제목 · 에이전트 · 그 턴에 드라이브에 쓴 파일이다", () =>
    {
        expect(digestLine(line(), "Asia/Seoul")).toBe("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피 · 파일: drafts/카피.md(버전 2)");
    });

    it("파일이 없으면 파일 칸을 적지 않고, 다른 공간에 쓴 파일은 그 공간을 함께 적으며, 실패한 턴은 실패라고 적는다", () =>
    {
        expect(digestLine(line({ files: [] }), "Asia/Seoul")).toBe("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피");
        expect(digestLine(line({ files: [{ space: "project:p1", path: "brief.md", version: 1 }] }), "Asia/Seoul")).toContain("파일: brief.md(project:p1, 버전 1)");
        expect(digestLine(line({ failed: true, files: [] }), "Asia/Seoul")).toBe("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피 · 실패");
    });

    it("스레드를 끝내며 남긴 결과가 있으면 끝낸 이 뒤에 한 줄로 적고, 비었으면 적지 않는다(10c-5)", () =>
    {
        expect(digestLine(line({ result: "카피 세 줄을\n정리했어요", files: [] }), "Asia/Seoul")).toBe("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피 · 결과: 카피 세 줄을 정리했어요");
        expect(digestLine(line({ result: " ", files: [] }), "Asia/Seoul")).toBe("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피");
    });

    it("제목의 대괄호는 링크를 깨지 않게 소괄호로 바꾼다", () =>
    {
        expect(digestLine(line({ title: "[급함] 카피", files: [] }), "Asia/Seoul")).toBe("- 14:32 [(급함) 카피](/teams/t1?thread=m1) · 카피");
    });

    it("스레드로 가는 링크는 프로젝트 채널의 주소에 그 스레드의 뿌리 메시지를 붙인다", () =>
    {
        expect(threadHref({ kind: "project", projectId: "p 1" }, "m/2")).toBe("/projects/p%201?thread=m%2F2");
    });

    it("세션으로 가는 링크는 프로젝트의 주소에 그 세션을 붙인다 — 뿌리 메시지 없이 연 세션도 「세션」 탭이 연다", () =>
    {
        expect(sessionHref({ kind: "project", projectId: "p 1" }, "s/2")).toBe("/projects/p%201?session=s%2F2");
    });
});
