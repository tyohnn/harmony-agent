import type { GeneralField, KeyedChanges, MemberField, Template, TemplateDiff } from "@os-playground/agents";

/**
 * 버전 내력의 차이를 화면의 줄로 옮긴다. 렌더링됨은 도메인의 차이(`diffTemplates`)를 단락마다 「더함 · 뺌 · 바뀜」 줄로 펴고,
 * 원본은 두 버전의 JSON 을 줄 단위로 비교한 통합 차이(tyohnn 의 DiffView 가 그린다)다.
 *
 * ⚠ 팀원 · 일정은 키로 비교하므로 줄의 이름은 키가 아니라 역할로 적는다. 뺀 팀원은 앞 버전에서, 나머지는 뒤 버전에서 역할을 찾는다.
 * ⚠ 원본의 차이는 바뀐 줄 앞뒤로 세 줄만 남기고 나머지는 덩어리 헤더(`@@ -a,b +c,d @@`)로 접는다.
 */
export type ChangeKind = "added" | "removed" | "changed";

export interface ChangeRow
{
    readonly change: ChangeKind;
    readonly label: string;
    /** 바뀐 칸이나 전과 후 */
    readonly detail?: string;
}

export interface ChangeSection
{
    readonly title: string;
    readonly rows: ReadonlyArray<ChangeRow>;
}

const MEMBER_FIELDS: Readonly<Record<MemberField, string>> = { role: "역할", agent: "정의", initialMessage: "첫 메시지", budgetUsd: "예산" };

const GENERAL_LABELS: Readonly<Record<GeneralField, string>> = { name: "이름", description: "설명", purpose: "목적" };

const roleIn = (template: Template, key: string): string => template.members.find((member) => member.key === key)?.role ?? key;

const keyedRows = (changes: KeyedChanges, label: (key: string, change: ChangeKind) => string): ReadonlyArray<ChangeRow> => [
    ...changes.added.map((key) => ({ change: "added" as const, label: label(key, "added") })),
    ...changes.removed.map((key) => ({ change: "removed" as const, label: label(key, "removed") })),
    ...changes.changed.map((key) => ({ change: "changed" as const, label: label(key, "changed") })),
];

const quote = (text: string | undefined): string => (text === undefined || text === "" ? "비어 있음" : `「${text}」`);

/** 차이를 단락마다 줄로 편다. 바뀐 것이 없는 단락은 빼고, 모두 비면 빈 목록이다 */
export const changeSections = (diff: TemplateDiff, before: Template, after: Template): ReadonlyArray<ChangeSection> =>
{
    const member = (key: string, change: ChangeKind): string => roleIn(change === "removed" ? before : after, key);
    const sections: ReadonlyArray<ChangeSection> = [
        {
            title: "일반",
            rows: diff.general.map((field) => ({
                change: "changed" as const,
                label: GENERAL_LABELS[field],
                detail: `${quote(before[field])} → ${quote(after[field])}`,
            })),
        },
        {
            title: "팀원",
            rows: [
                ...diff.members.added.map((key) => ({ change: "added" as const, label: member(key, "added") })),
                ...diff.members.removed.map((key) => ({ change: "removed" as const, label: member(key, "removed") })),
                ...diff.members.changed.map((row) => ({ change: "changed" as const, label: member(row.key, "changed"), detail: row.fields.map((field) => MEMBER_FIELDS[field]).join(" · ") })),
                ...(diff.lead === undefined
                    ? []
                    : [{ change: "changed" as const, label: "팀 코디네이터", detail: `${diff.lead.before === undefined ? "없음" : roleIn(before, diff.lead.before)} → ${diff.lead.after === undefined ? "없음" : roleIn(after, diff.lead.after)}` }]), // ux-writing: 「콘텐츠 기획자 → 소셜 담당」을 짓는 식이고 undefined 는 코드다
            ],
        },
        { title: "일정", rows: keyedRows(diff.schedules, member) },
        { title: "팀 공간 템플릿", rows: keyedRows(diff.space, (path) => path) },
        {
            title: "프로젝트 템플릿",
            rows: [
                ...keyedRows(diff.project.folders, (folder) => `${folder}/`),
                ...keyedRows(diff.project.files, (path) => path),
                ...(diff.project.purpose ? [{ change: "changed" as const, label: "목적", detail: `${quote(before.project.purpose)} → ${quote(after.project.purpose)}` }] : []),
                ...(diff.project.firstMessage ? [{ change: "changed" as const, label: "첫 메시지" }] : []),
                ...keyedRows(diff.project.schedules, (key) => `일정 · ${roleIn(after, key.split(" ")[0] ?? key)} ${key.split(" ").slice(1, 6).join(" ")}`),
            ],
        },
        { title: "필요한 앱", rows: keyedRows(diff.apps, (appId) => appId) },
        { title: "승인 자리", rows: keyedRows(diff.approvals, (key, change) => (change === "removed" ? before : after).approvals.find((slot) => slot.key === key)?.label ?? key) },
        { title: "채울 칸", rows: keyedRows(diff.variables, (name, change) => (change === "removed" ? before : after).variables.find((variable) => variable.name === name)?.label ?? name) },
    ];

    return sections.filter((section) => section.rows.length > 0);
};

export type RawLine =
    | { readonly kind: "hunk"; readonly text: string }
    | { readonly kind: "context" | "add" | "del"; readonly old?: number; readonly new?: number; readonly text: string };

type Op = { readonly kind: "context" | "add" | "del"; readonly text: string };

/** 가장 긴 공통 줄(LCS)로 두 텍스트의 줄을 맞춘다. 템플릿 JSON 은 수백 줄이라 표 하나로 충분하다 */
const align = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): ReadonlyArray<Op> =>
{
    const rows = before.length + 1;
    const cols = after.length + 1;
    const table = new Uint32Array(rows * cols);

    for (let i = before.length - 1; i >= 0; i -= 1)
    {
        for (let j = after.length - 1; j >= 0; j -= 1)
        {
            table[i * cols + j] = before[i] === after[j] ? (table[(i + 1) * cols + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * cols + j] ?? 0, table[i * cols + j + 1] ?? 0);
        }
    }

    const ops: Array<Op> = [];
    let i = 0;
    let j = 0;

    while (i < before.length || j < after.length)
    {
        if (i < before.length && j < after.length && before[i] === after[j])
        {
            ops.push({ kind: "context", text: before[i] ?? "" });
            i += 1;
            j += 1;
        }
        else if (i < before.length && (j >= after.length || (table[(i + 1) * cols + j] ?? 0) >= (table[i * cols + j + 1] ?? 0)))
        {
            ops.push({ kind: "del", text: before[i] ?? "" });
            i += 1;
        }
        else
        {
            ops.push({ kind: "add", text: after[j] ?? "" });
            j += 1;
        }
    }

    return ops;
};

/**
 * 두 텍스트의 통합 차이. 줄마다 앞 · 뒤 줄 번호를 달고, 바뀐 줄에서 `context` 줄 넘게 떨어진 같은 줄은 덩어리 헤더로 접는다.
 * 같은 텍스트면 빈 목록이다.
 */
export const lineDiff = (before: string, after: string, context = 3): ReadonlyArray<RawLine> =>
{
    const ops = align(before.split("\n"), after.split("\n"));
    const numbered: Array<{ readonly op: Op; readonly old: number; readonly new: number }> = [];
    let oldLine = 1;
    let newLine = 1;

    for (const op of ops)
    {
        numbered.push({ op, old: oldLine, new: newLine });
        oldLine += op.kind === "add" ? 0 : 1;
        newLine += op.kind === "del" ? 0 : 1;
    }

    const changed = numbered.flatMap((row, index) => (row.op.kind === "context" ? [] : [index]));

    if (changed.length === 0)
    {
        return [];
    }

    const keep = new Set(changed.flatMap((index) => Array.from({ length: context * 2 + 1 }, (_, offset) => index - context + offset)));
    const lines: Array<RawLine> = [];

    for (const [index, row] of numbered.entries())
    {
        if (!keep.has(index))
        {
            continue;
        }

        if (index === 0 || !keep.has(index - 1))
        {
            const end = numbered.findIndex((other, at) => at > index && !keep.has(at));
            const span = numbered.slice(index, end === -1 ? undefined : end);
            const olds = span.filter((item) => item.op.kind !== "add").length;
            const news = span.filter((item) => item.op.kind !== "del").length;

            lines.push({ kind: "hunk", text: `@@ -${row.old},${olds} +${row.new},${news} @@` });
        }

        lines.push(row.op.kind === "add"
            ? { kind: "add", new: row.new, text: row.op.text }
            : row.op.kind === "del"
                ? { kind: "del", old: row.old, text: row.op.text }
                : { kind: "context", old: row.old, new: row.new, text: row.op.text });
    }

    return lines;
};
