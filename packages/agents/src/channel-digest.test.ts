import { describe, expect, it } from "vitest";

import type { ThreadLine } from "./channel-briefing";
import { appendDigest, appendDigestLine, digestEntry, digestLine, threadDocument, threadHref, type DigestLine, type FinishedTurn } from "./channel-digest";
import { DIGEST_TOKEN_LIMIT, roughTokens, THREAD_FILE_TOKEN_LIMIT } from "./channel-memory";

/**
 * 스레드의 차례가 끝날 때 커널이 쓰는 두 층. 그날 일지에 덧붙이는 몇 줄(받은 일 · 결과 · 파일 · 스레드 파일)과 스레드 하나의 상세.
 */
const turn = (extra: Partial<FinishedTurn> = {}): FinishedTurn => ({
    at: new Date("2026-11-05T05:32:00.000Z"),
    agent: "카피",
    title: "가을 카피 초안",
    asked: "가을 캠페인 카피를 세 줄로 써 줘",
    result: "카피 세 줄을 drafts/카피.md 에 썼어요.\n첫 줄은 「가을엔 산책」이에요.",
    failed: false,
    files: [{ space: "project:p1", path: "drafts/카피.md", version: 2 }],
    threadPath: ".channel/스레드/2026-11-05-가을-카피-초안.md",
    ...extra,
});

describe("그날 일지", () =>
{
    it("차례 하나는 시각 · 에이전트 · 제목의 머리와 받은 일 · 결과 · 쓴 파일 · 스레드 파일의 줄이다", () =>
    {
        expect(digestEntry(turn(), "Asia/Seoul")).toBe([
            "## 14:32 카피 · 가을 카피 초안",
            "- 받은 일: 가을 캠페인 카피를 세 줄로 써 줘",
            "- 결과: 카피 세 줄을 drafts/카피.md 에 썼어요. 첫 줄은 「가을엔 산책」이에요.",
            "- 파일: drafts/카피.md(판 2)",
            "- 스레드: .channel/스레드/2026-11-05-가을-카피-초안.md",
        ].join("\n"));
    });

    it("실패한 차례는 결과 대신 실패로 적고, 파일이 없으면 파일 줄을 두지 않는다", () =>
    {
        const entry = digestEntry(turn({ failed: true, result: "녹취가 없어요.", files: [] }), "Asia/Seoul");

        expect(entry).toContain("- 실패: 녹취가 없어요.");
        expect(entry).not.toContain("- 파일:");
    });

    it("파일이 없는 날은 머리를 세우고 차례를 더하며, 있는 날은 뒤에 이어 붙인다", () =>
    {
        const first = appendDigest(undefined, turn(), "2026-11-05", "Asia/Seoul");
        const second = first.kind === "full" ? first : appendDigest(first.content, turn({ agent: "조사", title: "시장 조사" }), "2026-11-05", "Asia/Seoul");

        expect(first).toMatchObject({ kind: "appended", added: digestEntry(turn(), "Asia/Seoul") });
        expect(first.kind === "full" ? "" : first.content).toMatch(/^# 2026-11-05 채널 일지\n/);
        expect(second.kind === "full" ? "" : second.content.indexOf("## 14:32 조사 · 시장 조사")).toBeGreaterThan(second.kind === "full" ? 0 : second.content.indexOf("## 14:32 카피"));
    });

    it("하루 상한을 넘으면 차례마다 한 줄의 색인만 더하고, 그마저 넘으면 더하지 않는다", () =>
    {
        const crowded = `# 2026-11-05 채널 일지\n${"가".repeat(Math.floor((DIGEST_TOKEN_LIMIT - 140) / 1.5))}`;
        const indexed = appendDigest(crowded, turn(), "2026-11-05", "Asia/Seoul");

        expect(indexed).toMatchObject({ kind: "indexed", added: "- 14:32 카피 · 가을 카피 초안 → .channel/스레드/2026-11-05-가을-카피-초안.md" });
        expect(roughTokens(indexed.kind === "full" ? "" : indexed.content)).toBeLessThanOrEqual(DIGEST_TOKEN_LIMIT);
        expect(appendDigest(`${"가".repeat(DIGEST_TOKEN_LIMIT)}`, turn(), "2026-11-05", "Asia/Seoul")).toEqual({ kind: "full" });
    });
});

describe("스레드 파일", () =>
{
    const root: ThreadLine = { at: "2026-11-05T05:30:00.000Z", who: "팀장", role: "root", text: "@카피 가을 카피 초안" };
    const lines: ReadonlyArray<ThreadLine> = [
        { at: "2026-11-05T05:30:01.000Z", who: "팀장", role: "coordinator", text: "가을 캠페인 카피를 세 줄로 써 줘", sessionId: "s1" },
        { at: "2026-11-05T05:32:00.000Z", who: "카피", role: "agent", text: "카피 세 줄을 썼어요.", sessionId: "s1" },
    ];

    it("제목 · 채널 · 시작 · 스레드 번호 · 쓴 파일의 머리와 처음 말, 그리고 차례마다 시각과 말한 이의 단락이다", () =>
    {
        const doc = threadDocument({ title: "가을 카피 초안", channel: { key: "team:t1", name: "마케팅" }, messageId: "m1", root, lines, files: [{ space: "team:t1", path: "drafts/카피.md", version: 1 }], timezone: "Asia/Seoul" });

        expect(doc).toContain("# 가을 카피 초안\n\n- 채널: 마케팅(team:t1)\n- 시작: 2026-11-05 14:30 · 팀장\n- 스레드: m1\n- 파일: drafts/카피.md(판 1)");
        expect(doc).toContain("## 처음 말\n\n@카피 가을 카피 초안");
        expect(doc).toContain("### 11-05 14:30 팀장(위임장)\n\n가을 캠페인 카피를 세 줄로 써 줘");
        expect(doc).toContain("### 11-05 14:32 카피\n\n카피 세 줄을 썼어요.");
    });

    it("상한을 넘으면 앞의 두 말과 최근 말을 두고 가운데를 빼 그 수를 적는다", () =>
    {
        const many: ReadonlyArray<ThreadLine> = Array.from({ length: 40 }, (_, index) => ({ at: new Date(Date.parse(root.at) + index * 1000).toISOString(), who: "카피", role: "agent", text: `${index}번 ${"가".repeat(1_000)}`, sessionId: "s1" }));
        const doc = threadDocument({ title: "긴 스레드", channel: { key: "team:t1", name: "마케팅" }, messageId: "m1", root, lines: many, files: [], timezone: "Asia/Seoul" });

        expect(roughTokens(doc)).toBeLessThanOrEqual(THREAD_FILE_TOKEN_LIMIT + 50);
        expect(doc).toContain("0번 ");
        expect(doc).toContain("39번 ");
        expect(doc).toMatch(/…\(가운데 말 \d+개는 줄였어요/);
    });
});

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

        expect(first).toEqual({ kind: "appended", content: "# 2026-11-05 채널 일지\n\n스레드의 차례가 끝날 때마다 한 줄씩 더해요. 하루 끝에 코디네이터가 읽고 요약을 고쳐요.\n\n- 14:32 첫째\n", added: "- 14:32 첫째" });
        expect(second.kind === "full" ? "" : second.content).toMatch(/- 14:32 첫째\n- 15:00 둘째\n$/);
    });

    it("하루 상한을 넘으면 더하지 않는다", () =>
    {
        expect(appendDigestLine("가".repeat(DIGEST_TOKEN_LIMIT), "- 14:32 넘침", "2026-11-05")).toEqual({ kind: "full" });
    });
});
