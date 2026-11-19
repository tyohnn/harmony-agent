import { harmonyConfig } from "@os-playground/agents";
import { describe, expect, it } from "vitest";

import type { ConnectionInfo } from "./connection";
import { cellState, groupOf, idleTitle, kindOf, panelStateOf, sortRows, usersOf, type ConnectorRow } from "./connectorRows";

const on: ConnectionInfo = { state: "connected", protected: true };
const off: ConnectionInfo = { state: "not-connected", protected: true };
const broken: ConnectionInfo = { state: "needs-reconnect", protected: true, reason: "expired" };
const open: ConnectionInfo = { state: "not-connected", protected: false };

const row = (appId: string, name: string, org: ConnectionInfo | undefined, mine: ConnectionInfo | undefined): ConnectorRow =>
    ({ appId, slug: appId, name, kind: "builtin", org, mine });

describe("커넥터 표의 칸 상태", () =>
{
    it("읽기 전이면 기다리는 칸, 연결할 것이 없으면 없음, 그 밖에는 연결 상태 그대로다", () =>
    {
        expect(cellState(undefined)).toBe("pending");
        expect(cellState(open)).toBe("none");
        expect(cellState(on)).toBe("connected");
        expect(cellState(off)).toBe("not-connected");
        expect(cellState(broken)).toBe("needs-reconnect");
    });

    it("커넥터를 만든 쪽이 플랫폼이면 기본 제공, 조직이면 내 커넥터다", () =>
    {
        expect(kindOf("platform")).toBe("builtin");
        expect(kindOf("publisher")).toBe("own");
    });
});

describe("커넥터 표의 묶음과 정렬", () =>
{
    it("두 칸 가운데 하나라도 다시 연결해야 하면 손볼 것이다", () =>
    {
        expect(groupOf({ org: on, mine: broken })).toBe("attention");
        expect(groupOf({ org: broken, mine: off })).toBe("attention");
    });

    it("하나라도 붙었거나 연결할 것이 없으면 붙은 것이고, 둘 다 안 붙었으면 안 붙은 것이다", () =>
    {
        expect(groupOf({ org: on, mine: off })).toBe("connected");
        expect(groupOf({ org: open, mine: open })).toBe("connected");
        expect(groupOf({ org: off, mine: off })).toBe("idle");
        expect(groupOf({ org: undefined, mine: off })).toBe("idle");
    });

    it("손볼 것, 붙은 것(이름순), 안 붙은 것(이름순) 차례로 세운다", () =>
    {
        const sorted = sortRows([
            row("z-off", "카", off, off),
            row("b-on", "나", on, off),
            row("a-on", "가", off, on),
            row("c-bad", "하", broken, off),
            row("d-off", "다", off, off),
        ]);

        expect(sorted.map((item) => item.appId)).toEqual(["c-bad", "a-on", "b-on", "d-off", "z-off"]);
    });

    it("이름이 같으면 앱 번호로 가르고, 원래 배열은 바꾸지 않는다", () =>
    {
        const rows = [row("notion-2", "노션", on, off), row("notion", "노션", on, off)];

        expect(sortRows(rows).map((item) => item.appId)).toEqual(["notion", "notion-2"]);
        expect(rows[0]?.appId).toBe("notion-2");
    });
});

describe("커넥터 상세의 가운데 버전", () =>
{
    it("안 붙었거나 끊겼을 때만 버전을 세운다", () =>
    {
        expect(panelStateOf(off)).toBe("not-connected");
        expect(panelStateOf(broken)).toBe("needs-reconnect");
        expect(panelStateOf(on)).toBeUndefined();
        expect(panelStateOf(open)).toBeUndefined();
        expect(panelStateOf(undefined)).toBeUndefined();
    });

    it("안 붙은 버전의 제목은 커넥터 이름을 넣는다", () =>
    {
        expect(idleTitle("노션")).toBe("아직 노션에 연결하지 않았어요");
    });
});

describe("커넥터를 쓰는 에이전트", () =>
{
    const agent = (id: string, name: string, apps?: ReadonlyArray<string>) =>
        ({ id, config: { name, ...(apps === undefined ? {} : { apps }) } });

    it("에이전트 정의의 앱 칸에 그 연결이 적힌 에이전트만 이름과 상세 주소로 선택한다. 앱 칸이 없는 옛 에이전트 정의는 설치한 앱 모두를 쓴다", () =>
    {
        const found = usersOf([agent("a1", "리서처", ["notion"]), agent("a2", "작가", ["linear"]), agent("a3", "비서", []), agent("a4", "정리")], "notion");

        expect(found).toEqual([{ id: "a1", name: "리서처", href: "/agents/a1" }, { id: "a4", name: "정리", href: "/agents/a4" }]);
    });

    it("하모니는 쓰는 에이전트로 서되 상세로 가는 링크가 없다 — 운영이 관리하는 에이전트다", () =>
    {
        expect(usersOf([{ id: "h", config: harmonyConfig() }], "notion")).toEqual([{ id: "h", name: "하모니" }]);
    });
});
