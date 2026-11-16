import { describe, expect, it } from "vitest";

import { appGroups, menuRows, withToggle, type ChannelToggles, type Toggles } from "./toggles";

/**
 * 입력칸 「+」 메뉴의 「앱 ▸」 줄(2026-11-11). 창구가 준 후보와 켜짐을 메뉴의 줄로 옮긴다.
 */
const toggles: Toggles = {
    instanceId: "harmony",
    apps: [
        { kind: "app", id: "slack", name: "슬랙", on: true },
        { kind: "app", id: "vault", name: "금고", on: true, needsConnect: true },
        { kind: "app", id: "notion", name: "Notion", on: false },
    ],
    skills: [
        { kind: "skill", id: "todo:triage", name: "triage", appId: "todo", on: true },
        { kind: "skill", id: "org:회의록", name: "회의록", appId: "org", on: false },
    ],
};

describe("「+」 메뉴의 앱 · 스킬 줄", () =>
{
    it("줄은 이름 차례(한국어 턴이라 한글이 먼저)로 서고, 연결이 필요한 앱은 스위치 대신 「연결 필요」로 선다", () =>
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

    it("스킬은 든 앱의 줄 아래에 서고, 꺼진 앱의 스킬은 서지 않는다", () =>
    {
        const rows: Toggles = {
            instanceId: "harmony",
            apps: [
                { kind: "app", id: "todo", name: "할 일 카드", on: true },
                { kind: "app", id: "org", name: "사내 문서", on: false },
                { kind: "app", id: "vault", name: "금고", on: true, needsConnect: true },
            ],
            skills: [
                { kind: "skill", id: "todo:triage", name: "triage", appId: "todo", on: true },
                { kind: "skill", id: "todo:정리", name: "정리", appId: "todo", on: false },
                { kind: "skill", id: "org:회의록", name: "회의록", appId: "org", on: true },
                { kind: "skill", id: "vault:열기", name: "열기", appId: "vault", on: true },
            ],
        };

        expect(appGroups(rows).map((group) => [group.app?.name, group.app?.state, group.skills.map((row) => [row.name, row.state])])).toEqual([
            ["금고", "connect", [["열기", "on"]]],
            ["사내 문서", "off", []],
            ["할 일 카드", "on", [["정리", "off"], ["triage", "on"]]],
        ]);
    });

    it("앱을 끄면 먼저 그린 목록에서도 그 앱의 스킬이 곧바로 사라진다", () =>
    {
        const off = withToggle(toggles, { kind: "app", id: "slack" }, false);
        const withSkill: Toggles = { ...off, skills: [{ kind: "skill", id: "slack:요약", name: "요약", appId: "slack", on: true }] };

        expect(appGroups(withSkill).find((group) => group.app?.id === "slack")?.skills).toEqual([]);
        expect(appGroups(withToggle(withSkill, { kind: "app", id: "slack" }, true)).find((group) => group.app?.id === "slack")?.skills.map((row) => row.name)).toEqual(["요약"]);
    });

    it("든 앱의 줄이 없는 스킬은 맨 끝의 앱 없는 묶음에 모이고, 그런 스킬이 없으면 그 묶음도 없다", () =>
    {
        const groups = appGroups(toggles);

        expect(groups.at(-1)).toEqual({
            app: null,
            skills: [
                { kind: "skill", id: "org:회의록", name: "회의록", state: "off", locked: false },
                { kind: "skill", id: "todo:triage", name: "triage", state: "on", locked: false },
            ],
        });
        expect(appGroups({ apps: toggles.apps, skills: [] }).every((group) => group.app !== null)).toBe(true);
    });

    it("채널의 설정을 고칠 수 없는 사람에게는 앱과 스킬의 줄이 모두 읽기 전용이다", () =>
    {
        const groups = appGroups({ apps: [{ kind: "app", id: "todo", name: "할 일 카드", on: true }], skills: [{ kind: "skill", id: "todo:triage", name: "triage", appId: "todo", on: true }] }, false);

        expect(groups.flatMap((group) => [group.app, ...group.skills]).map((row) => row?.locked)).toEqual([true, true]);
    });
});
