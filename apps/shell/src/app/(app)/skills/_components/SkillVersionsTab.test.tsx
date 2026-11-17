import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { SkillDetail, SkillVersionRow } from "@/lib/skillsApi";

// 액션은 서버 모듈이라 이 시험에서는 호출하지 않는다(처음 그린 모습만 확인한다)
vi.mock("@/app/(app)/_lib/skillActions", () => ({ addSkillVersionAction: vi.fn(), decideSkillVersionAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const { SkillVersionsTab } = await import("./SkillVersionsTab");

const FILES = [{ path: "SKILL.md", size: 10, sha256: "a", mediaType: "text/markdown" }];
const REVIEWED_AT = "2026-11-12T00:00:00.000Z";

const version = (patch: Partial<SkillVersionRow> & Pick<SkillVersionRow, "version">): SkillVersionRow => ({
    status: "approved",
    description: "설명",
    content: "---\nname: korean-commit\n---\n",
    files: FILES,
    authoredBy: { type: "user", userId: "u1", name: "김지수" },
    authoredAt: REVIEWED_AT,
    ...patch,
});

const detail = (versions: ReadonlyArray<SkillVersionRow>, archived = false): SkillDetail => ({
    id: "s1",
    name: "korean-commit",
    archived,
    createdAt: REVIEWED_AT,
    current: 1,
    pending: 1,
    createdBy: "김지수",
    versions,
});

const render = (value: SkillDetail): string => renderToStaticMarkup(<SkillVersionsTab detail={value} />);

describe("스킬의 버전 탭", () =>
{
    const reviewed = detail([
        version({ version: 1, review: { status: "passed", summary: "안전해요.", findings: [], reviewer: "claude-sonnet-5-5", reviewedAt: REVIEWED_AT } }),
        version({
            version: 2,
            status: "proposed",
            authoredBy: { type: "instance", instanceId: "agent", name: "카피" },
            review: { status: "flagged", summary: "환경 변수를 밖으로 보내라는 내용이 있어요.", findings: [{ path: "SKILL.md", severity: "high", reason: "API 키를 외부 주소로 보내라고 해요." }], reviewer: "claude-sonnet-5-5", reviewedAt: REVIEWED_AT },
        }),
    ]);

    it("버전마다 리뷰어의 점검 결과를 배지로 보인다", () =>
    {
        const html = render(reviewed);

        expect(html).toMatch(/data-version="1"[\s\S]*?data-review="passed"[^>]*>[\s\S]*?점검 통과/);
        expect(html).toMatch(/data-version="2"[\s\S]*?data-review="flagged"[^>]*>[\s\S]*?점검 걸림/);
    });

    it("걸린 제안에는 이유와 다음 걸음을 적고 승인 · 거절 버튼을 둔다", () =>
    {
        const html = render(reviewed);

        expect(html).toContain("버전 2 점검 결과");
        expect(html).toContain("API 키를 외부 주소로 보내라고 해요.");
        expect(html).toContain("내용을 확인하고 승인하거나 거절해 주세요.");
        expect(html).toContain("버전 2 승인");
        expect(html).toContain("버전 2 거절");
    });

    it("보관한 스킬에는 새 버전 업로드와 승인 · 거절 버튼을 두지 않는다", () =>
    {
        const html = render({ ...reviewed, archived: true });

        expect(html).not.toContain("새 버전 업로드");
        expect(html).not.toContain("버전 2 승인");
    });
});
