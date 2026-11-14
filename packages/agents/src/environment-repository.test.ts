import { describe, expect, it } from "vitest";

import { computerDrift, driftedParts, specOf, type EnvironmentSpec } from "./computer";
import { blankEnvironmentDraft, decodeEnvironmentDraft, defaultEnvironmentDraft, environmentIssues, managedAgentsBody, type EnvironmentDraft } from "./environment";
import { repositoryIssues, repositoryLabel, validBranch, validRepositoryName, validRepositoryOwner, type RepositorySource } from "./environment-repository";

/**
 * 환경의 저장소(2026-11-08). 조직이 깃허브 앱을 설치하며 선택한 저장소 가운데 하나를 환경이 좌표(owner · name · branch)로 가리킨다.
 * 연결 · 토큰 · 사람은 적지 않는다.
 */
const draft = (repository?: RepositorySource): EnvironmentDraft => ({
    ...blankEnvironmentDraft(),
    name: "웹 앱",
    computer: { ...blankEnvironmentDraft().computer, ...(repository === undefined ? {} : { repository }) },
});

const kinds = (value: EnvironmentDraft): ReadonlyArray<string> => environmentIssues(value).map((issue) => issue.kind);

describe("환경의 저장소 칸", () =>
{
    it("저장소를 선택하지 않은 환경은 지금처럼 받는다", () =>
    {
        expect(kinds(draft())).toEqual([]);
        expect(decodeEnvironmentDraft(draft())).toEqual(draft());
    });

    it("깃허브 저장소는 owner 와 name 이 깃허브의 이름 규칙에 맞아야 받는다", () =>
    {
        expect(["tyohnn", "Pax-Humana", "a", "a1-b2", "x".repeat(39)].filter(validRepositoryOwner)).toHaveLength(5);
        expect(["", "-a", "a-", "a--b", "a_b", "a.b", "x".repeat(40), "한글"].filter(validRepositoryOwner)).toEqual([]);
        expect(["os-playground", "repo.js", "_private", "A_b-c.d", "x".repeat(100)].filter(validRepositoryName)).toHaveLength(5);
        expect(["", ".", "..", "a b", "a/b", "x".repeat(101), "한글"].filter(validRepositoryName)).toEqual([]);

        expect(environmentIssues(draft({ type: "github", owner: "-bad", name: "os-playground" }))).toEqual([{ kind: "invalid_repository", at: "computer.repository.owner" }]);
        expect(environmentIssues(draft({ type: "github", owner: "tyohnn", name: "a/b" }))).toEqual([{ kind: "invalid_repository", at: "computer.repository.name" }]);
        expect(kinds(draft({ type: "github", owner: "tyohnn", name: "os-playground" }))).toEqual([]);
        expect(decodeEnvironmentDraft({ ...draft(), computer: { ...draft().computer, repository: { type: "gitlab", owner: "a", name: "b" } } })).toBeUndefined();
    });

    it("브랜치를 비우면 저장소의 기본 브랜치를 쓴다", () =>
    {
        expect(repositoryIssues({ type: "github", owner: "tyohnn", name: "os-playground" })).toEqual([]);
        expect(repositoryLabel({ type: "github", owner: "tyohnn", name: "os-playground" })).toBe("tyohnn/os-playground");
        expect(repositoryLabel({ type: "github", owner: "tyohnn", name: "os-playground", branch: "release/1.0" })).toBe("tyohnn/os-playground@release/1.0");

        expect(["main", "release/1.0", "feat/x-y_z", "v1.2.3"].filter(validBranch)).toHaveLength(4);
        expect(["", " ", "a b", "-x", "/x", "x/", "a..b", "x.lock", "a~b", "a^b", "a:b", "a?b", "a*b", "a[b", "a\\b", "@", "a//b", "a@{b"].filter(validBranch)).toEqual([]);
        expect(environmentIssues(draft({ type: "github", owner: "tyohnn", name: "os-playground", branch: "a..b" }))).toEqual([{ kind: "invalid_repository", at: "computer.repository.branch" }]);
    });

    it("기본 환경은 저장소 없이 선다", () =>
    {
        expect(defaultEnvironmentDraft().computer.repository).toBeUndefined();
        expect(blankEnvironmentDraft().computer.repository).toBeUndefined();
    });

    it("Managed Agents 로 넘기는 본문에 저장소를 싣지 않는다", () =>
    {
        const body = managedAgentsBody(draft({ type: "github", owner: "tyohnn", name: "os-playground" }));

        expect(JSON.stringify(body)).not.toContain("os-playground");
        expect(Object.keys(body)).not.toContain("computer");
    });
});

describe("저장소와 컴퓨터가 뜬 설정", () =>
{
    const repository: RepositorySource = { type: "github", owner: "tyohnn", name: "os-playground" };
    const environment = { id: "env-1", ...draft(repository) };

    it("저장소만 바꿔도 컴퓨터는 옛 설정이 되고 바뀐 자리는 repository 다", () =>
    {
        const before = specOf(environment);
        const moved = { ...environment, computer: { ...environment.computer, repository: { ...repository, branch: "next" } } };

        expect(computerDrift({ environmentId: "env-1", spec: before }, moved)).toBe("changed");
        expect(driftedParts(before, specOf(moved))).toEqual(["repository"]);
        expect(driftedParts(before, specOf({ ...environment, computer: blankEnvironmentDraft().computer }))).toEqual(["repository"]);
    });

    it("저장소 칸이 없던 옛 사본은 저장소 없음과 같은 설정으로 본다", () =>
    {
        const plain = { id: "env-1", ...draft() };
        const old: EnvironmentSpec = { config: plain.config, computer: { resources: plain.computer.resources, app_credentials: plain.computer.app_credentials } };

        expect(computerDrift({ environmentId: "env-1", spec: old }, plain)).toBe("current");
        expect(driftedParts(old, specOf(plain))).toEqual([]);
    });
});
