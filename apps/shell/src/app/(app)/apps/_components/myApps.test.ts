import { describe, expect, it } from "vitest";

import type { ConnectionInfo } from "@/components/apps/connection";
import type { InstalledApp } from "@/lib/installedApps";
import type { OrgAppView } from "@/lib/orgAppsApi";

import { appLine, contentOf, filterRows, matchesChip, myAppRows, myAppSections, orgAppSubtitle, orgSource, overflowLine, rowActionOf, standingOf } from "./myApps";

const CONNECTED: ConnectionInfo = { state: "connected", protected: true };
const EXPIRED: ConnectionInfo = { state: "needs-reconnect", protected: true };
const NOT_YET: ConnectionInfo = { state: "not-connected", protected: true };

const installed = (id: string, kind: InstalledApp["kind"], options: { readonly skills?: number; readonly connection?: ConnectionInfo } = {}): { readonly app: InstalledApp; readonly connection: ConnectionInfo | undefined } => ({
    app: {
        id,
        name: id,
        server: { url: `https://${id}.example.com/mcp` },
        permissions: [],
        granted: [],
        ...(kind === undefined ? {} : { kind }),
        ...(options.skills === undefined ? {} : { skills: Array.from({ length: options.skills }, (_, index) => ({ name: `s${index}`, description: "" })) }),
    },
    connection: options.connection,
});

const org = (id: string, skills: number, createdBy = "u-1", connected = false): OrgAppView => ({ id, name: id, createdBy, createdAt: "2026-11-16T00:00:00.000Z", archived: false, connected, canArchive: true, canAttach: true, skills });

describe("앱이 무엇을 담았나", () =>
{
    it("커넥터만이면 「커넥터」, 스킬만이면 「스킬」, 둘 다면 「커넥터와 스킬」이고 회색 글은 출처와 점으로 잇는다", () =>
    {
        expect(contentOf({ connector: true, skills: 0 })).toBe("connector");
        expect(contentOf({ connector: false, skills: 1 })).toBe("skills");
        expect(contentOf({ connector: true, skills: 3 })).toBe("both");
        expect(contentOf({ connector: false, skills: 0 })).toBe("none");
        expect(appLine("both", "아크미")).toBe("커넥터와 스킬 · 아크미");
        expect(appLine("skills", undefined)).toBe("스킬");
    });

    it("커넥터 칩은 커넥터가 든 앱을, 스킬 칩은 스킬이 든 앱을 보이고 둘 다 든 앱은 두 칩에 함께 선다", () =>
    {
        expect((["connector", "skills", "both", "none"] as const).filter((content) => matchesChip(content, "connectors"))).toEqual(["connector", "both"]);
        expect((["connector", "skills", "both", "none"] as const).filter((content) => matchesChip(content, "skills"))).toEqual(["skills", "both"]);
        expect((["connector", "skills", "both", "none"] as const).filter((content) => matchesChip(content, undefined))).toHaveLength(4);
    });

    it("조직 앱의 출처는 「우리 조직」이고 보는 사람이 만들었으면 「내가 만듦」이다", () =>
    {
        expect(orgSource("u-1", "u-2")).toBe("우리 조직");
        expect(orgSource("u-1", "u-1")).toBe("내가 만듦");
        expect(orgSource("u-1", undefined)).toBe("우리 조직");
        expect([orgAppSubtitle(3), orgAppSubtitle(0)]).toEqual(["조직 앱 · 스킬 3개", "조직 앱"]);
    });
});

describe("앱의 형편", () =>
{
    it("연결이 끝났으면 확인이 필요하고, 연결하지 않았으면 비활성화이며, 커넥터가 없거나 지켜지지 않거나 읽지 못했으면 활성화이다", () =>
    {
        expect(standingOf(true, EXPIRED)).toBe("attention");
        expect(standingOf(true, NOT_YET)).toBe("off");
        expect(standingOf(true, CONNECTED)).toBe("on");
        expect(standingOf(false, NOT_YET)).toBe("on");
        expect(standingOf(true, { state: "not-connected", protected: false })).toBe("on");
        expect(standingOf(true, undefined)).toBe("on");
    });
});

describe("내 앱의 줄", () =>
{
    it("확인이 필요한 줄이 먼저 서고 활성화 · 비활성화이 뒤따르며, 같은 형편에서는 이름의 차례다. 커넥터를 이은 조직 앱은 설치한 줄과 한 줄로 접힌다", () =>
    {
        const rows = myAppRows(
            [installed("notion", "connector", { connection: CONNECTED }), installed("brief", "org", { connection: CONNECTED }), installed("stripe", "connector", { connection: EXPIRED }), installed("todo", "pasted", { connection: NOT_YET })],
            [org("brief", 2, "u-1", true), org("memo", 0)],
        );

        expect(rows.map((row) => `${row.origin}:${row.id}:${row.standing}`)).toEqual(["installed:stripe:attention", "org:brief:on", "org:memo:on", "installed:notion:on", "installed:todo:off"]);
        expect(rows[1]?.installed?.app.id).toBe("brief");
        expect(myAppRows([installed("하나", "pasted"), installed("가나", "connector"), installed("zeta", "pasted")], [org("나비", 1)]).map((row) => row.id)).toEqual(["가나", "나비", "하나", "zeta"]);
    });

    it("회색 글은 「무엇이 들었나 · 출처」다. 스토어 앱은 만든 곳, 커넥터는 기본 제공 · 내 커넥터, 붙여 넣은 앱은 서버의 호스트다", () =>
    {
        const rows = myAppRows(
            [installed("cards", "listing", { skills: 2 }), installed("notion", "connector"), installed("mine", "connector"), installed("todo", "pasted")],
            [org("brief", 1, "u-1")],
            { publishers: { cards: "아크미" }, viewer: "u-1" },
            new Set(["mine"]),
        );

        expect(Object.fromEntries(rows.map((row) => [row.id, row.line]))).toEqual({
            brief: "스킬 · 내가 만듦",
            cards: "커넥터와 스킬 · 아크미",
            notion: "커넥터 · 기본 제공",
            mine: "커넥터 · 내 커넥터",
            todo: "커넥터 · todo.example.com",
        });
        expect(rows.filter((row) => row.verified).map((row) => row.id)).toEqual(["cards", "mine", "notion"]);
    });

    it("칩과 이름 검색으로 거르고, 모두 보기는 확인이 필요해요 · 활성화된 커넥터 · 활성화된 다른 앱 · 비활성화로 묶는다", () =>
    {
        const rows = myAppRows(
            [installed("notion", "connector", { connection: CONNECTED }), installed("cards", "listing", { skills: 2, connection: CONNECTED }), installed("stripe", "connector", { connection: EXPIRED }), installed("linear", "connector", { connection: NOT_YET })],
            [org("brief", 1)],
        );
        const sections = myAppSections(rows);

        expect(filterRows(rows, "skills", "").map((row) => row.id)).toEqual(["brief", "cards"]);
        expect(rows.map((row) => row.id)).toEqual(["stripe", "brief", "cards", "notion", "linear"]);
        expect(filterRows(rows, undefined, "NOT").map((row) => row.id)).toEqual(["notion"]);
        expect({ attention: sections.attention.map((row) => row.id), connectors: sections.connectors.map((row) => row.id), others: sections.others.map((row) => row.id), off: sections.off.map((row) => row.id) })
            .toEqual({ attention: ["stripe"], connectors: ["notion"], others: ["brief", "cards"], off: ["linear"] });
    });

    it("넘친 줄은 앞의 셋의 이름과 남은 수로 한 줄에 적고, 넘친 것이 없으면 적지 않는다", () =>
    {
        expect(overflowLine(["노션", "리니어", "버셀", "센트리", "깃허브"])).toBe("노션, 리니어, 버셀 외 2개");
        expect(overflowLine(["노션", "리니어"])).toBe("노션, 리니어");
        expect(overflowLine([])).toBeUndefined();
    });

    it("할 일이 있는 줄에만 배지와 단추 하나가 선다: 만료는 「로그인 만료」와 「다시 연결」, 비활성화은 「연결하기」, 키만 받으면 키 창이다", () =>
    {
        expect(rowActionOf("attention", EXPIRED)).toEqual({ badge: "로그인 만료", button: { label: "다시 연결", via: "oauth" }, disconnect: false });
        expect(rowActionOf("off", NOT_YET)).toEqual({ button: { label: "연결하기", via: "oauth" }, disconnect: false });
        expect(rowActionOf("off", { ...NOT_YET, methods: ["api_key"] })).toEqual({ button: { label: "연결하기", via: "key" }, disconnect: false });
        expect(rowActionOf("off", { ...NOT_YET, methods: ["oauth", "api_key"] })).toEqual({ button: { label: "연결하기", via: "oauth" }, keyLabel: "API 키 넣기", disconnect: false });
    });

    it("활성화된 줄은 단추 없이 `···` 에 연결 끊기와 키 바꾸기만 서고, 맺고 끊을 수 없는 사람에게는 배지만 남는다", () =>
    {
        expect(rowActionOf("on", CONNECTED)).toEqual({ disconnect: true });
        expect(rowActionOf("on", { ...CONNECTED, method: "api_key", methods: ["api_key"] })).toEqual({ keyLabel: "API 키 바꾸기", disconnect: true });
        expect(rowActionOf("attention", { ...EXPIRED, manageable: false })).toEqual({ badge: "로그인 만료", disconnect: false });
        expect(rowActionOf("on", undefined)).toEqual({ disconnect: false });
    });

    it("이름은 조직 앱 · 스토어 앱 · 커넥터면 그 상세로, 커넥터의 슬러그를 모르거나 붙여 넣은 앱이면 설치한 앱 하나로 간다", () =>
    {
        const rows = myAppRows([installed("cards", "listing"), installed("notion-ab12", "connector"), installed("odd", "connector"), installed("todo", "pasted")], [org("brief", 1)], { publishers: {}, viewer: undefined, connectorSlugs: { "notion-ab12": "notion" } });

        expect(Object.fromEntries(rows.map((row) => [row.id, row.href]))).toEqual({
            brief: "/apps/org/brief",
            cards: "/apps/cards",
            "notion-ab12": "/apps/connectors/notion",
            odd: "/apps/installed/odd",
            todo: "/apps/installed/todo",
        });
    });
});
