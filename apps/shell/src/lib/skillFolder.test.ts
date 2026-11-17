import { describe, expect, it } from "vitest";

import { changesOf, pickFolder, sizeLabel } from "./skillFolder";

/**
 * 선택한 폴더를 스킬의 버전으로 올릴 모양(2026-11-07). 선택한 폴더의 이름을 떼고, 숨김 파일을 빼고, 크기를 미리 측정한다.
 */
const file = (webkitRelativePath: string, size = 10): { readonly webkitRelativePath: string; readonly name: string; readonly size: number } => ({ webkitRelativePath, name: webkitRelativePath.split("/").at(-1) ?? "", size });

describe("폴더 선택", () =>
{
    it("선택한 폴더의 이름을 떼어 폴더 안의 경로로 쓰고, 숨김 파일은 빼며 뺀 수를 센다", () =>
    {
        const picked = pickFolder([file("my-skill/SKILL.md"), file("my-skill/scripts/run.sh"), file("my-skill/.DS_Store"), file("my-skill/.git/HEAD")]);

        expect(picked).toMatchObject({ ok: true, skipped: 2, size: 20 });
        expect(picked.ok ? picked.files.map((each) => each.path) : []).toEqual(["SKILL.md", "scripts/run.sh"]);
    });

    it("맨 위에 SKILL.md 가 없거나 4MB 를 넘으면 업로드 전에 막는다", () =>
    {
        expect(pickFolder([file("my-skill/docs/SKILL.md")])).toEqual({ ok: false, reason: "맨 위에 SKILL.md가 있는 폴더를 선택해 주세요." });
        expect(pickFolder([file("my-skill/SKILL.md", 3 * 1024 * 1024), file("my-skill/big.bin", 2 * 1024 * 1024)])).toEqual({ ok: false, reason: "스킬 폴더는 모두 합쳐 4MB까지 업로드할 수 있어요." });
    });
});

describe("버전 비교", () =>
{
    it("앞 버전과 경로별 해시를 비교하고, 첫 버전에는 바뀜을 달지 않는다", () =>
    {
        const before = [{ path: "SKILL.md", sha256: "a" }, { path: "old.md", sha256: "b" }];
        const after = [{ path: "SKILL.md", sha256: "c" }, { path: "new.md", sha256: "d" }];

        expect([...changesOf(before, after)]).toEqual([["SKILL.md", "changed"], ["new.md", "added"], ["old.md", "removed"]]);
        expect(changesOf(undefined, after).size).toBe(0);
    });

    it("크기는 B · KB · MB 로 읽는다", () =>
    {
        expect([sizeLabel(512), sizeLabel(2048), sizeLabel(3 * 1024 * 1024)]).toEqual(["512B", "2.0KB", "3.0MB"]);
    });
});
