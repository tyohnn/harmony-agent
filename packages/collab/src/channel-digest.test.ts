import { describe, expect, it } from "vitest";

import { appendDigestLine, digestLine, threadHref, type DigestLine } from "./channel-digest";
import { DIGEST_TOKEN_LIMIT } from "./channel-memory";

/**
 * 그날 일지의 한 줄(10c-4). 스레드의 차례가 끝나면 커널이 모델을 부르지 않고 때 · 스레드로 가는 링크를 단 제목 · 에이전트 · 쓴 파일 한 줄만
 * 덧붙인다. 스레드의 상세는 장부의 메시지가 원본이라 따로 쓰지 않는다.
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

    it("한 줄은 때 · 스레드로 가는 링크를 단 제목 · 에이전트 · 그 차례에 드라이브에 쓴 파일이다", () =>
    {
        expect(digestLine(line(), "Asia/Seoul")).toBe("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피 · 파일: drafts/카피.md(판 2)");
    });

    it("파일이 없으면 파일 칸을 적지 않고, 다른 공간에 쓴 파일은 그 공간을 함께 적으며, 실패한 차례는 실패라고 적는다", () =>
    {
        expect(digestLine(line({ files: [] }), "Asia/Seoul")).toBe("- 14:32 [가을 카피 초안](/teams/t1?thread=m1) · 카피");
        expect(digestLine(line({ files: [{ space: "project:p1", path: "brief.md", version: 1 }] }), "Asia/Seoul")).toContain("파일: brief.md(project:p1, 판 1)");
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

    it("스레드로 가는 링크는 팀 채널과 프로젝트 채널의 주소에 그 스레드의 뿌리 메시지를 붙인다", () =>
    {
        expect(threadHref({ kind: "team", teamId: "t1" }, "m1")).toBe("/teams/t1?thread=m1");
        expect(threadHref({ kind: "project", projectId: "p 1" }, "m/2")).toBe("/projects/p%201?thread=m%2F2");
    });

    it("일지가 없는 날은 머리를 세우고 한 줄을 더하며, 있는 날은 끝에 이어 붙인다", () =>
    {
        const first = appendDigestLine(undefined, "- 14:32 첫째", "2026-11-05");
        const second = first.kind === "full" ? first : appendDigestLine(first.content, "- 15:00 둘째", "2026-11-05");

        expect(first).toEqual({ kind: "appended", content: "# 2026-11-05 채널 일지\n\n스레드가 끝날 때마다 한 줄씩 더해요.\n\n- 14:32 첫째\n", added: "- 14:32 첫째" });
        expect(second.kind === "full" ? "" : second.content).toMatch(/- 14:32 첫째\n- 15:00 둘째\n$/);
    });

    it("하루 상한을 넘으면 더하지 않는다", () =>
    {
        expect(appendDigestLine("가".repeat(DIGEST_TOKEN_LIMIT), "- 14:32 넘침", "2026-11-05")).toEqual({ kind: "full" });
    });
});
