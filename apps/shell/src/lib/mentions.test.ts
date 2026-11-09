import { describe, expect, it } from "vitest";

import { addMention, mentionMatches, mentionQuery, withoutQuery, type MentionCandidate } from "./mentions";

const brief: MentionCandidate = { kind: "file", space: "team:t1", path: "brief.md", label: "brief.md", detail: "마케팅 · brief.md" };
const channel: MentionCandidate = { kind: "channel", channel: "team:t1", label: "마케팅", detail: "팀 채널" };
const app: MentionCandidate = { kind: "app", appId: "todo", label: "할 일 카드", detail: "앱" };
const all = [brief, channel, app];

describe("멘션", () =>
{
    it("글 끝의 @ 뒤의 글로 파일 · 채널 · 앱을 거른다. 이름이 그 글로 시작하는 것이 앞이다", () =>
    {
        expect(mentionQuery("이거 봐 줘")).toBeUndefined();
        expect(mentionQuery("메일 a@b")).toBeUndefined();
        expect(mentionQuery("이거 @")).toBe("");
        expect(mentionMatches("이거 @", all, [])).toEqual(all);
        expect(mentionMatches("@마케", all, [])).toEqual([channel, brief]);
        expect(mentionMatches("@할", all, [])).toEqual([app]);
    });

    it("고른 것은 설명을 떼고 한 번만 더하며, 목록에서 빠지고, 글 끝의 @낱말은 걷는다", () =>
    {
        const picked = addMention([], brief);

        expect(picked).toEqual([{ kind: "file", space: "team:t1", path: "brief.md", label: "brief.md" }]);
        expect(addMention(picked, brief)).toBe(picked);
        expect(mentionMatches("@", all, picked)).toEqual([channel, app]);
        expect(withoutQuery("이거 @bri")).toBe("이거 ");
        expect(withoutQuery("@bri")).toBe("");
    });
});
