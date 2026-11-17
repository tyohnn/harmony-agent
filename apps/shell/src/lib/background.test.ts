import { describe, expect, it } from "vitest";

import type { BackgroundRow } from "@os-playground/session";

import { backgroundChip, childTasks, lineCounts } from "./background";

const row = (id: string, kind: BackgroundRow["kind"], status: BackgroundRow["status"], startedAt = 0): BackgroundRow => ({ id, label: id, kind, status, startedAt });

describe("대화의 백그라운드 칩", () =>
{
    it("끝난 것과 실행되는 것을 차례로 「백그라운드 명령어 1개 완료, 2개 실행 중」으로 적는다", () =>
    {
        expect(backgroundChip({ running: [row("a", "task", "running"), row("b", "task", "running")], done: [row("c", "task", "done")] }))
            .toBe("백그라운드 명령어 1개 완료, 2개 실행 중");
    });

    it("한쪽뿐이면 그쪽만 적고, 실패한 것은 완료와 따로 센다", () =>
    {
        expect(backgroundChip({ running: [], done: [row("a", "task", "done")] })).toBe("백그라운드 명령어 1개 완료");
        expect(backgroundChip({ running: [row("a", "task", "running")], done: [] })).toBe("백그라운드 명령어 1개 실행 중");
        expect(backgroundChip({ running: [], done: [row("a", "task", "failed"), row("b", "task", "stopped")] })).toBe("백그라운드 명령어 1개 완료, 1개 실패");
    });

    it("앞에서 실행된 셸 명령과 하위 에이전트는 세지 않고, 셀 것이 없으면 칩을 세우지 않는다", () =>
    {
        expect(backgroundChip({ running: [row("a", "agent", "running")], done: [row("b", "command", "done")] })).toBeUndefined();
        expect(backgroundChip({ running: [], done: [] })).toBeUndefined();
    });

    it("이번 턴이 시작하기 전에 실행한 작업은 세지 않는다", () =>
    {
        expect(backgroundChip({ running: [row("old", "task", "running", 100)], done: [row("new", "task", "done", 900)] }, 500)).toBe("백그라운드 명령어 1개 완료");
    });
});

describe("하위 에이전트의 작업 아코디언", () =>
{
    it("작업 수를 「작업 N개」로, 실패한 수를 「M개 실패」로 적고 실행되는 것 · 실패한 것 · 종료된 것으로 나눈다", () =>
    {
        const tasks = childTasks({
            running: [row("r1", "task", "running"), row("r2", "command", "running")],
            done: [row("f", "task", "failed"), row("d", "task", "done"), row("s", "command", "stopped")],
        });

        expect(tasks?.label).toBe("작업 5개");
        expect(tasks?.failedLabel).toBe("1개 실패");
        expect(tasks?.running.map((task) => task.id)).toEqual(["r1", "r2"]);
        expect(tasks?.failed.map((task) => task.id)).toEqual(["f"]);
        expect(tasks?.ended.map((task) => task.id)).toEqual(["d", "s"]);
    });

    it("실패한 것이 없으면 「실패」를 적지 않는다", () =>
    {
        expect(childTasks({ running: [], done: [row("d", "task", "done")] })?.failedLabel).toBeUndefined();
    });

    it("작업이 없으면 아코디언을 세우지 않는다", () =>
    {
        expect(childTasks(undefined)).toBeUndefined();
        expect(childTasks({ running: [], done: [] })).toBeUndefined();
    });
});

describe("도구 호출 그룹의 줄 수", () =>
{
    it("더한 줄이 있으면 뺀 줄이 0 이어도 「+1230 −0」으로 함께 적는다", () =>
    {
        expect(lineCounts({ added: 1230, removed: 0 })).toEqual({ added: "+1230", removed: "−0" });
        expect(lineCounts({ added: 3, removed: 2 })).toEqual({ added: "+3", removed: "−2" });
    });

    it("뺀 줄만 있으면 그것만 적고, 둘 다 0 이면 아무것도 적지 않는다", () =>
    {
        expect(lineCounts({ added: 0, removed: 4 })).toEqual({ removed: "−4" });
        expect(lineCounts({ added: 0, removed: 0 })).toEqual({});
    });
});
