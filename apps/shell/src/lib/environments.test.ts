import { describe, expect, it } from "vitest";

import { blankEnvironmentDraft, defaultEnvironmentDraft } from "@os-playground/agents";

import { bootedLabel, computerLabel, draftOf, formOf, issuesAt, itemIssues, networkLabel, packagesLabel, parseList, partsLabel, sessionEnvironmentOf, vaultLabel } from "./environments";

describe("세션 사이드 패널의 환경 줄", () =>
{
    it("세션 요약의 환경을 읽고, 고용한 에이전트의 세션이면 컴퓨터를 띄운 때와 지문 · 지금도 그 설정인지를 함께 읽으며, 모양이 틀리면 버린다", () =>
    {
        const computer = { spec: "3f9a1c2b0d4e", bootedAt: "2026-11-05T00:02:00.000Z", current: false };

        expect(sessionEnvironmentOf({ id: "s1", environment: { id: "e1", name: "기본" } })).toEqual({ id: "e1", name: "기본" });
        expect(sessionEnvironmentOf({ environment: { id: "e1", name: "분석", computer } })).toEqual({ id: "e1", name: "분석", computer });
        expect(sessionEnvironmentOf({ environment: { id: "e1" } })).toBeUndefined();
        expect(sessionEnvironmentOf(null)).toBeUndefined();
    });

    it("컴퓨터를 띄운 때는 고용한 에이전트 카드와 같은 말(「…에 띄운 설정」)로 적는다", () =>
    {
        expect(bootedLabel("2026-11-05T00:02:00.000Z", "Asia/Seoul")).toBe("11월 5일 오전 9:02에 띄운 설정");
    });
});

describe("환경 화면의 글", () =>
{
    it("네트워크는 제한 없음, 아무것도 허용하지 않은 제한, 허용한 것을 적은 제한으로 적는다", () =>
    {
        expect(networkLabel(defaultEnvironmentDraft().config)).toBe("제한 없음");
        expect(networkLabel(blankEnvironmentDraft().config)).toBe("제한 · 허용한 곳 없음");
        expect(networkLabel({ type: "cloud", networking: { type: "limited", allowed_hosts: ["a.com", "*.b.com"], allow_package_managers: true, allow_mcp_servers: true } })).toBe("제한 · 호스트 2개 · 패키지 관리자 · MCP 서버");
    });

    it("패키지는 관리자마다 개수를 적고, 없으면 없음이다", () =>
    {
        expect(packagesLabel({ pip: ["pandas", "numpy"], npm: ["express"], apt: [] })).toBe("npm 1 · pip 2");
        expect(packagesLabel(undefined)).toBe("없음");
    });

    it("컴퓨터 칸은 사양 · 앱 자격 증명을 한 줄로 적는다", () =>
    {
        expect(computerLabel(defaultEnvironmentDraft().computer)).toBe("vCPU 2 · 메모리 4GB · 자격 증명 모든 앱");
        expect(vaultLabel({ type: "listed", app_ids: [] })).toBe("쓰지 않음");
        expect(vaultLabel({ type: "listed", app_ids: ["sample-todo"] })).toBe("선택한 앱 1개");
    });

    it("줄이나 쉼표로 적은 목록을 읽고, 고칠 곳은 그 자리의 문구만 한 번씩 준다", () =>
    {
        expect(parseList(" api.example.com\n\n*.example.org, registry.npmjs.org ")).toEqual(["api.example.com", "*.example.org", "registry.npmjs.org"]);
        expect(issuesAt([{ kind: "invalid_host", at: "config.networking.allowed_hosts.0" }, { kind: "invalid_host", at: "config.networking.allowed_hosts.2" }, { kind: "empty_name", at: "name" }], "config.networking"))
            .toEqual(["api.example.com이나 *.example.com처럼 호스트만 적어 주세요."]);
        expect(partsLabel(["networking", "resources"])).toBe("네트워크 · 사양");
    });

    it("양식의 값은 초안과 오가고, 적은 글은 나눠서 옮기며 빈 패키지와 빈 설명은 뺀다", () =>
    {
        const form = { ...formOf(blankEnvironmentDraft()), name: "분석", description: " ", hosts: "api.example.com\n*.example.org", packageManagers: true, packages: { ...formOf(blankEnvironmentDraft()).packages, pip: "pandas, numpy" }, vcpus: 4, vault: "listed" as const, apps: ["sample-todo"] };

        expect(draftOf(form)).toEqual({
            name: "분석",
            hosting: "cloud",
            config: { type: "cloud", packages: { pip: ["pandas", "numpy"] }, networking: { type: "limited", allowed_hosts: ["api.example.com", "*.example.org"], allow_package_managers: true, allow_mcp_servers: false } },
            computer: { resources: { vcpus: 4 }, app_credentials: { type: "listed", app_ids: ["sample-todo"] } },
            secrets: { env_vars: [], network: [] },
        });
        expect(draftOf(formOf(defaultEnvironmentDraft()))).toEqual({ ...defaultEnvironmentDraft(), hosting: "cloud", secrets: { env_vars: [], network: [] } });
    });

    it("저장소 칸은 owner/name 과 브랜치를 환경의 좌표로 옮기고, 비우면 칸을 빼며 브랜치를 비우면 기본 브랜치다", () =>
    {
        const base = { ...formOf(blankEnvironmentDraft()), name: "웹" };

        expect(draftOf({ ...base, repository: "pax-humana/web", branch: " release/1.0 " }).computer.repository).toEqual({ type: "github", owner: "pax-humana", name: "web", branch: "release/1.0" });
        expect(draftOf({ ...base, repository: "pax-humana/web", branch: "" }).computer.repository).toEqual({ type: "github", owner: "pax-humana", name: "web" });
        expect(draftOf({ ...base, repository: "", branch: "main" }).computer).not.toHaveProperty("repository");
        expect(formOf({ ...blankEnvironmentDraft(), computer: { ...blankEnvironmentDraft().computer, repository: { type: "github", owner: "pax-humana", name: "web", branch: "next" } } })).toMatchObject({ repository: "pax-humana/web", branch: "next" });
        expect(computerLabel({ resources: { vcpus: 2 }, app_credentials: { type: "all" }, repository: { type: "github", owner: "pax-humana", name: "web" } })).toContain("저장소 pax-humana/web");
        expect(partsLabel(["repository"])).toBe("저장소");
    });

    it("항목 하나에 걸린 고칠 곳은 어느 항목인지 「」로 붙이고, 칸 밖의 고칠 곳과 줄 수를 넘은 자리는 건너뛴다", () =>
    {
        const hosts = ["api.example.com", "https://x.com", "API.example.com"];
        const issues = [
            { kind: "invalid_host", at: "config.networking.allowed_hosts.1" },
            { kind: "duplicate_host", at: "config.networking.allowed_hosts.2" },
            { kind: "invalid_host", at: "config.networking.allowed_hosts.9" },
            { kind: "empty_name", at: "name" },
        ] as const;

        expect(itemIssues(issues, "config.networking.allowed_hosts", hosts)).toEqual([
            "「https://x.com」 api.example.com이나 *.example.com처럼 호스트만 적어 주세요.",
            "「API.example.com」 같은 호스트를 두 번 적었어요.",
        ]);
    });

    it("직접 호스팅은 네트워크와 패키지를 비우고 호스팅을 초안에 싣는다. 메타데이터는 줄에서 키를 다듬어 옮기고, 없으면 칸을 뺀다", () =>
    {
        const base = formOf(blankEnvironmentDraft());
        const form = { ...base, name: "내 서버", hosting: "self_hosted" as const, hosts: "api.example.com", packages: { ...base.packages, pip: "pandas" }, metadata: [{ key: " team ", value: "ops" }, { key: "owner", value: "me" }] };
        const draft = draftOf(form);

        expect(draft).toMatchObject({ hosting: "self_hosted", config: { type: "cloud", networking: { type: "unrestricted" } }, metadata: { team: "ops", owner: "me" } });
        expect(draft.config.packages).toBeUndefined();
        expect(draftOf({ ...form, metadata: [] })).not.toHaveProperty("metadata");
        expect(formOf({ ...draft, metadata: { team: "ops" } }).metadata).toEqual([{ key: "team", value: "ops" }]);
        expect(formOf(blankEnvironmentDraft()).hosting).toBe("cloud");
    });
});
