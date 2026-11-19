import { describe, expect, it } from "vitest";

import { metadataEntryIssues } from "./environment-metadata";
import { computerDrift, driftedParts, specOf, type Computer } from "./computer";
import { blankEnvironmentDraft, decodeEnvironmentDraft, defaultEnvironmentDraft, environmentIssues, hostAllowed, managedAgentsBody, memoryOf, validHost, type EnvironmentDraft } from "./environment";

/**
 * 환경(13단계 가운데 샌드박스 없이 하는 몫). Managed Agents 의 Environment 와 같은 칸과 규칙, 그리고 우리가 더한 컴퓨터의 칸.
 */
const limited = (networking: Partial<{ allowed_hosts: Array<string>; allow_package_managers: boolean; allow_mcp_servers: boolean }> = {}): EnvironmentDraft => ({
    ...blankEnvironmentDraft(),
    name: "파이썬 분석",
    config: { type: "cloud", networking: { type: "limited", ...networking } },
});

const kinds = (draft: EnvironmentDraft): ReadonlyArray<string> => environmentIssues(draft).map((issue) => issue.kind);

describe("환경의 검사", () =>
{
    it("Limited 에서 패키지를 적었는데 패키지 관리자를 허용하지 않으면 거절한다(Managed Agents 가 400 으로 막는 자리)", () =>
    {
        const draft = { ...limited(), config: { type: "cloud" as const, packages: { pip: ["pandas"] }, networking: { type: "limited" as const } } };

        expect(environmentIssues(draft)).toEqual([{ kind: "packages_need_package_managers", at: "config.networking.allow_package_managers" }]);
        expect(kinds({ ...draft, config: { ...draft.config, networking: { type: "limited", allowed_hosts: ["pypi.org", "files.pythonhosted.org"] } } })).toEqual(["packages_need_package_managers"]);
    });

    it("패키지 관리자를 허용하거나 Unrestricted 면 패키지를 받고, 빈 패키지 목록은 패키지가 없는 것으로 본다", () =>
    {
        expect(kinds({ ...limited(), config: { type: "cloud", packages: { pip: ["pandas"], npm: ["express@4.18.0"] }, networking: { type: "limited", allow_package_managers: true } } })).toEqual([]);
        expect(kinds({ ...limited(), config: { type: "cloud", packages: { apt: ["graphviz"] }, networking: { type: "unrestricted" } } })).toEqual([]);
        expect(kinds({ ...limited(), config: { type: "cloud", packages: { pip: [] }, networking: { type: "limited" } } })).toEqual([]);
    });

    it("패키지 이름은 비울 수 없다", () =>
    {
        expect(environmentIssues({ ...limited(), config: { type: "cloud", packages: { npm: ["express", " "] }, networking: { type: "unrestricted" } } }))
            .toEqual([{ kind: "empty_package", at: "config.packages.npm" }]);
    });

    it("허용 호스트는 맨 호스트 이름이나 *.으로 시작하는 와일드카드만 받고, 스킴 · 포트 · 경로 · 빈 이름 · 가운데 별표는 거절한다", () =>
    {
        expect(["api.example.com", "*.example.com", "localhost", "127.0.0.1", "API.Example.com"].filter(validHost)).toHaveLength(5);
        expect(["https://api.example.com", "api.example.com:443", "api.example.com/v1", "", " ", "*", "*.com", "api.*.com", "*example.com", "a..b", "-a.com", "a b.com"].filter(validHost)).toEqual([]);
        expect(environmentIssues(limited({ allowed_hosts: ["api.example.com", "https://x.com"] }))).toEqual([{ kind: "invalid_host", at: "config.networking.allowed_hosts.1" }]);
    });

    it("같은 허용 호스트를 두 번 적으면 고칠 곳이다", () =>
    {
        expect(environmentIssues(limited({ allowed_hosts: ["api.example.com", "API.example.com"] }))).toEqual([{ kind: "duplicate_host", at: "config.networking.allowed_hosts.1" }]);
    });

    it("이름은 비울 수 없고 256자까지, 설명은 1024자까지다", () =>
    {
        expect(kinds({ ...limited(), name: "  " })).toEqual(["empty_name"]);
        expect(kinds({ ...limited(), name: "가".repeat(257) })).toEqual(["name_too_long"]);
        expect(kinds({ ...limited(), description: "가".repeat(1025) })).toEqual(["description_too_long"]);
        expect(kinds({ ...limited(), name: "가".repeat(256), description: "가".repeat(1024) })).toEqual([]);
    });

    it("vCPU 는 1 이나 짝수이고 8 까지이며, 메모리는 vCPU 하나에 2048MB 로 따라 정해진다", () =>
    {
        const withVcpus = (vcpus: number): EnvironmentDraft => ({ ...limited(), computer: { ...limited().computer, resources: { vcpus } } });

        expect([1, 2, 4, 6, 8].filter((vcpus) => kinds(withVcpus(vcpus)).length === 0)).toEqual([1, 2, 4, 6, 8]);
        expect([0, 3, 10, 1.5, -2].map((vcpus) => kinds(withVcpus(vcpus)))).toEqual([["invalid_vcpus"], ["invalid_vcpus"], ["invalid_vcpus"], ["invalid_vcpus"], ["invalid_vcpus"]]);
        expect(memoryOf({ vcpus: 4 })).toBe(8192);
    });

    it("금고 줄은 모든 앱이거나 선택한 앱 번호의 목록이고, 같은 번호를 두 번 적거나 빈 번호를 적으면 고칠 곳이다", () =>
    {
        const listed = (appIds: Array<string>): EnvironmentDraft => ({ ...limited(), computer: { ...limited().computer, app_credentials: { type: "listed", app_ids: appIds } } });

        expect(kinds(listed(["sample-todo"]))).toEqual([]);
        expect(environmentIssues(listed(["sample-todo", "sample-todo", ""]))).toEqual([{ kind: "duplicate_app", at: "computer.app_credentials.app_ids.1" }, { kind: "invalid_app_id", at: "computer.app_credentials.app_ids.2" }]);
        expect(kinds({ ...limited(), computer: { ...limited().computer, app_credentials: { type: "all" } } })).toEqual([]);
    });

    it("요청 본문은 Managed Agents 의 칸(config)과 우리 칸(computer)을 따로 받고, 모양이 다르면 읽지 않는다", () =>
    {
        expect(decodeEnvironmentDraft(limited())).toEqual(limited());
        expect(decodeEnvironmentDraft({ ...limited(), config: { type: "self_hosted" } })).toBeUndefined();
        expect(decodeEnvironmentDraft({ ...limited(), config: { type: "cloud" } })).toBeUndefined();
        expect(decodeEnvironmentDraft({ name: "가", config: limited().config })).toBeUndefined();
    });
});

describe("허용 호스트에 맞는지", () =>
{
    it("맨 호스트 이름은 그 호스트에만 맞고, *.example.com 은 하위 도메인에 맞되 example.com 자체에는 맞지 않는다", () =>
    {
        const networking = { type: "limited" as const, allowed_hosts: ["example.com", "*.example.org"] };

        expect(hostAllowed(networking, "example.com")).toBe(true);
        expect(hostAllowed(networking, "www.example.com")).toBe(false);
        expect(hostAllowed(networking, "api.example.org")).toBe(true);
        expect(hostAllowed(networking, "a.b.example.org")).toBe(true);
        expect(hostAllowed(networking, "example.org")).toBe(false);
        expect(hostAllowed(networking, "EXAMPLE.com")).toBe(true);
    });

    it("Limited 에 아무것도 적지 않으면 어느 호스트도 맞지 않고, Unrestricted 는 모두 맞는다", () =>
    {
        expect(hostAllowed({ type: "limited" }, "api.example.com")).toBe(false);
        expect(hostAllowed({ type: "unrestricted" }, "api.example.com")).toBe(true);
    });
});

describe("기본 환경과 새 환경", () =>
{
    it("조직의 기본 환경은 이름이 「기본」이고, 지금 로컬 컴퓨터가 하는 대로 네트워크를 막지 않으며, 홈 · 팀 공간 · 프로젝트 공간을 붙이고 모든 앱의 금고 줄을 쓴다", () =>
    {
        const draft = defaultEnvironmentDraft();

        expect(draft).toEqual({
            name: "기본",
            config: { type: "cloud", networking: { type: "unrestricted" } },
            computer: {
                resources: { vcpus: 2 },
                app_credentials: { type: "all" },
            },
        });
        expect(environmentIssues(draft)).toEqual([]);
    });

    it("새 환경 양식은 Console 처럼 Limited 에 아무것도 허용하지 않은 채로 시작하고, 금고 줄도 선택하지 않은 채로 시작한다", () =>
    {
        const draft = blankEnvironmentDraft();

        expect(draft.config).toEqual({ type: "cloud", networking: { type: "limited", allowed_hosts: [], allow_package_managers: false, allow_mcp_servers: false } });
        expect(draft.computer.app_credentials).toEqual({ type: "listed", app_ids: [] });
        expect(kinds(draft)).toEqual(["empty_name"]);
    });

    it("Managed Agents 로 옮길 때 넘길 본문에는 이름 · 설명 · config 만 있고 우리 칸은 없다", () =>
    {
        const body = managedAgentsBody({ ...limited({ allowed_hosts: ["api.example.com"] }), description: "분석용" });

        expect(body).toEqual({ name: "파이썬 분석", description: "분석용", config: { type: "cloud", networking: { type: "limited", allowed_hosts: ["api.example.com"] } } });
        expect(Object.keys(body)).not.toContain("computer");
    });
});

describe("컴퓨터가 뜬 설정", () =>
{
    const environment = { id: "env-1", ...limited({ allowed_hosts: ["api.example.com"] }) };
    const computer = (patch: Partial<Computer> = {}): Pick<Computer, "environmentId" | "spec"> => ({ environmentId: "env-1", spec: specOf(environment), ...patch });

    it("컴퓨터가 뜬 설정과 지금 환경의 설정이 같으면 지금 설정이고, 칸의 차례만 다르면 같다고 본다", () =>
    {
        const reordered = { config: { networking: { allowed_hosts: ["api.example.com"], type: "limited" as const }, type: "cloud" as const }, computer: environment.computer };

        expect(computerDrift(computer(), environment)).toBe("current");
        expect(computerDrift(computer({ spec: reordered }), environment)).toBe("current");
    });

    it("환경의 설정을 바꾸면 옛 설정이고 바뀐 칸을 알려 주며, 이름과 설명만 바꾼 것은 옛 설정이 아니다", () =>
    {
        const changed = { ...environment, config: { type: "cloud" as const, networking: { type: "limited" as const, allowed_hosts: ["api.example.com"], allow_package_managers: true } }, computer: { ...environment.computer, resources: { vcpus: 4 } } };

        expect(computerDrift(computer(), changed)).toBe("changed");
        expect(driftedParts(computer().spec, specOf(changed))).toEqual(["networking", "resources"]);
        const renamed = { ...environment, name: "새 이름", description: "설명" };

        expect(computerDrift(computer(), renamed)).toBe("current");
    });

    it("고용한 에이전트가 다른 환경을 가리키게 되면 설정이 같아도 옛 설정이다", () =>
    {
        expect(computerDrift(computer(), { ...environment, id: "env-2" })).toBe("moved");
    });
});

describe("환경의 호스팅과 메타데이터", () =>
{
    const withMetadata = (metadata: Record<string, string>): EnvironmentDraft => ({ ...limited(), metadata });

    it("메타데이터가 없거나 비었고 호스팅을 적지 않아도 받는다(클라우드 · 빈 쌍으로 선다)", () =>
    {
        expect(kinds(limited())).toEqual([]);
        expect(kinds(withMetadata({}))).toEqual([]);
        expect(decodeEnvironmentDraft({ ...limited(), hosting: "self_hosted" })?.hosting).toBe("self_hosted");
        expect(decodeEnvironmentDraft({ ...limited(), hosting: "edge" })).toBeUndefined();
    });

    it("메타데이터 키는 영문 · 숫자로 시작하고 영문 · 숫자 · _ . : - 만 쓰며 64자까지다", () =>
    {
        expect(kinds(withMetadata({ team: "ops", "cost-center.v2": "42", "a:b_c": "" }))).toEqual([]);
        expect(environmentIssues(withMetadata({ "팀": "ops" }))).toEqual([{ kind: "invalid_metadata_key", at: "metadata.0" }]);
        expect(kinds(withMetadata({ "-lead": "x" }))).toEqual(["invalid_metadata_key"]);
        expect(kinds(withMetadata({ "a b": "x" }))).toEqual(["invalid_metadata_key"]);
        expect(kinds(withMetadata({ ["k".repeat(65)]: "x" }))).toEqual(["invalid_metadata_key"]);
        expect(kinds(withMetadata({ ["k".repeat(64)]: "x" }))).toEqual([]);
        expect(kinds(withMetadata({ " ": "x" }))).toEqual(["empty_metadata_key"]);
    });

    it("키는 대소문자만 달라도 겹친 것이다. 겹친 줄은 뒤의 것에 건다", () =>
    {
        expect(metadataEntryIssues([["team", "a"], ["Team", "b"], ["owner", "c"]])).toEqual([{ kind: "duplicate_metadata_key", index: 1 }]);
        expect(environmentIssues(withMetadata({ team: "a", TEAM: "b" }))).toEqual([{ kind: "duplicate_metadata_key", at: "metadata.1" }]);
    });

    it("값은 512자까지, 쌍은 16개까지다", () =>
    {
        expect(kinds(withMetadata({ note: "가".repeat(512) }))).toEqual([]);
        expect(kinds(withMetadata({ note: "가".repeat(513) }))).toEqual(["metadata_value_too_long"]);

        const many = Object.fromEntries(Array.from({ length: 17 }, (_, index) => [`k${index}`, "v"]));

        expect(environmentIssues(withMetadata(many))).toEqual([{ kind: "too_many_metadata", at: "metadata" }]);
        expect(kinds(withMetadata(Object.fromEntries(Array.from({ length: 16 }, (_, index) => [`k${index}`, "v"]))))).toEqual([]);
    });

    it("Managed Agents 로 옮길 본문에는 메타데이터를 싣되 호스팅은 싣지 않고, 비었으면 칸을 빼 둔다", () =>
    {
        const body = managedAgentsBody({ ...withMetadata({ team: "ops" }), hosting: "self_hosted" });

        expect(body).toMatchObject({ metadata: { team: "ops" } });
        expect(body).not.toHaveProperty("hosting");
        expect(managedAgentsBody(withMetadata({}))).not.toHaveProperty("metadata");
    });
});
