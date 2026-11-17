import { describe, expect, it } from "vitest";

import { mentionedPeople, mentionNotice } from "./mention-notice";

/**
 * 채널에서 사람을 멘션한 말의 알림(2026-11-09). 민지 · 서준 · 서준희가 채널의 사람이고, 민지가 말을 보낸다.
 */
const people = [
    { userId: "minji", name: "민지" },
    { userId: "seojun", name: "서준" },
    { userId: "seojunhee", name: "서준희" },
];

describe("채널에서 호출한 사람", () =>
{
    it("본문에서 호출한 채널 구성원마다 알림 하나를 짓고, 호출한 사람 자신과 구성원이 아닌 이름은 뺀다", () =>
    {
        expect(mentionedPeople("@서준 @민지 @모르는이 봐 주세요", people, "minji")).toEqual(["seojun"]);
    });

    it("한 메시지에서 같은 사람을 여러 번 호출해도 알림은 하나다", () =>
    {
        expect(mentionedPeople("@서준 먼저 보고, 끝나면 다시 @서준 에게", people, "minji")).toEqual(["seojun"]);
    });

    it("같은 위치에서 이름 둘이 맞으면 긴 이름이고, 메일 주소처럼 낱말 안의 @ 는 멘션한 것이 아니다", () =>
    {
        expect(mentionedPeople("@서준희 확인해 주세요", people, "minji")).toEqual(["seojunhee"]);
        expect(mentionedPeople("me@서준 에게 메일", people, "minji")).toEqual([]);
    });

    it("에이전트와 사람의 이름이 같으면 사람에게도 알린다", () =>
    {
        // ⚠ 받는 에이전트는 `routeOf` 가 따로 선택한다. 사람 쪽은 에이전트 명부를 보지 않는다
        expect(mentionedPeople("@서준 봐 줘", people, "minji")).toEqual(["seojun"]);
    });
});

describe("멘션 알림의 문구", () =>
{
    it("제목은 「{이름} 님이 #{채널}에서 호출했어요」이고 본문은 보낸 메시지이다", () =>
    {
        expect(mentionNotice({ by: "민지", channelName: "마케팅", text: "@서준 봐 주세요" })).toEqual({ title: "민지 님이 #마케팅에서 호출했어요", body: "@서준 봐 주세요" });
    });

    it("제목은 80자, 본문은 1000자 안으로 줄인다", () =>
    {
        const notice = mentionNotice({ by: "민지", channelName: "채".repeat(100), text: "말".repeat(1200) });

        expect(notice.title.length).toBeLessThanOrEqual(80);
        expect(notice.title.endsWith("…에서 호출했어요")).toBe(true);
        expect(notice.body.length).toBeLessThanOrEqual(1000);
    });
});
