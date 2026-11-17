import { describe, expect, it } from "vitest";

import { applyFormat, applyMention, coordinatorRole, dayLabel, doneLabel, inlineOf, mentionQuery, mentionSuggestions, reactionOf, reactionsOf, segmentsOf, threadFooter, withDays } from "./channel";

/** 이 셸의 시간대로 그 날 정오. 시간대가 달라도 같은 날로 읽힌다 */
const noon = (year: number, month: number, day: number): string => new Date(year, month - 1, day, 12).toISOString();

const NOW = Date.parse(noon(2026, 11, 5));

describe("날짜 알약", () =>
{
    it("오늘과 어제는 그 말로, 그 밖의 날은 「10월 23일 금요일」로 적는다", () =>
    {
        expect(dayLabel(noon(2026, 11, 5), NOW)).toBe("오늘");
        expect(dayLabel(noon(2026, 11, 4), NOW)).toBe("어제");
        expect(dayLabel(noon(2026, 10, 23), NOW)).toBe("10월 23일 금요일");
    });

    it("해가 다르면 해를 앞에 붙인다", () =>
    {
        expect(dayLabel(noon(2025, 12, 31), NOW)).toBe("2025년 12월 31일 수요일");
    });

    it("코디네이터는 채널의 역할 이름으로 호출한다. 팀 채널은 「팀 코디네이터」, 프로젝트 채널은 「코디네이터」이고 채널 세션으로 가는 버튼도 그 이름이다", () =>
    {
        expect([coordinatorRole("team"), coordinatorRole("project")]).toEqual(["팀 코디네이터", "코디네이터"]);
    });

    it("끝난 스레드의 한 줄은 「완료 · 끝낸 이 · 결과」이고, 사람이 완료하기를 눌러 결과가 없으면 끝낸 이까지다. 끝낸 이가 사람이면 「{이름} 님」이다(10c-5)", () =>
    {
        expect(doneLabel({ type: "instance", by: "카피", result: "카피 세 줄을\n정리했어요" })).toBe("완료 · 카피 · 카피 세 줄을 정리했어요");
        expect(doneLabel({ type: "user", by: "주환", result: "" })).toBe("완료 · 주환 님");
    });

    it("날이 바뀌는 곳마다 알약을 하나씩 넣고, 같은 날의 항목 사이에는 넣지 않는다", () =>
    {
        const items = [{ at: noon(2026, 10, 23) }, { at: noon(2026, 10, 23) }, { at: noon(2026, 11, 5) }];

        expect(withDays(items, NOW).map((row) => (row.kind === "day" ? row.label : "·"))).toEqual(["10월 23일 금요일", "·", "·", "오늘", "·"]);
    });
});

describe("서식 줄", () =>
{
    it("선택한 텍스트를 굵게 · 기울임 · 취소선 · 코드 표시로 감싸고 선택 위치를 따라간다", () =>
    {
        expect(applyFormat("안녕 세상", 3, 5, "bold")).toEqual({ value: "안녕 **세상**", start: 5, end: 7 });
        expect(applyFormat("ab", 0, 2, "italic").value).toBe("_ab_");
        expect(applyFormat("ab", 0, 2, "strike").value).toBe("~~ab~~");
        expect(applyFormat("ab", 0, 2, "code").value).toBe("`ab`");
    });

    it("선택한 텍스트가 없으면 표시만 넣고 그 사이에 커서를 둔다", () =>
    {
        expect(applyFormat("ab", 1, 1, "bold")).toEqual({ value: "a****b", start: 3, end: 3 });
    });

    it("링크는 선택한 텍스트를 [글](주소) 로 만들고 주소 부분을 선택한다", () =>
    {
        const edited = applyFormat("문서 보기", 0, 5, "link");

        expect(edited.value).toBe("[문서 보기](https://)");
        expect(edited.value.slice(edited.start, edited.end)).toBe("https://");
    });

    it("목록과 인용은 선택한 줄마다 앞에 붙이고, 번호 목록은 1 부터 센다", () =>
    {
        expect(applyFormat("하나\n둘", 0, 4, "bullet").value).toBe("- 하나\n- 둘");
        expect(applyFormat("하나\n둘", 0, 4, "number").value).toBe("1. 하나\n2. 둘");
        expect(applyFormat("머리\n인용", 4, 4, "quote").value).toBe("머리\n> 인용");
    });
});

describe("메시지의 멘션과 반응", () =>
{
    it("구성원을 멘션한 부분만 멘션 조각이 되고, 모르는 이름은 텍스트로 남는다", () =>
    {
        expect(segmentsOf("@리서처 와 @모르는이 그리고 @카피 라이터", ["리서처", "카피 라이터"])).toEqual([
            { kind: "mention", name: "리서처" },
            { kind: "text", text: " 와 @모르는이 그리고 " },
            { kind: "mention", name: "카피 라이터" },
        ]);
    });

    it("스레드의 상태를 답하는 에이전트의 반응 하나로 옮긴다", () =>
    {
        expect([reactionOf("running"), reactionOf("waiting"), reactionOf("finished"), reactionOf("failed")].map((reaction) => reaction.emoji)).toEqual(["👀", "✋", "✅", "⚠️"]);
    });
});

describe("메시지 텍스트의 서식", () =>
{
    it("서식 줄이 적은 굵게 · 기울임 · 취소선 · 코드 · 링크를 읽고, 그 밖은 텍스트로 둔다", () =>
    {
        expect(inlineOf("**굵게** 와 _기울임_ 과 ~~지움~~ 과 `코드` 그리고 [문서](https://example.com)")).toEqual([
            { kind: "bold", text: "굵게" },
            { kind: "text", text: " 와 " },
            { kind: "italic", text: "기울임" },
            { kind: "text", text: " 과 " },
            { kind: "strike", text: "지움" },
            { kind: "text", text: " 과 " },
            { kind: "code", text: "코드" },
            { kind: "text", text: " 그리고 " },
            { kind: "link", text: "문서", href: "https://example.com" },
        ]);
    });

    it("낱말 안의 밑줄과 http 가 아닌 링크는 텍스트로 남는다", () =>
    {
        expect(inlineOf("snake_case_name 과 [나쁜](javascript:alert)")).toEqual([{ kind: "text", text: "snake_case_name 과 [나쁜](javascript:alert)" }]);
    });
});

describe("메시지 아래 스레드 줄", () =>
{
    const line = (name: string, status: "running" | "waiting" | "finished" | "failed", said: number, updatedAt: string) => ({ name, status, said, updatedAt });

    it("세션이 없으면 스레드 줄이 서지 않는다", () =>
    {
        expect(threadFooter([])).toBeUndefined();
    });

    it("본문의 메시지는 빼고, 사람의 답과 끝난 턴의 에이전트 답을 함께 센다", () =>
    {
        expect(threadFooter([line("작가", "waiting", 1, "2026-11-05T01:00:00.000Z")])).toMatchObject({ replies: 0, live: true });
        expect(threadFooter([line("작가", "finished", 1, "2026-11-05T01:00:00.000Z")])).toMatchObject({ replies: 1, live: false });
        expect(threadFooter([line("작가", "finished", 2, "2026-11-05T01:00:00.000Z"), line("리서처", "running", 1, "2026-11-05T02:00:00.000Z")])).toEqual({
            replies: 4,
            names: ["작가", "리서처"],
            live: true,
            lastAt: "2026-11-05T02:00:00.000Z",
        });
    });

    it("같은 반응은 하나로 모아 센다", () =>
    {
        expect(reactionsOf([{ status: "finished" }, { status: "running" }, { status: "finished" }]).map((reaction) => [reaction.emoji, reaction.count])).toEqual([["✅", 2], ["👀", 1]]);
    });
});

describe("입력칸의 멘션", () =>
{
    const candidates = [
        { kind: "agent", id: "a1", name: "수석 리서처", inChannel: true },
        { kind: "agent", id: "a2", name: "리서처", inChannel: true },
        { kind: "person", id: "u1", name: "민지", inChannel: true },
        { kind: "agent", id: "a3", name: "리서치봇", inChannel: false },
    ] as const;

    it("커서 앞이 @ 로 시작하는 텍스트면 그 위치와 적은 텍스트를 돌려주고, 이름의 띄어쓰기에서 끊지 않는다", () =>
    {
        expect(mentionQuery("안녕 @리서", 6)).toEqual({ start: 3, query: "리서" });
        expect(mentionQuery("@리서치 리", 6)).toEqual({ start: 0, query: "리서치 리" });
    });

    it("메일 주소처럼 낱말 안의 @ 와 줄이 바뀐 뒤는 멘션이 아니다", () =>
    {
        expect(mentionQuery("me@example", 10)).toBeUndefined();
        expect(mentionQuery("@리서\n다음", 6)).toBeUndefined();
        expect(mentionQuery("멘션 없음", 5)).toBeUndefined();
    });

    it("선택한 이름으로 멘션을 채우고 뒤에 빈칸 하나를 둔다", () =>
    {
        expect(applyMention("안녕 @리서 뒤", 3, 6, "리서처")).toEqual({ value: "안녕 @리서처  뒤", start: 8, end: 8 });
    });

    it("@ 만 치면 후보를 모두 세운다", () =>
    {
        expect(mentionSuggestions("", candidates)).toEqual(candidates);
    });

    it("적은 텍스트로 시작하는 이름을 앞에, 든 이름을 뒤에 두되 에이전트 · 사람 · 채널에 없는 에이전트의 차례는 지킨다", () =>
    {
        expect(mentionSuggestions("리서", candidates).map((candidate) => candidate.name)).toEqual(["리서처", "수석 리서처", "리서치봇"]);
        expect(mentionSuggestions("없는", candidates)).toEqual([]);
    });
});
