import { describe, expect, it } from "vitest";

import { closeness, dropDuplicateFacts, finishedContent, namedPlan, planFacts, proposalPath, slugOf, typeOf, withFrontmatter, type CompileFile, type FilePlan } from "./memory-compile";
import { frontmatterOf, isMemoryFile, type MemoryPlace } from "./memory-folder";

/**
 * 정리(compile)의 순수한 몫(2026-11-06). 모델이 뽑은 사실을 믿지 않고 다시 확인한다: 쓸 수 있는 위치만 남기고, 고칠 파일을 선택하거나 새 파일을 만들며,
 * 쓴 텍스트의 frontmatter 를 채운다.
 */
const project: MemoryPlace = { kind: "project", root: "/memories/project", space: { kind: "project", projectId: "p" } };
const agent: MemoryPlace = { kind: "agent", root: "/memories/agent", space: { kind: "agent", instanceId: "카피" } };

const files = new Map<string, ReadonlyArray<CompileFile>>([
    ["/memories/project", [{ path: "memory/MEMORY.md" }, { path: "memory/deadline.md", meta: { name: "캠페인 마감", description: "캠페인 마감 날짜와 이유", type: "decision" } }]],
    ["/memories/agent", [{ path: "memory/tone.md", meta: { name: "보고서 말투", description: "보고서를 쓰는 말투" } }]],
]);

describe("뽑은 사실을 파일마다 모은다", () =>
{
    it("고칠 파일을 선택하면 그 파일에, 선택하지 않으면 낱말이 가장 많이 겹치는 파일에, 겹치는 것이 없으면 새 파일에 모은다", () =>
    {
        const plans = planFacts([
            { place: "/memories/project", claim: "캠페인 마감은 금요일로 미뤘다", type: "decision" },
            { place: "/memories/project", claim: "로고는 파란색", type: "entity", name: "로고 색", description: "로고의 색과 이유" },
            { place: "/memories/agent", claim: "표 대신 목록을 쓴다", type: "feedback", file: "/memories/agent/tone.md" },
        ], [project, agent], files);

        expect(plans.map((plan) => [plan.place.root, plan.path, plan.existing, plan.claims])).toEqual([
            ["/memories/project", "memory/deadline.md", true, ["캠페인 마감은 금요일로 미뤘다"]],
            ["/memories/project", "memory/로고-색.md", false, ["로고는 파란색"]],
            ["/memories/agent", "memory/tone.md", true, ["표 대신 목록을 쓴다"]],
        ]);
        expect(plans[0]).toMatchObject({ name: "캠페인 마감", description: "캠페인 마감 날짜와 이유", type: "decision" });
        expect(plans[1]).toMatchObject({ name: "로고 색", description: "로고의 색과 이유", type: "entity" });
    });

    it("쓸 수 있는 위치가 아닌 사실과 빈 사실은 버린다. 청중을 넘는 위치는 모델이 선택해도 쓰지 않는다", () =>
    {
        expect(planFacts([
            { place: "/memories/agent", claim: "비공개 채널에서 들은 것", type: "entity" },
            { place: "/memories/project", claim: "   ", type: "entity" },
            { place: "/memories/team/남의팀", claim: "다른 팀", type: "entity" },
        ], [project], files)).toEqual([]);
    });

    it("팀 · 프로젝트의 MEMORY.md 는 코디네이터의 몫이고 에이전트의 MEMORY.md 는 모든 대화에 담기므로 다른 파일로 보낸다. DM 의 MEMORY.md 는 정리기가 고친다", () =>
    {
        const dm: MemoryPlace = { kind: "dm", root: "/memories/dm", space: { kind: "dm", instanceId: "카피", userId: "u" } };
        const [toProject] = planFacts([{ place: "/memories/project", claim: "회의는 월요일", type: "project", file: "/memories/project/MEMORY.md" }], [project], files);
        const [toAgent] = planFacts([{ place: "/memories/agent", claim: "짧게 답한다", type: "feedback", file: "/memories/agent/MEMORY.md" }], [agent], files);
        const [toDm] = planFacts([{ place: "/memories/dm", claim: "보고는 아침에", type: "feedback", file: "/memories/dm/MEMORY.md" }], [dm], new Map([["/memories/dm", [{ path: "memory/MEMORY.md" }]]]));

        expect(toProject?.path).not.toBe("memory/MEMORY.md");
        expect(toAgent?.path).not.toBe("memory/MEMORY.md");
        expect(toDm?.path).toBe("memory/MEMORY.md");
    });

    it("새 파일의 경로가 겹치면 뒤에 수를 붙이고, 같은 파일로 가는 사실은 한 계획에 모은다", () =>
    {
        const plans = planFacts([
            { place: "/memories/project", claim: "가", type: "entity", name: "새것" },
            { place: "/memories/project", claim: "나", type: "entity", file: "/memories/project/새것.md" },
            { place: "/memories/project", claim: "다", type: "entity", name: "deadline" },
        ], [project], files);

        expect(plans.map((plan) => [plan.path, plan.claims])).toEqual([["memory/새것.md", ["가", "나"]], ["memory/deadline.md", ["다"]]]);
    });
});

describe("이름 짓기와 한 번에 쓰기(2026-11-12 실물 시험의 ④ ⑤)", () =>
{
    it("같은 날것에서 같은 이름의 새 파일로 가는 사실은 따로 -2 파일을 세우지 않고 한 계획에 모은다", () =>
    {
        const plans = planFacts([
            { place: "/memories/project", claim: "로고는 파란색이다", type: "entity", name: "로고" },
            { place: "/memories/project", claim: "로고의 여백은 8픽셀이다", type: "entity", name: "로고" },
        ], [project], files);

        expect(plans.map((plan) => [plan.path, plan.claims])).toEqual([["memory/로고.md", ["로고는 파란색이다", "로고의 여백은 8픽셀이다"]]]);
    });

    it("이름 없이 온 새 사실은 이름을 짓지 않은 계획이고, 설명은 「…에 대해 배운 것」이 아니라 첫 사실이다", () =>
    {
        const [plan] = planFacts([{ place: "/memories/project", claim: "출시 행사는 서울 성수동에서 연다", type: "project" }], [project], files);

        expect(plan).toMatchObject({ named: false, existing: false, description: "출시 행사는 서울 성수동에서 연다" });
        expect(plan?.description).not.toContain("에 대해 배운 것");
    });

    it("이름을 짓지 않은 새 파일은 고쳐 쓴 텍스트의 frontmatter 에 모델이 지은 이름과 설명으로 바뀌고 경로도 그 이름을 따른다. 겹치면 수를 붙인다", () =>
    {
        const [plan] = planFacts([{ place: "/memories/project", claim: "출시 행사는 서울 성수동에서 연다", type: "project" }], [project], files);
        const content = "---\nname: 출시 행사\ndescription: 출시 행사의 장소와 때\n---\n\n- 서울 성수동에서 연다\n";

        if (plan === undefined)
        {
            throw new Error("계획이 서지 않았다");
        }

        expect(namedPlan(plan, content, new Set([plan.path]))).toMatchObject({ name: "출시 행사", description: "출시 행사의 장소와 때", path: "memory/출시-행사.md", named: true });
        expect(namedPlan(plan, content, new Set([plan.path, "memory/출시-행사.md"])).path).toBe("memory/출시-행사-2.md");
        expect(finishedContent(namedPlan(plan, content, new Set()), content)).toContain("name: 출시 행사");
    });

    it("모델이 이름을 짓지 않았거나, 이름이 있던 계획 · 이미 있는 파일이면 계획을 바꾸지 않는다", () =>
    {
        const [unnamed, named, existing] = planFacts([
            { place: "/memories/project", claim: "출시 행사는 서울 성수동에서 연다", type: "project" },
            { place: "/memories/project", claim: "로고는 파란색", type: "entity", name: "로고 색" },
            { place: "/memories/project", claim: "캠페인 마감은 금요일", type: "decision", file: "/memories/project/deadline.md" },
        ], [project], files);
        const renamed = "---\nname: 다른 이름\n---\n- 글\n";

        for (const plan of [named, existing])
        {
            expect(plan === undefined ? undefined : namedPlan(plan, renamed, new Set())).toBe(plan);
        }

        expect(unnamed === undefined ? undefined : namedPlan(unnamed, "- 글만 있다", new Set())).toBe(unnamed);
    });
});

describe("쓸 텍스트", () =>
{
    const plan: FilePlan = { place: project, path: "memory/logo.md", existing: false, name: "로고 색", description: "로고의 색", type: "entity", claims: ["로고는 파란색"], named: true };

    it("frontmatter 가 없으면 계획의 name · description · type 을 달고, 이미 적은 칸은 둔다", () =>
    {
        const written = finishedContent(plan, "로고는 파란색이다.") ?? "";

        expect(frontmatterOf(written)).toEqual({ name: "로고 색", description: "로고의 색", type: "entity" });
        expect(frontmatterOf(withFrontmatter("---\nname: 내 이름\n---\n본문", { name: "다른 이름", description: "설명: 콜론" }))).toEqual({ name: "내 이름", description: "설명: 콜론" });
    });

    it("빈 텍스트와 상한을 넘는 텍스트는 쓰지 않고, MEMORY.md 에는 frontmatter 를 달지 않는다", () =>
    {
        expect(finishedContent(plan, "  ")).toBeUndefined();
        expect(finishedContent(plan, "가".repeat(40_000))).toBeUndefined();
        expect(finishedContent({ ...plan, path: "memory/MEMORY.md" }, "- 핵심")).toBe("- 핵심");
    });

    it("충돌의 제안은 같은 공간의 숨은 폴더에 두어 목록에 서지 않는다", () =>
    {
        const path = proposalPath("memory/deadline.md", "1234567890");

        expect(path).toBe("memory/.contested/deadline-12345678.md");
        expect(isMemoryFile(path)).toBe(false);
        expect(isMemoryFile("memory/PROFILE.md")).toBe(false);
    });

    it("파일 이름은 글자 · 숫자만 하이픈으로 잇고, 모르는 type 은 reference 로 둔다", () =>
    {
        expect(slugOf("캠페인 마감: 금요일!")).toBe("캠페인-마감-금요일");
        expect(slugOf("!!!")).toBe("note");
        expect(typeOf("decision")).toBe("decision");
        expect(typeOf("mood")).toBe("reference");
        expect(closeness("캠페인 마감", { path: "memory/x.md", meta: { name: "캠페인 마감" } })).toBe(1);
    });
});

describe("겹치는 사실을 버린다", () =>
{
    const dm: MemoryPlace = { kind: "dm", root: "/memories/dm", space: { kind: "dm", instanceId: "카피", userId: "나" } };

    it("그 위치의 MEMORY.md 에 이미 적힌 사실은 새 파일로 만들지 않는다. 띄어쓰기 · 문장부호 · 조사 앞뒤가 달라도 같은 사실이다", () =>
    {
        const facts = dropDuplicateFacts([
            { place: "/memories/project", claim: "이 고객은 계약서를 PDF로만 받는다.", type: "entity" },
            { place: "/memories/project", claim: "납기는 매월 말일이다", type: "decision" },
        ], new Map([["/memories/project", "# 핵심 메모리\n- 이 고객은 계약서를 PDF 로만 받는다. (김지수, 2026-11-06)"]]));

        expect(facts.map((fact) => fact.claim)).toEqual(["납기는 매월 말일이다"]);
    });

    it("같은 날것에서 같은 위치에 같은 사실이 둘 나오면 하나만 남긴다", () =>
    {
        expect(dropDuplicateFacts([
            { place: "/memories/project", claim: "마감은 금요일", type: "decision" },
            { place: "/memories/project", claim: "마감은 금요일.", type: "decision" },
        ], new Map())).toHaveLength(1);
    });

    it("짧은 사실이나 긴 사실에 묻히는 일솜씨는 버리지 않는다", () =>
    {
        const facts = dropDuplicateFacts([
            { place: "/memories/project", claim: "테스트를 먼저 실행한 뒤 올린다는 약속은 이 프로젝트의 배포 규칙이다", type: "decision" },
            { place: "/memories/agent", claim: "테스트를 먼저 실행한다", type: "feedback" },
            { place: "/memories/project", claim: "금요일", type: "decision" },
        ], new Map([["/memories/project", "# 핵심\n- 매주 금요일 오후에 모인다"]]));

        expect(facts.map((fact) => fact.claim)).toEqual(["테스트를 먼저 실행한 뒤 올린다는 약속은 이 프로젝트의 배포 규칙이다", "테스트를 먼저 실행한다", "금요일"]);
    });
});
