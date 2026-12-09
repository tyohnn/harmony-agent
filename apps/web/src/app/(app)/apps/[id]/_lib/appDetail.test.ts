import { describe, expect, it } from "vitest";

import { chosenFile, connectsOnAdd, githubAppOf, orgFiles, pathOfSegments, signInLabel, skillNameOf, standaloneFiles, storeConnectsOnAdd, tabOfPath, tabsFor } from "./appDetail";

const file = (path: string) => ({ path, size: 1, sha256: path, mediaType: "text/markdown" });

const skill = (name: string, versions: ReadonlyArray<{ readonly version: number; readonly paths: ReadonlyArray<string> }>, current?: number, archived = false) => ({
    id: `id-${name}`,
    name,
    archived,
    ...(current === undefined ? {} : { current }),
    versions: versions.map((each) => ({ version: each.version, files: each.paths.map(file) })),
});

describe("앱 상세의 탭", () =>
{
    it("개요는 늘 서고, 권한은 다룰 것이 있을 때만, 파일은 파일이 있을 때만 파일 수와 함께 선다", () =>
    {
        expect(tabsFor({ permissions: false, files: undefined }).map((tab) => tab.label)).toEqual(["개요"]);
        expect(tabsFor({ permissions: true, files: 13 }).map((tab) => tab.label)).toEqual(["개요", "권한", "파일 · 13"]);
        expect(tabsFor({ permissions: false, files: 2 }).map((tab) => tab.tab)).toEqual(["overview", "files"]);
    });

    it("탭은 주소의 아래 마디다 — ?tab= 이 아니라 /permissions · /files/<경로> 로 읽는다", () =>
    {
        expect(["/apps/notion", "/apps/notion/permissions", "/apps/brief/files", "/apps/brief/files/skills/weekly/SKILL.md", "/apps/notion?tab=permissions"].map(tabOfPath))
            .toEqual(["overview", "permissions", "files", "files", "overview"]);
    });

    it("파일 경로의 마디는 풀어서 잇고, 마디가 없으면 연 파일이 없다", () =>
    {
        expect(pathOfSegments(["skills", "brief%20monday", "SKILL.md"])).toBe("skills/brief monday/SKILL.md");
        expect(pathOfSegments(["skills", "100%"])).toBe("skills/100%");
        expect(pathOfSegments([])).toBeUndefined();
        expect(pathOfSegments(undefined)).toBeUndefined();
    });
});

describe("앱 상세의 파일", () =>
{
    it("조직 앱의 나무는 보관하지 않은 스킬마다 지금 버전(없으면 가장 새 버전)의 파일을 skills/<이름>/ 아래에 둔다", () =>
    {
        const set = orgFiles("주간 브리핑", [
            skill("brief-monday", [{ version: 1, paths: ["SKILL.md"] }, { version: 2, paths: ["SKILL.md", "scripts/run.sh"] }], 1),
            skill("draft", [{ version: 1, paths: ["SKILL.md", "notes.md"] }]),
            skill("old", [{ version: 1, paths: ["SKILL.md"] }], 1, true),
        ]);

        expect(set.label).toBe("주간 브리핑 · 현재");
        expect(set.files.map((each) => [each.path, each.skill?.version])).toEqual([
            ["skills/brief-monday/SKILL.md", 1],
            ["skills/draft/notes.md", 1],
            ["skills/draft/SKILL.md", 1],
        ]);
    });

    it("독립 스킬의 파일도 같은 모양으로 skills/<이름>/ 아래에 선다", () =>
    {
        expect(standaloneFiles("weekly", 3, [{ path: "SKILL.md", content: "# 주간" }])).toEqual({ label: "weekly v3 · 현재", files: [{ path: "skills/weekly/SKILL.md", content: "# 주간" }] });
    });

    it("연 파일은 주소의 경로이고, 나무에 없거나 주지 않았으면 첫 SKILL.md, 그것도 없으면 첫 파일이다", () =>
    {
        const set = { label: "", files: [{ path: "README.md" }, { path: "skills/a/notes.md" }, { path: "skills/a/SKILL.md" }] };

        expect(chosenFile(set, "skills/a/notes.md")?.path).toBe("skills/a/notes.md");
        expect(chosenFile(set, "skills/zzz/SKILL.md")?.path).toBe("skills/a/SKILL.md");
        expect(chosenFile(set, undefined)?.path).toBe("skills/a/SKILL.md");
        expect(chosenFile({ label: "", files: [{ path: "README.md" }] }, undefined)?.path).toBe("README.md");
        expect(chosenFile({ label: "", files: [] }, undefined)).toBeUndefined();
    });

    it("스킬 폴더 안의 경로만 그 스킬의 것이다", () =>
    {
        expect(["skills/brief/SKILL.md", "skills/brief/scripts/run.sh", "skills/brief", "README.md", ".claude-plugin/plugin.json"].map(skillNameOf))
            .toEqual(["brief", "brief", undefined, undefined, undefined]);
    });
});

describe("커넥터 줄의 로그인", () =>
{
    it("지켜지지 않으면 필요 없음, 지켜지면 필요다. 상태를 모르면 카탈로그의 인증 방식을 따른다", () =>
    {
        expect(signInLabel({ protected: false })).toBe("필요 없음");
        expect(signInLabel({ protected: true })).toBe("필요");
        expect([signInLabel(undefined, "none"), signInLabel(undefined, "oauth"), signInLabel(undefined)]).toEqual(["필요 없음", "필요", undefined]);
    });
});

describe("추가한 뒤의 연결", () =>
{
    it("로그인으로 잇는 커넥터는 추가하자마자 로그인으로 가고, 연결이 필요 없으면 추가만 한다 — 실물 Claude 의 Add", () =>
    {
        expect(connectsOnAdd(["oauth"])).toBe(true);
        expect(connectsOnAdd([])).toBe(false);
    });

    it("스토어 앱은 이은 커넥터의 스캔이 로그인(oauth)을 읽었을 때만 추가하자마자 로그인으로 가고, 열린 서버이거나 모르면(unknown) 추가만 한다", () =>
    {
        expect(storeConnectsOnAdd("oauth")).toBe(true);
        expect(storeConnectsOnAdd("none")).toBe(false);
        expect(storeConnectsOnAdd("unknown")).toBe(false);
    });
});

describe("깃허브 앱 카드", () =>
{
    it("운영 카탈로그의 깃허브 커넥터 개요에만 서고, 같은 슬러그의 개발자 커넥터 · 다른 커넥터에는 서지 않는다", () =>
    {
        expect(githubAppOf({ slug: "github", owner: { kind: "platform" } })).toBe(true);
        expect(githubAppOf({ slug: "github", owner: { kind: "publisher" } })).toBe(false);
        expect(githubAppOf({ slug: "notion", owner: { kind: "platform" } })).toBe(false);
    });
});
