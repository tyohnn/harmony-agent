import { describe, expect, it } from "vitest";

import { CWD, decodeRecording, encodeLine, ROOT, splitTurns, type RecordingEntry, type RecordingHeader } from "./recording";

const header: RecordingHeader = { kind: "header", version: 1, prompt: "README 고쳐 줘", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0.3.318" };
const entry = (cwd: string, root: string): RecordingEntry => ({
    kind: "event",
    at: 120,
    event: { kind: "tool.called", toolUseId: "t1", name: "Read", input: { file_path: `${cwd}/README.md` } },
    raw: { cwd, transcript_path: `${root}/.sessions/.claude/projects/x.jsonl` },
});

describe("녹화", () =>
{
    it("작업 폴더와 저장소의 경로는 자리표시로 적고, 읽을 때 지금의 경로로 되돌린다", () =>
    {
        const recorded = { cwd: "/tmp/s/a", root: "/rec/repo" };
        const text = [encodeLine(header, recorded), encodeLine(entry(recorded.cwd, recorded.root), recorded)].join("\n");

        expect(text).toContain(`${CWD}/README.md`);
        expect(text).toContain(`${ROOT}/.sessions`);
        expect(text).not.toContain("/tmp/s/a");
        expect(text).not.toContain("/rec/repo");

        const read = decodeRecording(text, { cwd: "/tmp/s/b", root: "/live/repo" });

        expect(read.ok && read.recording.entries[0]).toEqual(entry("/tmp/s/b", "/live/repo"));
    });

    it("작업 폴더가 저장소 안에 있어도 작업 폴더의 자리표시로 적는다", () =>
    {
        const places = { cwd: "/repo/.sessions/a", root: "/repo" };
        const text = encodeLine(entry(places.cwd, places.root), places);

        expect(text).toContain(`${CWD}/README.md`);
        expect(text).not.toContain(`${ROOT}/.sessions/a/README.md`);
    });

    it("경로에 따옴표나 역슬래시가 있어도 JSON 이 깨지지 않는다", () =>
    {
        const odd = { cwd: String.raw`/tmp/a"b\c`, root: "/r" };
        const text = [encodeLine(header, odd), encodeLine(entry(odd.cwd, odd.root), odd)].join("\n");
        const read = decodeRecording(text, odd);

        expect(read.ok && read.recording.entries[0]).toEqual(entry(odd.cwd, odd.root));
    });

    it("머리는 채널 세션이면 그 채널과 날짜를 싣고, 그 칸이 없는 지난 머리도 그대로 읽는다", () =>
    {
        const places = { cwd: "/w", root: "/r" };
        const marked: RecordingHeader = { ...header, mode: "replay", channel: { key: "team:t1", day: "2026-11-05" } };

        expect(decodeRecording(encodeLine(marked, places), places)).toEqual({ ok: true, recording: { header: marked, entries: [] } });
        expect(decodeRecording(encodeLine(header, places), places)).toEqual({ ok: true, recording: { header, entries: [] } });
    });

    it("머리는 고용한 에이전트의 세션이면 그 컴퓨터가 뜬 환경 · 설정의 지문 · 뜬 때를 싣고, 그 칸이 없는 지난 머리도 그대로 읽는다", () =>
    {
        const places = { cwd: "/w", root: "/r" };
        const booted: RecordingHeader = { ...header, mode: "replay", computer: { environmentId: "env-1", spec: "3f9a1c2b0d4e", bootedAt: "2026-11-05T01:02:00.000Z" } };

        expect(decodeRecording(encodeLine(booted, places), places)).toEqual({ ok: true, recording: { header: booted, entries: [] } });
        expect(decodeRecording(encodeLine(header, places), places)).toEqual({ ok: true, recording: { header, entries: [] } });
    });

    it("첫 줄이 머리가 아니면 읽지 않는다", () =>
    {
        const places = { cwd: "/w", root: "/r" };

        expect(decodeRecording(encodeLine(entry("/w", "/r"), places), places)).toEqual({ ok: false, reason: "첫 줄이 녹화의 머리가 아니에요" });
    });

    it("모르는 이벤트가 든 줄이 있으면 몇째 줄인지 알린다", () =>
    {
        const places = { cwd: "/w", root: "/r" };
        const text = [encodeLine(header, places), JSON.stringify({ kind: "event", at: 1, event: { kind: "unknown" } })].join("\n");

        expect(decodeRecording(text, places)).toEqual({ ok: false, reason: "2째 줄을 읽지 못했어요" });
    });

    it("user.said 는 댓글 스레드에서 왔다는 표시(comment.threadId)를 싣고, 녹화를 읽고 쓰고 차례로 자를 때 그대로 둔다", () =>
    {
        const said: RecordingEntry = { kind: "event", at: 0, event: { kind: "user.said", text: "@하모니 바꿔 줘", excerpts: ["「할 일 카드」 화면에 단 댓글이에요."], comment: { threadId: "th1" } } };
        const places = { cwd: "/w", root: "/r" };
        const read = decodeRecording([encodeLine(header, places), encodeLine(said, places)].join("\n"), places);

        expect(read.ok ? read.recording.entries : []).toEqual([said]);
        expect(splitTurns({ header, entries: [said] })[0]?.said).toBe("@하모니 바꿔 줘");
    });

    it("사용자 메시지마다 차례로 자르고, 말은 다음 턴에 넣지 않는다", () =>
    {
        const event = (text: string): RecordingEntry => ({ kind: "event", at: 0, event: { kind: "assistant.text", messageId: text, index: 0, text } });
        const turns = splitTurns({
            header,
            entries: [
                { kind: "event", at: 0, event: { kind: "user.said", text: "README 고쳐 줘" } },
                event("a"),
                { kind: "event", at: 0, event: { kind: "user.said", text: "커밋해 줘" } },
                event("b"),
                event("c"),
            ],
        });

        expect(turns.map((turn) => turn.said)).toEqual(["README 고쳐 줘", "커밋해 줘"]);
        expect(turns.map((turn) => turn.entries.length)).toEqual([1, 2]);
    });
});
