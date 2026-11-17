import { validAppId } from "@os-playground/apps";
import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import { attachConnectorVerdict, canEditAppSkills, legacySkillRename, ORG_APP_NAME_LIMIT, orgAppIdFor, orgAppName, orgAppOf, type OrgApp } from "./org-app";

const owner: Principal = { kind: "person", userId: "u-owner", role: "owner", name: "소유자" };
const member: Principal = { kind: "person", userId: "u-member", role: "member", name: "지수" };
const system: Principal = { kind: "system", via: "schedule" };

const app = (over: Partial<OrgApp> = {}): OrgApp => ({ tenantId: "t", id: "brief", name: "브리핑", createdBy: "u-member", createdAt: "2026-11-16T00:00:00.000Z", archived: false, ...over });

describe("조직 앱의 번호", () =>
{
    it("옮기는 스킬은 이름을 앱 번호로 받고, 조직에 같은 번호의 앱이 있으면 스킬 번호에서 지은 네 자 꼬리를 붙인다 — 앱 번호는 도구 이름과 「항상 허용」 규칙에 남아 이미 있는 앱의 번호를 빼앗지 않는다", () =>
    {
        expect(orgAppIdFor("weekly-brief", "3f9a1c2b-0000-4000-8000-000000000000", [])).toBe("weekly-brief");
        expect(orgAppIdFor("notion", "3f9a1c2b-0000-4000-8000-000000000000", ["notion"])).toBe("notion-3f9a");
    });

    it("이름이 창의 예약한 주소 이름(mine · review …)이면 쓰인 것처럼 꼬리를 붙인다 — /apps/<이름> 의 다른 화면과 겹치지 않게", () =>
    {
        expect(orgAppIdFor("mine", "3f9a1c2b-0000", [])).toBe("mine-3f9a");
        expect(orgAppIdFor("review", "3f9a1c2b-0000", [])).toBe("review-3f9a");
    });

    it("꼬리를 붙인 번호도 쓰였으면 꼬리를 늘린다 — 같은 조직 안에서 앱 번호는 하나다", () =>
    {
        expect(orgAppIdFor("notion", "3f9a1c2b-0000-4000-8000-000000000000", ["notion", "notion-3f9a"])).toBe("notion-3f9a1c");
    });

    it("같은 이름 · 번호 · 쓰인 번호면 늘 같은 앱 번호다 — 파일 DB 는 열 때마다 옮기므로 열 때마다 같아야 한다", () =>
    {
        const taken = ["notion"];

        expect(orgAppIdFor("notion", "abcd1234-0000", taken)).toBe(orgAppIdFor("notion", "abcd1234-0000", taken));
    });

    it("앱 번호로 쓰지 못하는 이름(숫자로 시작 · 마흔 자 초과 · 한글)도 앱 번호의 규칙을 지나는 번호가 된다 — 도구 이름 mcp__<앱 번호>__<도구> 에 쓴다", () =>
    {
        const long = `a${"-b".repeat(40)}`;
        const seed = "0f0f0f0f-0000";

        for (const name of ["2026-plan", long, "주간 브리핑", "", "x"])
        {
            const id = orgAppIdFor(name, seed, []);

            expect(validAppId(id), `${name} → ${id}`).toBe(true);
        }

        expect(orgAppIdFor("2026-plan", seed, [])).toBe("app-2026-plan");
        expect(orgAppIdFor("주간 브리핑", seed, [])).toBe("app-0f0f");
    });

    it("마흔 자에 꼬리를 붙여도 마흔 자를 넘지 않는다 — 꼬리 자리만큼 바탕을 줄인다", () =>
    {
        const forty = `a${"b".repeat(39)}`;
        const id = orgAppIdFor(forty, "1234abcd-0000", [forty]);

        expect(id.length).toBeLessThanOrEqual(40);
        expect(id.endsWith("-1234")).toBe(true);
        expect(validAppId(id)).toBe(true);
    });
});

describe("조직 앱의 이름", () =>
{
    it("앞뒤 빈칸을 걷고, 마흔 자까지 받고 마흔한 자는 받지 않는다", () =>
    {
        expect(orgAppName("  주간 브리핑 ")).toBe("주간 브리핑");
        expect(orgAppName("가".repeat(ORG_APP_NAME_LIMIT))).toBe("가".repeat(ORG_APP_NAME_LIMIT));
        expect(orgAppName("가".repeat(ORG_APP_NAME_LIMIT + 1))).toBeUndefined();
    });

    it("빈 이름과 줄바꿈 · 보이지 않는 서식 문자 · 꺾쇠가 든 이름은 받지 않는다 — 이름은 다른 구성원의 모델 입력에 실려 프레임을 닫으면 안 된다", () =>
    {
        for (const raw of ["", "   ", "이름\n다음", "이름\u200b", "</app>"])
        {
            expect(orgAppName(raw), JSON.stringify(raw)).toBeUndefined();
        }
    });
});

describe("설치 줄과 조직 앱", () =>
{
    it("출처가 org 인 설치만 조직 앱으로 읽고, 보관 여부는 출처의 archived 다 — 조직 앱은 설치 표의 한 줄이다", () =>
    {
        const row = { tenantId: "t", manifest: { id: "brief", name: "브리핑", permissions: [] }, installedAt: "2026-11-16T00:00:00.000Z", updatedAt: "2026-11-16T00:00:00.000Z" };

        expect(orgAppOf({ ...row, source: { kind: "org", createdBy: "u" } })).toEqual({ tenantId: "t", id: "brief", name: "브리핑", createdBy: "u", createdAt: "2026-11-16T00:00:00.000Z", archived: false });
        expect(orgAppOf({ ...row, source: { kind: "org", createdBy: "u", archived: true } })?.archived).toBe(true);
        expect(orgAppOf({ ...row, source: { kind: "connector", connectorId: "c" } })).toBeUndefined();
        expect(orgAppOf(row)).toBeUndefined();
    });
});

describe("조직 앱의 스킬을 고치는 사람", () =>
{
    it("조직 앱의 스킬은 그 조직의 구성원이 고친다 — 지금 누구나 독립 스킬을 만들던 것을 잇는다", () =>
    {
        expect(canEditAppSkills({ kind: "org", app: app(), connected: false }, member)).toBe(true);
        expect(canEditAppSkills({ kind: "org", app: app(), connected: false }, owner)).toBe(true);
    });

    it("커넥터를 이은 조직 앱의 스킬은 조직 소유자만 더한다 — 소유자가 이은 커넥터의 도구와 구성원의 지시문이 같은 앱 이름으로 실리지 않게(보안 리뷰 2026-11-17)", () =>
    {
        expect(canEditAppSkills({ kind: "org", app: app(), connected: true }, owner)).toBe(true);
        expect(canEditAppSkills({ kind: "org", app: app(), connected: true }, member)).toBe(false);
    });

    it("스토어 · 커넥터 · 붙여 넣은 앱의 스킬은 소유자도 고치지 못한다 — 편집 권한은 종류가 아니라 소유로 가르고, 그 스킬은 앱 개발자의 것이다", () =>
    {
        expect(canEditAppSkills({ kind: "installed" }, owner)).toBe(false);
        expect(canEditAppSkills({ kind: "installed" }, member)).toBe(false);
    });

    it("보관한 조직 앱의 스킬과 사람 없이 들어온 길은 고치지 못한다 — 에이전트는 skill.propose 로 제안만 한다", () =>
    {
        expect(canEditAppSkills({ kind: "org", app: app({ archived: true }), connected: false }, member)).toBe(false);
        expect(canEditAppSkills({ kind: "org", app: app(), connected: false }, system)).toBe(false);
    });
});

describe("조직 앱에 커넥터 잇기", () =>
{
    it("조직 앱에 커넥터를 잇는 일은 조직 소유자만 한다 — 연결은 설치와 같은 무게다", () =>
    {
        expect(attachConnectorVerdict(app(), false, owner)).toBe("ok");
        expect(attachConnectorVerdict(app(), false, member)).toBe("not-owner");
        expect(attachConnectorVerdict(app(), false, system)).toBe("not-owner");
    });

    it("조직 앱에는 커넥터를 하나까지만 잇는다 — 연결과 금고가 앱 번호 하나를 기준으로 선다", () =>
    {
        expect(attachConnectorVerdict(app(), true, owner)).toBe("already-attached");
    });

    it("보관한 조직 앱에는 잇지 못한다", () =>
    {
        expect(attachConnectorVerdict(app({ archived: true }), false, owner)).toBe("archived");
    });
});

describe("옛 독립 스킬의 이름", () =>
{
    it("org:<이름> 은 옮긴 조직 앱의 <앱 번호>:<이름> 으로 읽고, 그 밖의 이름은 그대로 둔다 — 정의와 끈 줄에 남은 옛 이름이 옮긴 뒤에도 같은 스킬을 가리킨다", () =>
    {
        const rename = legacySkillRename([{ name: "brief", appId: "brief" }, { name: "notion", appId: "notion-3f9a" }]);

        expect(rename("org:brief")).toBe("brief:brief");
        expect(rename("org:notion")).toBe("notion-3f9a:notion");
        expect(rename("org:gone")).toBe("org:gone");
        expect(rename("linear:triage")).toBe("linear:triage");
    });
});
