import { metadataEntryIssues, type Hosting, type MetadataIssueKind } from "@os-playground/agents";

/**
 * 환경 양식의 호스팅과 메타데이터 줄. 열쇠와 값을 줄로 받고, 도메인의 검사(`metadataEntryIssues`)로 줄마다 고칠 곳을 문구로 옮긴다.
 *
 * ⚠ 메타데이터는 `Record` 로 저장해서 겹친 열쇠가 합쳐진다. 그래서 보내기 전에 줄을 먼저 재고, 걸리면 보내지 않는다.
 * ⚠ 줄 하나에 고칠 곳이 둘이면 첫째만 보인다(열쇠를 먼저 고치게 한다).
 */
export interface MetadataRow
{
    readonly key: string;
    readonly value: string;
}

const TEXT: Readonly<Record<MetadataIssueKind, string>> = {
    empty_metadata_key: "열쇠를 적어 주세요.",
    invalid_metadata_key: "열쇠는 영문과 숫자로 시작하고 영문 · 숫자 · _ . : - 만 써서 64자까지 적어 주세요.",
    duplicate_metadata_key: "같은 열쇠를 두 번 적었어요.",
    metadata_value_too_long: "값은 512자까지 적을 수 있어요.",
    too_many_metadata: "메타데이터는 16개까지 적을 수 있어요.",
};

export const metadataIssueText = (kind: MetadataIssueKind): string => TEXT[kind];

/** 줄마다의 고칠 곳(줄 차례 → 문구)과, 줄 수의 한도에 걸렸을 때의 문구 */
export interface MetadataFormIssues
{
    readonly rows: ReadonlyMap<number, string>;
    readonly total?: string;
}

export const metadataRowIssues = (rows: ReadonlyArray<MetadataRow>): MetadataFormIssues =>
{
    const found = metadataEntryIssues(rows.map((row): readonly [string, string] => [row.key.trim(), row.value]));
    const lines = new Map<number, string>();
    let total: string | undefined;

    for (const issue of found)
    {
        if (issue.index < 0)
        {
            total = metadataIssueText(issue.kind);
        }
        else if (!lines.has(issue.index))
        {
            lines.set(issue.index, metadataIssueText(issue.kind));
        }
    }

    return { rows: lines, ...(total === undefined ? {} : { total }) };
};

export const hasMetadataIssues = (issues: MetadataFormIssues): boolean => issues.rows.size > 0 || issues.total !== undefined;

/** 열쇠 앞뒤의 빈칸은 걷는다. 값은 사람이 적은 그대로 둔다 */
export const metadataOf = (rows: ReadonlyArray<MetadataRow>): Readonly<Record<string, string>> =>
    Object.fromEntries(rows.map((row) => [row.key.trim(), row.value]));

/** 「클라우드」 · 「직접 호스팅」 */
export const hostingLabel = (hosting: Hosting): string => (hosting === "cloud" ? "클라우드" : "직접 호스팅");

/** 상세 머리와 목록 칸이 쓰는 한 줄 설명 */
export const hostingHint = (hosting: Hosting): string =>
    hosting === "cloud" ? "지금 컴퓨터가 이 환경을 띄워요." : "직접 호스팅은 기록만 하고, 지금 컴퓨터는 클라우드와 같은 방식으로 떠요.";
