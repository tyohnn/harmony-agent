import { describe, expect, it } from "vitest";

import { menuRows, withToggle, type ChannelToggles, type Toggles } from "./toggles";

/**
 * 입력칸 「+」 메뉴의 「커넥터 ▸」 · 「스킬 ▸」 줄(2026-11-11). 창구가 준 후보와 켜짐을 메뉴의 줄로 옮긴다.
 */
const toggles: Toggles = {
    instanceId: "harmony",
    apps: [
        { kind: "app", id: "slack", name: "슬랙", on: true },
        { kind: "app", id: "vault", name: "금고", on: true, needsConnect: true },
        { kind: "app", id: "notion", name: "Notion", on: false },
    ],
    skills: [
        { kind: "skill", id: "todo:triage", name: "triage", on: true },
        { kind: "skill", id: "org:회의록", name: "회의록", on: false },
    ],
};

describe("「+」 메뉴의 커넥터 · 스킬 줄", () =>
{
    it("줄은 이름 차례(한국어 차례라 한글이 먼저)로 서고, 연결이 필요한 앱은 스위치 대신 「연결 필요」로 선다", () =>
    {
        expect(menuRows(toggles.apps)).toEqual([
            { kind: "app", id: "vault", name: "금고", state: "connect", locked: false },
            { kind: "app", id: "slack", name: "슬랙", state: "on", locked: false },
            { kind: "app", id: "notion", name: "Notion", state: "off", locked: false },
        ]);
        expect(menuRows(toggles.skills).map((row) => [row.name, row.state])).toEqual([["회의록", "off"], ["triage", "on"]]);
    });

    it("스위치를 누르면 그 줄 하나만 바뀌고, 연결이 필요한 줄은 바뀌지 않는다", () =>
    {
        const flipped = withToggle(toggles, { kind: "app", id: "notion" }, true);

        expect(flipped.apps.find((row) => row.id === "notion")?.on).toBe(true);
        expect(flipped.apps.find((row) => row.id === "slack")?.on).toBe(true);
        expect(flipped.skills).toBe(toggles.skills);
        expect(withToggle(toggles, { kind: "app", id: "vault" }, false)).toBe(toggles);
        expect(withToggle(toggles, { kind: "skill", id: "org:회의록" }, true).skills.find((row) => row.id === "org:회의록")?.on).toBe(true);
    });

    it("채널의 설정을 고칠 수 없는 사람에게는 줄이 켜짐 · 꺼짐 그대로 읽기 전용으로 선다", () =>
    {
        const channel: ChannelToggles = { editable: false, apps: toggles.apps, skills: [] };

        expect(menuRows(channel.apps, channel.editable).map((row) => [row.name, row.state, row.locked])).toEqual([
            ["금고", "connect", true],
            ["슬랙", "on", true],
            ["Notion", "off", true],
        ]);
        expect(withToggle(channel, { kind: "app", id: "notion" }, true).apps.find((row) => row.id === "notion")?.on).toBe(true);
    });
});
