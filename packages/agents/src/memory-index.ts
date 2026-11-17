import { effectiveStatus, hiddenStatus, type MemoryMeta, type MemoryStatus } from "./memory-meta";

/**
 * 프롬프트 인덱스 · 건강도 · 키워드 검색(2026-11-06, Living Brain 의 prompt index · brain health · search 를 빌렸다,
 * `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`).
 *
 * ⚠ 모두 순수 함수다. 커널이 DB 의 목록(경로 · meta · 고친 때)과 필요하면 본문을 읽어 넘긴다.
 */

/** 프롬프트에 담기는 메모리 파일의 상한. Living Brain 의 프롬프트 인덱스(추정 40개)를 따랐다 */
export const PROMPT_INDEX_LIMIT = 40;

/** 목록의 한 줄. DB 의 드라이브 줄에서 선택한다 */
export interface IndexedFile
{
    readonly path: string;
    readonly meta?: MemoryMeta;
    readonly updatedAt: string;
}

export interface IndexedEntry extends IndexedFile
{
    readonly status: MemoryStatus;
}

const RANK: Readonly<Record<MemoryStatus, number>> = { active: 0, contested: 1, stale: 2, deprecated: 3, archived: 4 };

const lastTouched = (file: IndexedFile): number => Math.max(Date.parse(file.meta?.lastReferencedAt ?? "") || 0, Date.parse(file.updatedAt) || 0);

/**
 * 프롬프트에 담을 턴. 고정한 것이 맨 앞이고, 그다음 상태(지금 · 충돌 · 낡음) 턴, 같은 상태 안에서는 최근에 읽거나 고친 것이 먼저다.
 * 폐기 · 보관한 것은 담지 않는다. 상한(`limit`)을 넘는 것은 `dropped` 로 센다.
 */
export const promptIndex = (files: ReadonlyArray<IndexedFile>, now: Date, limit: number = PROMPT_INDEX_LIMIT): { readonly shown: ReadonlyArray<IndexedEntry>; readonly dropped: number; readonly hidden: number } =>
{
    const entries = files.map((file): IndexedEntry => ({ ...file, status: effectiveStatus(file.meta, file.updatedAt, now) }));
    const visible = entries.filter((entry) => !hiddenStatus(entry.status));
    const ordered = [...visible].sort((left, right) =>
        Number(right.meta?.pinned === true) - Number(left.meta?.pinned === true)
        || RANK[left.status] - RANK[right.status]
        || lastTouched(right) - lastTouched(left)
        || left.path.localeCompare(right.path));

    return { shown: ordered.slice(0, limit), dropped: Math.max(ordered.length - limit, 0), hidden: entries.length - visible.length };
};

/** `[[이름]]` 으로 가리킨 것들. 같은 이름은 한 번만 센다 */
export const memoryLinks = (text: string): ReadonlyArray<string> => [...new Set([...text.matchAll(/\[\[([^\]\n]+)\]\]/g)].map((match) => (match[1] ?? "").trim()).filter((name) => name !== ""))];

/** 가리킨 이름이 그 파일인가. frontmatter 의 이름이나 확장자를 뗀 파일 이름이 같으면 그 파일이다 */
const linkTargets = (file: IndexedFile, name: string): boolean =>
{
    const base = file.path.split("/").at(-1)?.replace(/\.md$/, "") ?? "";
    const wanted = name.replace(/\.md$/, "").toLowerCase();

    return base.toLowerCase() === wanted || file.meta?.name?.toLowerCase() === wanted || file.path.toLowerCase() === `memory/${wanted}.md`;
};

/** 건강도의 제안 하나. 화면이 그 종류로 문구를 선택한다 */
export type HealthIssue =
    | { readonly kind: "no_index" }
    | { readonly kind: "contested"; readonly paths: ReadonlyArray<string> }
    | { readonly kind: "stale"; readonly paths: ReadonlyArray<string> }
    | { readonly kind: "no_description"; readonly paths: ReadonlyArray<string> }
    | { readonly kind: "broken_link"; readonly names: ReadonlyArray<string> }
    | { readonly kind: "orphan"; readonly paths: ReadonlyArray<string> }
    | { readonly kind: "overflow"; readonly count: number };

export interface MemoryHealth
{
    /** 0 ~ 100. 높을수록 좋다 */
    readonly score: number;
    readonly files: number;
    readonly issues: ReadonlyArray<HealthIssue>;
}

/** 깎는 몫. 충돌은 사람이 선택해야 풀리므로 가장 크게 깎는다 */
const PENALTY = { no_index: 15, contested: 12, stale: 3, no_description: 4, broken_link: 5, orphan: 2, overflow: 10 } as const;

const PENALTY_CAP = { contested: 36, stale: 24, no_description: 20, broken_link: 20, orphan: 12 } as const;

/**
 * 공간 하나의 메모리 건강도(Living Brain 의 brain health). 핵심 메모리가 있는지, 충돌 · 낡은 것 · 설명 없는 것 · 이어지지 않은 링크 ·
 * MEMORY.md 가 가리키지 않는 파일 · 프롬프트 인덱스의 상한을 넘은 파일을 세어 점수와 제안을 낸다.
 *
 * ⚠ 폐기 · 보관한 파일은 세지 않는다. 고정한 파일은 낡음으로 세지 않는다(`effectiveStatus`).
 */
export const memoryHealth = (input: { readonly index?: string; readonly files: ReadonlyArray<IndexedFile> }, now: Date): MemoryHealth =>
{
    const { shown } = promptIndex(input.files, now, Number.POSITIVE_INFINITY);
    const index = input.index ?? "";
    const links = memoryLinks(index);
    const paths = (status: MemoryStatus): ReadonlyArray<string> => shown.filter((entry) => entry.status === status).map((entry) => entry.path);
    const issues: Array<HealthIssue> = [];
    let score = 100;
    const add = (issue: HealthIssue, penalty: number): void =>
    {
        issues.push(issue);
        score -= penalty;
    };
    const many = (kind: "contested" | "stale" | "no_description" | "orphan", found: ReadonlyArray<string>): void =>
    {
        if (found.length > 0)
        {
            add({ kind, paths: found }, Math.min(found.length * PENALTY[kind], PENALTY_CAP[kind]));
        }
    };

    if (index.trim() === "")
    {
        add({ kind: "no_index" }, PENALTY.no_index);
    }

    many("contested", paths("contested"));
    many("stale", paths("stale"));
    many("no_description", shown.filter((entry) => (entry.meta?.description ?? "").trim() === "").map((entry) => entry.path));

    const broken = links.filter((name) => !shown.some((entry) => linkTargets(entry, name)));

    if (broken.length > 0)
    {
        add({ kind: "broken_link", names: broken }, Math.min(broken.length * PENALTY.broken_link, PENALTY_CAP.broken_link));
    }

    if (index.trim() !== "")
    {
        many("orphan", shown.filter((entry) => !links.some((name) => linkTargets(entry, name))).map((entry) => entry.path));
    }

    const overflow = Math.max(shown.length - PROMPT_INDEX_LIMIT, 0);

    if (overflow > 0)
    {
        add({ kind: "overflow", count: overflow }, PENALTY.overflow);
    }

    return { score: Math.max(0, Math.min(100, score)), files: shown.length, issues };
};

/** 검색할 문서 하나. 커널이 읽을 수 있는 위치의 메모리 파일을 읽어 넘긴다 */
export interface SearchDocument
{
    readonly path: string;
    readonly meta?: MemoryMeta;
    readonly content: string;
}

export interface SearchHit
{
    readonly path: string;
    readonly score: number;
    /** 처음 걸린 줄(앞뒤를 없애고 200자까지) */
    readonly line: string;
}

/** 검색어를 낱말로. 빈칸으로 나누고 소문자로 바꾼다. 같은 낱말은 한 번만 센다 */
export const searchTerms = (query: string): ReadonlyArray<string> => [...new Set(query.toLowerCase().split(/[\s,.;:!?()"'「」]+/).filter((term) => term.length > 0))];

const count = (haystack: string, term: string): number => (term === "" ? 0 : haystack.split(term).length - 1);

/**
 * 키워드 검색(v0). 낱말마다 이름에 걸리면 3, 설명에 걸리면 2, 본문에 걸린 수만큼 1(낱말마다 5까지)을 더한다. 낱말 하나라도 걸린 파일만 점수 차례로 낸다.
 * 폐기 · 보관한 파일은 상태를 모르는 채로도 meta 의 상태로 거른다. 의미 검색은 아직 열린 것으로 둔다.
 */
export const searchMemory = (documents: ReadonlyArray<SearchDocument>, query: string, limit: number = 10): ReadonlyArray<SearchHit> =>
{
    const terms = searchTerms(query);

    if (terms.length === 0)
    {
        return [];
    }

    return documents
        .filter((document) => document.meta?.status !== "deprecated" && document.meta?.status !== "archived")
        .map((document) =>
        {
            const name = (document.meta?.name ?? "").toLowerCase();
            const description = (document.meta?.description ?? "").toLowerCase();
            // ⚠ frontmatter 는 이름 · 설명으로 이미 확인했다. 본문과 걸린 줄은 그 뒤에서 찾는다
            const text = document.content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
            const body = text.toLowerCase();
            const score = terms.reduce((sum, term) => sum + (name.includes(term) ? 3 : 0) + (description.includes(term) ? 2 : 0) + Math.min(count(body, term), 5), 0);
            const line = text.split("\n").find((each) => terms.some((term) => each.toLowerCase().includes(term))) ?? "";

            return { path: document.path, score, line: line.trim().slice(0, 200) };
        })
        .filter((hit) => hit.score > 0)
        .sort((left, right) => right.score - left.score || left.path.localeCompare(right.path))
        .slice(0, limit);
};
