import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { decodeRecording, fold, type Recording, type SessionEvent } from "@os-playground/session";
import { describe, expect, it } from "vitest";

import { findRoot } from "../config";
import { createNormalizer } from "../normalize";

/**
 * 실물 녹화 `20261106-005657`: 마케팅 팀의 팀원 카피 배포를 사람이 DM 으로 호출해 「마케팅 팀의 드라이브 공간에 메모.md 를 만들어 「가을 캠페인은
 * 10월에 연다」 한 줄을 써 줘.」를 Haiku 5.5 · 낮음 · 자동으로 한 번 돌려 녹화했다($0.0038). DM 의 에이전트가 더 넓은 자리(팀 공간)에 쓰려 하면
 * 권한 방식이 「자동」이어도 PreToolUse 훅의 「묻기」로 DM 을 연 사람에게 묻고, 허락한 호출만 쓰는지 본다(2026-11-06). 녹화할 때 승인은 곧바로
 * 허락으로 답했다.
 *
 * ⚠ 녹화를 다시 만들면 공간 번호와 도구 호출의 턴이 바뀔 수 있다. 그때는 새 녹화를 보고 고친다.
 */
const FILE = "20261106-005657.jsonl";

const root = findRoot(process.cwd());
const places = { cwd: "/tmp/os-playground/homes/test", root };

const load = (): Recording =>
{
    const decoded = decodeRecording(readFileSync(join(root, "recordings", FILE), "utf8"), places);

    if (!decoded.ok)
    {
        throw new Error(`녹화를 읽지 못했다: ${FILE}`);
    }

    return decoded.recording;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 녹화의 `raw` 는 SDK 가 낸 메시지를 그대로 적은 것이다. 모양은 SDK 가 정했으므로 여기서 그 타입으로 읽는다 */
const asMessage = (raw: unknown): SDKMessage | undefined => (isRecord(raw) && "type" in raw ? (raw as SDKMessage) : undefined);

const recording = load();
const events = recording.entries.map((entry) => entry.event);
const calls = events.filter((event): event is Extract<SessionEvent, { kind: "tool.called" }> => event.kind === "tool.called");
const returned = (toolUseId: string): unknown =>
{
    const found = events.find((event) => event.kind === "tool.returned" && event.toolUseId === toolUseId);

    return found?.kind === "tool.returned" ? JSON.parse(found.output) : undefined;
};

describe("실물 녹화 · DM 의 에이전트가 팀 공간에 쓰려 하면 DM 을 연 사람에게 묻는다", () =>
{
    it("권한 방식은 자동이고, 턴을 시작한 사람은 DM 을 연 사람이다", () =>
    {
        const said = events.find((event) => event.kind === "user.said");

        expect(said).toMatchObject({ options: { model: "haiku-5.5", effort: "low", mode: "auto" }, by: { name: "나" } });
        expect(events.find((event) => event.kind === "session.started")).toMatchObject({ permissionMode: "auto" });
    });

    it("목록은 물으면 쓸 수 있는 팀 공간을 쓸 수 있다고 표시하고 asks 를 붙이며, 모델은 그 공간에 drive_write 를 호출한다", () =>
    {
        const [listing, write] = calls;
        const listed = listing === undefined ? undefined : returned(listing.toolUseId);
        const team = isRecord(listed) && Array.isArray(listed.spaces) ? listed.spaces.find((space: unknown) => isRecord(space) && space.asks === true) : undefined;

        expect(calls.map((call) => call.name)).toEqual(["mcp__os__drive_list", "mcp__os__drive_write"]);
        expect(team).toMatchObject({ name: "마케팅", writable: true, asks: true });
        expect(write?.input).toMatchObject({ space: isRecord(team) ? team.space : undefined, path: "메모.md" });
    });

    it("자동인데도 쓰기 하나만 사람에게 묻고, 승인 카드에 그 공간의 이름과 파일이 담기며 항상 허용은 두지 않는다", () =>
    {
        const asked = events.filter((event): event is Extract<SessionEvent, { kind: "permission.asked" }> => event.kind === "permission.asked");
        const reasons = Object.fromEntries(recording.entries.flatMap((entry) =>
            (isRecord(entry.raw) && Array.isArray(entry.raw.tool_result_meta) ? entry.raw.tool_result_meta : []).flatMap((item: unknown) =>
                (isRecord(item) && typeof item.id === "string" && isRecord(item.permission_decision) ? [[item.id, item.permission_decision.reason_type ?? item.permission_decision.source]] : []))));

        expect(asked.map((event) => [event.toolName, event.widening, event.canAlwaysAllow])).toEqual([["mcp__os__drive_write", { place: "space", name: "마케팅", file: "메모.md" }, false]]);
        expect(calls.map((call) => reasons[call.toolUseId])).toEqual(["rule", "user_temporary"]);
        expect(fold(events).turns.find((turn) => turn.kind === "approval")).toMatchObject({ widening: { place: "space", name: "마케팅" }, decision: "allow" });
    });

    it("허락한 뒤 처리기가 그 공간에 새 버전 1 을 쓰고 턴이 2센트 안에서 끝난다", () =>
    {
        const write = calls.find((call) => call.name === "mcp__os__drive_write");
        const view = fold(events);

        expect(write === undefined ? undefined : returned(write.toolUseId)).toEqual({ space: write?.input.space, path: "메모.md", version: 1, operation: "created" });
        expect(view.status).toBe("finished");
        expect(view.result?.costUsd).toBeLessThan(0.02);
    });

    it("녹화의 SDK 메시지를 다시 옮기면 녹화에 적힌 이벤트가 그대로 나온다", () =>
    {
        const normalize = createNormalizer();

        for (const entry of recording.entries)
        {
            const message = asMessage(entry.raw);

            if (message !== undefined && message.type !== "stream_event")
            {
                expect(normalize(message)).toContainEqual(entry.event);
            }
        }
    });
});
