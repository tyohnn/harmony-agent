import { describe, expect, it } from "vitest";

import { environmentIssues, memoryOf } from "./environment";
import { ENVIRONMENT_PRESETS, presetById, presetDraft } from "./environment-presets";
import { skillFilter } from "./skills";

describe("환경 프리셋 카탈로그", () =>
{
    it("프리셋은 문서 · 개발 · 그래픽 · 영상 넷이고 번호가 겹치지 않는다", () =>
    {
        expect(ENVIRONMENT_PRESETS.map((preset) => preset.name)).toEqual(["문서", "개발", "그래픽", "영상"]);
        expect(new Set(ENVIRONMENT_PRESETS.map((preset) => preset.id)).size).toBe(4);
    });

    it("프리셋의 사양은 문서 2 · 4GB, 개발 4 · 8GB, 그래픽 4 · 8GB, 영상 8 · 16GB 이다", () =>
    {
        const specs = ENVIRONMENT_PRESETS.map((preset) => [preset.draft.computer.resources.vcpus, memoryOf(preset.draft.computer.resources) / 1024]);

        expect(specs).toEqual([[2, 4], [4, 8], [4, 8], [8, 16]]);
    });

    it("모든 프리셋이 환경의 검사를 지난다", () =>
    {
        for (const preset of ENVIRONMENT_PRESETS)
        {
            expect(environmentIssues({ name: preset.name, ...preset.draft }), preset.id).toEqual([]);
        }
    });

    it("패키지를 미리 까는 프리셋은 패키지 관리자를 허용하고 호스트는 비워 둔다", () =>
    {
        for (const preset of ENVIRONMENT_PRESETS)
        {
            expect(preset.draft.config.networking, preset.id).toEqual({ type: "limited", allowed_hosts: [], allow_package_managers: true, allow_mcp_servers: true });
        }
    });

    it("모든 프리셋이 한글 글꼴을 깔거나 글꼴이 필요 없는 개발이다", () =>
    {
        const withFonts = ENVIRONMENT_PRESETS.filter((preset) => preset.draft.config.packages?.apt?.includes("fonts-noto-cjk") === true).map((preset) => preset.id);

        expect(withFonts).toEqual(["docs", "graphics", "video"]);
    });

    it("영상 프리셋만 차례가 끝나면 곧바로 멈춘다", () =>
    {
        expect(ENVIRONMENT_PRESETS.filter((preset) => preset.stopAfterTurn).map((preset) => preset.id)).toEqual(["video"]);
    });

    it("문서 프리셋은 SDK 의 문서 스킬과 짝이고, 영상 프리셋은 Remotion 앱 스킬을 찾는다", () =>
    {
        expect(presetById("docs")?.skills.map((skill) => skill.skill_id)).toEqual(["docx", "pptx", "xlsx", "pdf"]);
        expect(skillFilter(presetById("docs")?.skills ?? [], []).skills).toEqual(["docx", "pptx", "xlsx", "pdf"]);
        expect(presetById("video")?.appSkillNames).toEqual(["remotion"]);
    });

    it("복사한 초안은 이름을 주지 않으면 프리셋 이름이고, 고쳐도 원본이 바뀌지 않는다", () =>
    {
        const copy = presetDraft("docs");

        expect(copy?.name).toBe("문서");

        (copy?.config.packages?.pip as Array<string> | undefined)?.push("pandas");

        expect(presetById("docs")?.draft.config.packages?.pip).not.toContain("pandas");
        expect(presetDraft("docs", "우리 문서")?.name).toBe("우리 문서");
    });

    it("모르는 프리셋은 초안이 없다", () =>
    {
        expect(presetDraft("gpu")).toBeUndefined();
    });
});
