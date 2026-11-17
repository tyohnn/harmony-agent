import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { judgeClaudeMd, tightenBudget } from "./check-claude-md.mjs";

const lines = (count) => Array.from({ length: count }, (_, index) => `줄 ${index + 1}`).join("\n") + "\n";

const rule = (body) => `---\npaths:\n  - "apps/**"\n---\n\n${body}`;

describe("judgeClaudeMd", () =>
{
    it("뿌리 CLAUDE.md 가 120줄을 넘으면 실패한다", () =>
    {
        const atCap = judgeClaudeMd({ files: [{ path: "CLAUDE.md", text: lines(120) }], budget: {} });
        const over = judgeClaudeMd({ files: [{ path: "CLAUDE.md", text: lines(121) }], budget: {} });

        assert.deepEqual(atCap.errors, []);
        assert.equal(over.errors.length, 1);
        assert.match(over.errors[0], /CLAUDE\.md.*121.*120/);
    });

    it("뿌리 CLAUDE.md 의 상한은 대장으로 늘릴 수 없다", () =>
    {
        const result = judgeClaudeMd({ files: [{ path: "CLAUDE.md", text: lines(150) }], budget: { "CLAUDE.md": 200 } });

        assert.equal(result.errors.length, 1);
    });

    it("대장에 적힌 상한을 넘은 파일은 실패한다", () =>
    {
        const result = judgeClaudeMd({
            files: [{ path: "apps/advisor/CLAUDE.md", text: lines(301) }],
            budget: { "apps/advisor/CLAUDE.md": 300 },
        });

        assert.equal(result.errors.length, 1);
        assert.match(result.errors[0], /apps\/advisor\/CLAUDE\.md.*301.*300/);
    });

    it("대장에 없는 CLAUDE.md 와 규칙 파일은 200줄이 상한이다", () =>
    {
        const result = judgeClaudeMd({
            files: [
                { path: "apps/law/CLAUDE.md", text: lines(201) },
                { path: ".claude/rules/screens.md", text: rule(lines(200)) },
                { path: "apps/cmo/CLAUDE.md", text: lines(200) },
            ],
            budget: {},
        });

        assert.equal(result.errors.length, 2);
        assert.match(result.errors[0], /apps\/law\/CLAUDE\.md/);
        assert.match(result.errors[1], /\.claude\/rules\/screens\.md/);
    });

    it("상한보다 짧아진 파일은 상한을 내리라고 알린다", () =>
    {
        const result = judgeClaudeMd({
            files: [{ path: "apps/agent/CLAUDE.md", text: lines(700) }],
            budget: { "apps/agent/CLAUDE.md": 752 },
        });

        assert.deepEqual(result.errors, []);
        assert.equal(result.notices.length, 1);
        assert.match(result.notices[0], /apps\/agent\/CLAUDE\.md.*752.*700/);
    });

    it("헤더에 paths 가 없는 규칙 파일은 실패한다", () =>
    {
        const result = judgeClaudeMd({
            files: [
                { path: ".claude/rules/always.md", text: "# 항상 읽히는 규칙\n" },
                { path: ".claude/rules/empty.md", text: "---\npaths:\n---\n\n# 비어 있는 paths\n" },
                { path: ".claude/rules/scoped.md", text: rule("# 경로가 있는 규칙\n") },
            ],
            budget: {},
        });

        assert.equal(result.errors.length, 2);
        assert.match(result.errors[0], /always\.md.*paths/);
        assert.match(result.errors[1], /empty\.md.*paths/);
    });

    it("paths 가 빈 목록이면 실패하고, 윈도 줄바꿈과 주석 줄은 paths 를 가리지 않는다", () =>
    {
        const result = judgeClaudeMd({
            files: [
                { path: ".claude/rules/empty-list.md", text: "---\npaths: []\n---\n\n# 빈 목록\n" },
                { path: ".claude/rules/crlf.md", text: "---\r\npaths:\r\n  - \"apps/**\"\r\n---\r\n\r\n# 윈도 줄바꿈\r\n" },
                { path: ".claude/rules/commented.md", text: "---\npaths:\n  # 앱만\n  - \"apps/**\"\n---\n\n# 주석 줄\n" },
                { path: ".claude/rules/inline.md", text: "---\npaths: \"apps/**, packages/**\"\n---\n\n# 한 줄\n" },
            ],
            budget: {},
        });

        assert.equal(result.errors.length, 1);
        assert.match(result.errors[0], /empty-list\.md/);
    });

    it("대장에 있는데 사라진 파일은 대장에서 삭제하라고 알린다", () =>
    {
        const result = judgeClaudeMd({ files: [], budget: { "apps/gone/CLAUDE.md": 100 } });

        assert.deepEqual(result.errors, []);
        assert.equal(result.notices.length, 1);
        assert.match(result.notices[0], /apps\/gone\/CLAUDE\.md/);
    });
});

describe("tightenBudget", () =>
{
    it("대장을 다시 쓸 때 상한은 내려가기만 하고 새 줄을 더하지 않는다", () =>
    {
        const budget = tightenBudget({
            files: [
                { path: "apps/agent/CLAUDE.md", text: lines(700) },
                { path: "apps/admin/CLAUDE.md", text: lines(500) },
                { path: "apps/law/CLAUDE.md", text: lines(250) },
                { path: "packages/blocks/CLAUDE.md", text: lines(150) },
            ],
            budget: { "apps/agent/CLAUDE.md": 752, "apps/admin/CLAUDE.md": 440, "packages/blocks/CLAUDE.md": 206, "apps/gone/CLAUDE.md": 300 },
        });

        assert.deepEqual(budget, { "apps/agent/CLAUDE.md": 700, "apps/admin/CLAUDE.md": 440 });
    });
});
