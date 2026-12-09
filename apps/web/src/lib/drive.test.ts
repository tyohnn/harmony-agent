import { describe, expect, it } from "vitest";

import type { FileVersion } from "@os-playground/agents";

import { authorLabel, operationLabel, parseSpace, spaceParam } from "./drive";

const NAMES = { users: { "user-1": "나" }, instances: { "inst-1": "리서처" } };

describe("드라이브 공간의 주소", () =>
{
    it("공용 · 프로젝트 · 에이전트 공간을 한 칸으로 적고 그대로 다시 읽는다", () =>
    {
        for (const scope of [{ kind: "org" }, { kind: "project", projectId: "p-1" }, { kind: "agent", instanceId: "i-1" }] as const)
        {
            expect(parseSpace(spaceParam(scope))).toEqual(scope);
        }
    });

    it("모양이 다르거나 번호가 빈 칸은 공간으로 읽지 않는다. 걷은 팀 공간(2026-11-20)도 읽지 않는다", () =>
    {
        for (const value of [null, "", "project:", "project", "space:1", "ORG", "team:t-1"])
        {
            expect(parseSpace(value)).toBeUndefined();
        }
    });

    it("번호에 쌍점이 있어도 첫 쌍점 뒤를 통째로 번호로 읽는다", () =>
    {
        expect(parseSpace("project:a:b")).toEqual({ kind: "project", projectId: "a:b" });
    });
});

describe("버전을 쓴 이", () =>
{
    it("사람은 그 이름으로, 이름을 모르면 「사람」으로 적는다", () =>
    {
        expect(authorLabel({ type: "user_actor", userId: "user-1" }, NAMES)).toBe("나");
        expect(authorLabel({ type: "user_actor", userId: "user-9" }, NAMES)).toBe("사람");
    });

    it("세션이 쓴 버전은 그 세션을 연 고용한 에이전트의 세션으로 적고, 찾지 못하면 삭제한 고용한 에이전트의 세션으로 적는다", () =>
    {
        expect(authorLabel({ type: "session_actor", sessionId: "s-1", instanceId: "inst-1" }, NAMES)).toBe("리서처의 세션");
        expect(authorLabel({ type: "session_actor", sessionId: "s-1", instanceId: "inst-9" }, NAMES)).toBe("삭제한 고용한 에이전트의 세션");
    });

    it("드라이브 밖에서 쓴 버전은 「외부 변경」으로 적는다", () =>
    {
        expect(authorLabel({ type: "system_actor" }, NAMES)).toBe("외부 변경");
    });

    it("앱이 쓴 버전은 번호를 보이지 않고 「앱」으로 적는다", () =>
    {
        expect(authorLabel({ type: "app_actor", appId: "app_123" }, NAMES)).toBe("앱");
    });
});

describe("버전의 동작", () =>
{
    it("만들고 고치고 삭제한 버전을 우리말로 적는다", () =>
    {
        const operations: ReadonlyArray<FileVersion["operation"]> = ["created", "modified", "deleted"];

        expect(operations.map(operationLabel)).toEqual(["만듦", "고침", "지움"]);
    });
});
