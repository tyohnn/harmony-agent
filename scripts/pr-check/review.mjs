/**
 * 리뷰어의 보고를 `.pr-check/reviews/<리뷰어>.json` 에 남기는 꼴과 그 판정이다. 보고서(`report.mjs`)가 읽는다.
 *
 * 리뷰어는 텍스트로 보고하고, 호출한 쪽이 그 텍스트를 아래 형식의 JSON 으로 옮겨 `npm run pr:review -- record` 로 남긴다.
 *
 *   { "summary": "구조 ✗1 · … · 클린 코드 △1",
 *     "findings": [
 *       { "mark": "✗", "where": "apps/web/src/x.ts:42", "finding": "…", "fix": "…" },
 *       { "mark": "△", "where": "…", "finding": "…", "fix": "…",
 *         "question": "…할까요?", "options": [{ "label": "고친다", "consequence": "…" }, { "label": "둔다", "consequence": "…" }],
 *         "recommended": 0, "why": "…" } ] }
 *
 * 리뷰어가 볼 것이 없었으면(화면 문구가 바뀌지 않았다 등) `{ "notApplicable": "이유" }` 하나만 남긴다. 빈칸으로 두지 않는다.
 */

/** 보고서가 아는 리뷰어다. 턴이 보고서의 줄 차례다 */
export const REVIEWERS = {
    convention: { label: "규약 리뷰어", source: ".claude/agents/convention-reviewer.md" },
    security: { label: "보안 리뷰어", source: ".claude/agents/security-reviewer.md" },
    "security-review": { label: "내장 /security-review", source: "내장 스킬 security-review" },
    "ux-writing": { label: "화면 문구 리뷰어", source: ".claude/agents/ux-writing-reviewer.md" },
};

export const MARKS = ["✗", "△"];

const text = (value, name) =>
{
    if (typeof value !== "string" || value.trim() === "")
    {
        throw new Error(`${name}: 비어 있어요`);
    }

    return value.trim();
};

/**
 * 정하지 않은 △ 는 사람에게 묻는 카드로 선다. 질문과 선택지 둘 이상과 추천 하나가 없으면 카드를 세울 수 없으므로 받지 않는다
 */
const decision = (finding, label) =>
{
    const options = Array.isArray(finding.options) ? finding.options : [];

    if (options.length < 2 || options.length > 4)
    {
        throw new Error(`${label}: 정할 △ 의 options 는 둘에서 넷이에요`);
    }

    if (!Number.isInteger(finding.recommended) || finding.recommended < 0 || finding.recommended >= options.length)
    {
        throw new Error(`${label}: recommended 가 options 의 번호(0부터)가 아니에요`);
    }

    return {
        question: text(finding.question, `${label} question`),
        options: options.map((option, index) => ({ label: text(option?.label, `${label} options[${index}].label`), consequence: text(option?.consequence, `${label} options[${index}].consequence`) })),
        recommended: finding.recommended,
        why: typeof finding.why === "string" && finding.why.trim() !== "" ? finding.why.trim() : undefined,
    };
};

/**
 * 호출한 쪽이 옮긴 보고를 검사해 남길 꼴로 다듬는다. 지적에는 1부터 번호를 붙인다
 *
 * @param {string} reviewer `REVIEWERS` 의 키
 * @param {unknown} input 옮긴 보고
 * @param {{ fingerprint: string, recordedAt: string }} stamp 검토한 코드의 지문과 남긴 때
 */
export const parseReview = (reviewer, input, stamp) =>
{
    // `in` 은 프로토타입까지 보아 constructor 같은 이름도 지나가므로 제 속성만 본다
    if (!Object.hasOwn(REVIEWERS, reviewer))
    {
        throw new Error(`모르는 리뷰어예요: ${reviewer}. 쓸 수 있는 이름은 ${Object.keys(REVIEWERS).join(" · ")} 예요.`);
    }

    if (input === null || typeof input !== "object")
    {
        throw new Error("보고가 JSON 객체가 아니에요");
    }

    if ("notApplicable" in input)
    {
        return { reviewer, ...stamp, notApplicable: text(input.notApplicable, "notApplicable"), findings: [] };
    }

    const findings = (Array.isArray(input.findings) ? input.findings : []).map((finding, index) =>
    {
        const no = index + 1;
        const label = `findings[${index}]`;

        if (!MARKS.includes(finding?.mark))
        {
            throw new Error(`${label}: mark 는 ✗ 나 △ 예요(받은 것: ${finding?.mark})`);
        }

        const resolution = typeof finding.resolution === "string" && finding.resolution.trim() !== "" ? finding.resolution.trim() : undefined;
        const base = {
            no,
            mark: finding.mark,
            where: text(finding.where, `${label} where`),
            finding: text(finding.finding, `${label} finding`),
            fix: typeof finding.fix === "string" && finding.fix.trim() !== "" ? finding.fix.trim() : undefined,
            resolution,
        };

        return finding.mark === "△" && resolution === undefined ? { ...base, ...decision(finding, label) } : base;
    });

    return { reviewer, ...stamp, summary: typeof input.summary === "string" ? input.summary.trim() : undefined, findings };
};

/** 지적 하나를 처리했다고 적는다. 다른 지적은 그대로다 */
export const resolveFinding = (review, no, resolution) =>
{
    if (!review.findings.some((finding) => finding.no === no))
    {
        throw new Error(`${REVIEWERS[review.reviewer]?.label ?? review.reviewer} 에 ${no}번 지적이 없어요`);
    }

    return { ...review, findings: review.findings.map((finding) => (finding.no === no ? { ...finding, resolution: text(resolution, "처리 내용") } : finding)) };
};

/** 아직 남은 지적이다. ✗ 는 고칠 것, △ 는 사람이 정할 것이다 */
export const openFindings = (review) => review.findings.filter((finding) => finding.resolution === undefined);
