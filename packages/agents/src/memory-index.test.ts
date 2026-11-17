import { describe, expect, it } from "vitest";

import { memoryHealth, memoryLinks, promptIndex, PROMPT_INDEX_LIMIT, searchMemory, type IndexedFile } from "./memory-index";
import { effectiveStatus, nextMeta, settleContest, STALE_DAYS, touchedMeta, type ContestedClaim } from "./memory-meta";

/**
 * 메모리 파일의 상태 · 프롬프트 인덱스 · 건강도 · 키워드 검색(2026-11-06, Living Brain 에서 빌린 장치). 모두 DB 의 목록을 받아 셈하는 순수 함수다.
 */
const now = new Date("2026-11-06T00:00:00.000Z");
const daysAgo = (days: number): string => new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

const contest: ContestedClaim = { id: "c1", claim: "마감은 금요일", existing: "마감은 목요일", captureId: "cap", proposal: "memory/.contested/deadline-c1.md", at: daysAgo(0) };

const file = (path: string, meta: IndexedFile["meta"] = {}, updatedAt: string = daysAgo(1)): IndexedFile => ({ path, meta: { name: path, description: "설명", ...meta }, updatedAt });

describe("메모리 파일의 상태", () =>
{
    it(`충돌이 남았으면 충돌, 적은 상태가 있으면 그것, 고정한 것은 지금, ${STALE_DAYS}일 넘게 읽히지 않았으면 낡음이다`, () =>
    {
        expect(effectiveStatus({ contested: [contest] }, daysAgo(1), now)).toBe("contested");
        expect(effectiveStatus({ status: "deprecated" }, daysAgo(1), now)).toBe("deprecated");
        expect(effectiveStatus({ pinned: true }, daysAgo(400), now)).toBe("active");
        expect(effectiveStatus({}, daysAgo(STALE_DAYS + 1), now)).toBe("stale");
        expect(effectiveStatus({ lastReferencedAt: daysAgo(2) }, daysAgo(STALE_DAYS + 1), now)).toBe("active");
        expect(effectiveStatus(undefined, daysAgo(1), now)).toBe("active");
    });

    it("새 버전을 써도 DB 의 두 칸(읽은 때 · 충돌)은 이어지고, frontmatter 의 칸은 새 버전의 것이다", () =>
    {
        const previous = { name: "옛 이름", lastReferencedAt: daysAgo(3), contested: [contest] };

        expect(nextMeta(previous, { name: "새 이름", type: "decision" })).toEqual({ name: "새 이름", type: "decision", lastReferencedAt: daysAgo(3), contested: [contest] });
        expect(nextMeta(undefined, { name: "새 이름" })).toEqual({ name: "새 이름" });
        expect(touchedMeta({ name: "말투" }, daysAgo(0))).toEqual({ name: "말투", lastReferencedAt: daysAgo(0) });
    });

    it("충돌은 사람이 선택할 때 하나씩 걷히고, 남은 것이 없으면 칸이 사라진다", () =>
    {
        const other = { ...contest, id: "c2" };

        expect(settleContest({ name: "마감", contested: [contest, other] }, "c1")).toEqual({ name: "마감", contested: [other] });
        expect(settleContest({ name: "마감", contested: [contest] }, "c1")).toEqual({ name: "마감" });
    });
});

describe("프롬프트 인덱스", () =>
{
    it("고정한 것이 맨 앞이고, 그다음 지금 · 충돌 · 낡음 턴이며, 같은 상태는 최근에 읽거나 고친 것이 먼저다", () =>
    {
        const files = [
            file("memory/old.md", {}, daysAgo(200)),
            file("memory/pinned.md", { pinned: true }, daysAgo(300)),
            file("memory/fresh.md", {}, daysAgo(1)),
            file("memory/read.md", { lastReferencedAt: daysAgo(0) }, daysAgo(30)),
            file("memory/fight.md", { contested: [contest] }),
        ];

        expect(promptIndex(files, now).shown.map((entry) => [entry.path, entry.status])).toEqual([
            ["memory/pinned.md", "active"],
            ["memory/read.md", "active"],
            ["memory/fresh.md", "active"],
            ["memory/fight.md", "contested"],
            ["memory/old.md", "stale"],
        ]);
    });

    it(`폐기 · 보관한 것은 담지 않고, ${PROMPT_INDEX_LIMIT}개를 넘는 것은 줄인 수로 센다`, () =>
    {
        const files = [...Array.from({ length: PROMPT_INDEX_LIMIT + 3 }, (_, at) => file(`memory/n${at}.md`)), file("memory/gone.md", { status: "deprecated" }), file("memory/box.md", { status: "archived" })];
        const index = promptIndex(files, now);

        expect(index.shown).toHaveLength(PROMPT_INDEX_LIMIT);
        expect(index.dropped).toBe(3);
        expect(index.hidden).toBe(2);
    });
});

describe("건강도", () =>
{
    it("다 갖춘 공간은 100점이고 제안이 없다", () =>
    {
        expect(memoryHealth({ index: "- 말투는 [[tone]]", files: [file("memory/tone.md")] }, now)).toEqual({ score: 100, files: 1, issues: [] });
    });

    it("핵심 메모리가 없고, 충돌 · 낡음 · 설명 없음 · 이어지지 않은 링크 · 가리키지 않은 파일이 있으면 깎고 그 위치를 알린다", () =>
    {
        const health = memoryHealth({
            index: "- [[tone]] · [[없는것]]",
            files: [file("memory/tone.md", { contested: [contest] }), file("memory/old.md", {}, daysAgo(200)), file("memory/bare.md", { description: "" })],
        }, now);

        expect(health.issues.map((issue) => issue.kind)).toEqual(["contested", "stale", "no_description", "broken_link", "orphan"]);
        expect(health.issues).toContainEqual({ kind: "broken_link", names: ["없는것"] });
        expect(health.issues).toContainEqual({ kind: "orphan", paths: ["memory/bare.md", "memory/old.md"] });
        expect(health.score).toBe(100 - 12 - 3 - 4 - 5 - 4);
        expect(memoryHealth({ files: [] }, now).issues).toEqual([{ kind: "no_index" }]);
    });

    it("[[이름]] 은 파일 이름이나 frontmatter 의 이름을 가리키고, 같은 이름은 한 번만 센다", () =>
    {
        expect(memoryLinks("[[tone]] 그리고 [[ 마감 ]] 또 [[tone]]")).toEqual(["tone", "마감"]);
        expect(memoryHealth({ index: "[[말투]]", files: [file("memory/tone.md", { name: "말투" })] }, now).issues).toEqual([]);
    });
});

describe("키워드 검색", () =>
{
    const documents = [
        { path: "memory/tone.md", meta: { name: "말투", description: "보고서의 말투" }, content: "보고서는 해요체로 쓴다.\n표는 쓰지 않는다." },
        { path: "memory/deadline.md", meta: { name: "마감", description: "캠페인 마감" }, content: "캠페인 마감은 금요일이다." },
        { path: "memory/gone.md", meta: { name: "옛 말투", status: "deprecated" as const }, content: "말투는 합쇼체" },
    ];

    it("이름 · 설명 · 본문에 걸린 정도로 차례를 정하고, 처음 걸린 줄을 담는다. 폐기한 것은 찾지 않는다", () =>
    {
        expect(searchMemory(documents, "말투 해요체")).toEqual([{ path: "memory/tone.md", score: 3 + 2 + 1, line: "보고서는 해요체로 쓴다." }]);
        expect(searchMemory(documents, "캠페인").map((hit) => hit.path)).toEqual(["memory/deadline.md"]);
        expect(searchMemory(documents, "   ")).toEqual([]);
        expect(searchMemory(documents, "없는말")).toEqual([]);
    });
});
