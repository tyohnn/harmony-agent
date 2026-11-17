import { validDrivePath } from "./drive";
import { frontmatterOf, isMemoryFile, MEMORY_FOLDER, MEMORY_INDEX, memoryFileIssue, resolveMemoryPath, toolPathOf, type MemoryPlace } from "./memory-folder";
import { MEMORY_TYPES, type MemoryMeta, type MemoryType } from "./memory-meta";
import { searchTerms } from "./memory-index";

/**
 * 정리(compile)의 순수한 몫(2026-11-06, Living Brain 의 compile: 사실 뽑기 → 가장 가까운 페이지 찾기 → 기존 내용을 지키며 고쳐 쓰기 → 출처가 달린 새 버전,
 * `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`).
 *
 * 모델은 커널의 포트(`Compiler`)가 호출한다. 여기서는 모델이 낸 것을 믿지 않고 다시 확인한다.
 *
 * - 모델이 선택한 위치가 쓸 수 있는 위치(`compileTargets`)가 아니면 버린다. 청중을 넘는 위치에 쓰지 않는 것은 모델이 아니라 이 함수가 지킨다.
 * - 고칠 파일을 선택하지 않았거나 없는 파일이면 그 위치에서 가장 가까운 파일(낱말이 겹치는 정도)을 선택하고, 없으면 새 파일을 만든다.
 * - 쓴 내용은 frontmatter(name · description · type)를 채우고, 메모리 파일의 규칙(`memoryFileIssue`)을 지나야 쓴다.
 */

/** 모델이 뽑은 사실 하나 */
export interface ExtractedFact
{
    /** 쓸 위치의 뿌리(`/memories/project` · `/memories/team/<팀>` · `/memories/agent` · `/memories/dm`) */
    readonly place: string;
    readonly claim: string;
    readonly type: MemoryType;
    /** 고칠 파일의 메모리 경로(`/memories/…/<이름>.md`). 새 파일이면 새 경로이고, 모르면 비운다 */
    readonly file?: string;
    /** 새 파일이면 그 이름과 설명 */
    readonly name?: string;
    readonly description?: string;
}

/** 위치 하나의 메모리 파일 한 줄(정리기가 모델에 보이는 것) */
export interface CompileFile
{
    /** 공간 안의 `memory/…` */
    readonly path: string;
    readonly meta?: MemoryMeta;
}

/** 파일 하나에 모은 사실 */
export interface FilePlan
{
    readonly place: MemoryPlace;
    /** 공간 안의 `memory/…` */
    readonly path: string;
    readonly existing: boolean;
    readonly name: string;
    readonly description: string;
    readonly type: MemoryType;
    readonly claims: ReadonlyArray<string>;
    /**
     * 이름을 모델이 지었는가(2026-11-12, 실물 시험의 ④). 새 파일인데 모델이 이름을 주지 않았으면 거짓이고, `name` · `description` 은 사실에서 끊은
     * 임시 값이다. 고쳐 쓸 때 모델이 frontmatter 에 이름을 지으면 `namedPlan` 이 그 이름과 경로로 바꾼다
     */
    readonly named: boolean;
}

/** 이 값보다 낱말이 덜 겹치면 가장 가까운 파일로 보지 않고 새 파일을 만든다 */
export const NEAREST_THRESHOLD = 0.34;

/** 사실과 파일의 가까움. 사실의 낱말 가운데 파일의 이름 · 설명 · 경로에 나오는 몫이다 */
export const closeness = (claim: string, file: CompileFile): number =>
{
    const terms = searchTerms(claim).filter((term) => term.length >= 2);

    if (terms.length === 0)
    {
        return 0;
    }

    const hay = `${file.meta?.name ?? ""} ${file.meta?.description ?? ""} ${file.path}`.toLowerCase();
    // ⚠ 한국어는 낱말 끝에 조사가 붙는다(「마감은」 · 「금요일로」). 셋 이상인 낱말은 끝 한 글자를 떼고도 비교한다
    const hits = (term: string): boolean => hay.includes(term) || (term.length >= 3 && hay.includes(term.slice(0, -1)));

    return terms.filter(hits).length / terms.length;
};

/** 파일 이름으로 쓸 조각. 글자 · 숫자(한글 포함)만 남기고 하이픈으로 잇는다 */
export const slugOf = (name: string): string =>
    name.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "note";

/** 그 위치에 새로 만들 경로. 겹치면 뒤에 수를 붙인다 */
const freshPath = (name: string, taken: ReadonlySet<string>): string =>
{
    const base = `${MEMORY_FOLDER}/${slugOf(name)}`;
    let path = `${base}.md`;

    for (let at = 2; taken.has(path); at += 1)
    {
        path = `${base}-${at}.md`;
    }

    return path;
};

const firstWords = (claim: string): string => claim.trim().split(/\s+/).slice(0, 6).join(" ");

/** 이름 없는 파일의 임시 설명. 「…에 대해 배운 것」 대신 첫 사실을 그대로 둬 언제 읽을지 알 수 있게 한다 */
const claimSummary = (claim: string): string => (claim.length <= 80 ? claim : `${claim.slice(0, 79)}…`);

/**
 * 뽑은 사실을 파일마다 모은다. 쓸 수 없는 위치의 사실과 빈 사실은 버린다. 팀 · 프로젝트의 MEMORY.md 를 가리킨 사실은 그 위치의 다른 파일로 보낸다
 * (코디네이터가 고치는 위치다). 에이전트 · DM 의 MEMORY.md 를 가리킨 사실은 MEMORY.md 를 고친다.
 */
export const planFacts = (facts: ReadonlyArray<ExtractedFact>, targets: ReadonlyArray<MemoryPlace>, files: ReadonlyMap<string, ReadonlyArray<CompileFile>>): ReadonlyArray<FilePlan> =>
{
    const plans = new Map<string, FilePlan & { readonly claims: Array<string> }>();
    const taken = new Map<string, Set<string>>();

    for (const fact of facts)
    {
        const place = targets.find((each) => each.root === fact.place.replace(/\/+$/, ""));
        const claim = fact.claim.trim();

        if (place === undefined || claim === "")
        {
            continue;
        }

        const own = files.get(place.root) ?? [];
        const used = taken.get(place.root) ?? new Set(own.map((file) => file.path));
        const named = fact.file === undefined ? undefined : resolveMemoryPath([place], fact.file);
        const chosen = named?.kind === "file" && validDrivePath(named.path) ? named.path : undefined;
        // ⚠ 팀 · 프로젝트의 MEMORY.md 는 코디네이터가 고치는 곳이라 사실로 고쳐 쓰지 않는다. DM 의 MEMORY.md 만 다듬는다
        const indexOk = place.kind === "dm";
        const nearest = own
            .filter((file) => isMemoryFile(file.path))
            .map((file) => ({ file, score: closeness(claim, file) }))
            .sort((left, right) => right.score - left.score)[0];
        // ⚠ 새 이름이 이미 있는 파일이나 이번에 새로 세운 파일의 이름과 같으면 그 파일이다. 같은 이름으로 `-2` 파일을 따로 세우지 않는다
        const sameName = fact.name === undefined
            ? undefined
            : own.find((file) => file.path === `${MEMORY_FOLDER}/${slugOf(fact.name ?? "")}.md` || file.meta?.name === fact.name)?.path
                ?? [...plans.values()].find((plan) => plan.place.root === place.root && !plan.existing && plan.named && (plan.name === fact.name || slugOf(plan.name) === slugOf(fact.name ?? "")))?.path;
        const path = chosen !== undefined && (chosen !== MEMORY_INDEX || indexOk) && (chosen === MEMORY_INDEX || isMemoryFile(chosen))
            ? chosen
            : sameName !== undefined && isMemoryFile(sameName)
                ? sameName
                : nearest !== undefined && nearest.score >= NEAREST_THRESHOLD
                    ? nearest.file.path
                    : freshPath(fact.name ?? firstWords(claim), used);
        const key = `${place.root}\u0000${path}`;
        const found = plans.get(key);

        used.add(path);
        taken.set(place.root, used);

        if (found !== undefined)
        {
            found.claims.push(claim);

            continue;
        }

        const existing = own.find((file) => file.path === path);
        const name = existing?.meta?.name ?? fact.name ?? firstWords(claim);

        plans.set(key, {
            place,
            path,
            existing: existing !== undefined,
            name,
            description: existing?.meta?.description ?? fact.description ?? claimSummary(claim),
            type: existing?.meta?.type ?? fact.type,
            claims: [claim],
            named: existing !== undefined || path === MEMORY_INDEX || fact.name !== undefined,
        });
    }

    return [...plans.values()];
};

/**
 * 고쳐 쓴 내용으로 이름 없는 새 파일의 이름 · 설명 · 경로를 정한다(2026-11-12, ④). 모델이 frontmatter 에 이름을 지었으면 그 이름의 경로로 옮기고(`taken` 은 그
 * 위치에서 이미 쓴 경로, 이 계획의 임시 경로는 빼고 비교한다), 짓지 않았으면 계획 그대로다. 이름이 있던 계획과 이미 있는 파일은 건드리지 않는다.
 */
export const namedPlan = (plan: FilePlan, content: string, taken: ReadonlySet<string>): FilePlan =>
{
    if (plan.named || plan.existing)
    {
        return plan;
    }

    const meta = frontmatterOf(content);
    const name = meta?.name?.trim() ?? "";

    if (name === "")
    {
        return plan;
    }

    const others = new Set([...taken].filter((path) => path !== plan.path));
    const description = meta?.description?.trim() ?? "";

    return { ...plan, name, description: description === "" ? plan.description : description, path: freshPath(name, others), named: true };
};

/** 사실을 비교하려고 글자 · 숫자만 남긴다. 띄어쓰기 · 문장부호 · 대소문자가 달라도 같은 사실로 본다 */
const flat = (text: string): string => text.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "");

/** 이보다 짧은 사실은 낱말 경계를 넘어 우연히 겹치므로 비교하지 않는다(한글 열두 자쯤, 두세 낱말) */
const MIN_COMPARABLE = 12;

/** 새 사실(`claim`)이 이미 있는 내용(`existing`)에 들어 있는가. 반대 방향은 보지 않는다. 짧은 일솜씨가 긴 사실에 묻혀 버려지지 않게 */
const containedIn = (claim: string, existing: string): boolean => claim.length >= MIN_COMPARABLE && existing.includes(claim);

/**
 * 겹치는 사실을 버린다(2026-11-06 실물 시험). 모델이 뽑은 사실 가운데
 * - 그 위치의 MEMORY.md(`indexes`, 위치의 뿌리 → 내용)에 이미 적힌 것은 새 파일로 또 만들지 않고,
 * - 같은 위치의 같은 사실은 하나만 남긴다.
 * 순서는 지킨다.
 */
export const dropDuplicateFacts = (facts: ReadonlyArray<ExtractedFact>, indexes: ReadonlyMap<string, string>): ReadonlyArray<ExtractedFact> =>
{
    const rootOf = (fact: ExtractedFact): string => fact.place.replace(/\/+$/, "");
    const kept: Array<ExtractedFact> = [];

    for (const fact of facts)
    {
        const claim = flat(fact.claim);
        const root = rootOf(fact);
        const covered = containedIn(claim, flat(indexes.get(root) ?? ""));
        const twice = kept.some((other) => rootOf(other) === root && flat(other.claim) === claim);

        if (!covered && !twice)
        {
            kept.push(fact);
        }
    }

    return kept;
};

/** 모델이 다시 쓴 것. 맞지 않는 주장이 있으면 `contested` 에 두 주장을 담는다 */
export interface Rewritten
{
    /** 새 주장을 받아들인 파일 전체 */
    readonly content: string;
    readonly contested?: ReadonlyArray<{ readonly claim: string; readonly existing: string }>;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

const quoted = (value: string): string => (/[:#\n"']/.test(value) ? JSON.stringify(value.replace(/\s*\n\s*/g, " ")) : value);

/** frontmatter 의 칸을 채운다. 이미 있는 칸은 두고 없는 칸만 더한다. frontmatter 가 없으면 맨 앞에 단다 */
export const withFrontmatter = (content: string, fields: Readonly<Record<string, string>>): string =>
{
    const text = content.replace(/^﻿/, "");
    const match = FRONTMATTER.exec(text);
    const lines = match?.[1]?.split(/\r?\n/) ?? [];
    const present = new Set(lines.map((line) => line.slice(0, Math.max(line.indexOf(":"), 0)).trim()).filter((key) => key !== ""));
    const added = Object.entries(fields).filter(([key]) => !present.has(key)).map(([key, value]) => `${key}: ${quoted(value)}`);
    const body = match === null ? text : text.slice(match[0].length);

    return `---\n${[...lines, ...added].join("\n")}\n---\n${body.replace(/^\r?\n/, "")}`;
};

/**
 * 쓸 내용. 모델이 쓴 내용에 계획의 name · description · type 을 채운다(이미 적었으면 둔다). MEMORY.md 는 frontmatter 없이 그대로다. 쓸 수 없는 내용(규칙에
 * 어긋남 · 비었음)이면 `undefined` 다.
 */
export const finishedContent = (plan: FilePlan, content: string): string | undefined =>
{
    if (content.trim() === "")
    {
        return undefined;
    }

    const text = plan.path === MEMORY_INDEX ? content : withFrontmatter(content, { name: plan.name, description: plan.description, type: plan.type });

    return memoryFileIssue(plan.path, text) === undefined ? text : undefined;
};

/** 충돌의 제안을 두는 위치. 같은 공간의 숨은 폴더이고 목록에 서지 않는다 */
export const proposalPath = (path: string, contestId: string): string =>
    `${MEMORY_FOLDER}/.contested/${(path.split("/").at(-1) ?? "note.md").replace(/\.md$/, "")}-${contestId.slice(0, 8)}.md`;

/** 사람이 충돌을 선택하는 셋. 새 주장(제안)으로 · 지금 그대로 · 사람이 쓴 내용으로 */
export const CONTEST_CHOICES = ["new", "old", "manual"] as const;

export type ContestChoice = (typeof CONTEST_CHOICES)[number];

/** 모델에 보일 파일 줄. 경로는 메모리 도구의 경로다 */
export const fileLines = (place: MemoryPlace, files: ReadonlyArray<CompileFile>): ReadonlyArray<string> =>
    files.filter((file) => isMemoryFile(file.path)).map((file) => `- ${toolPathOf(place, file.path)} · ${file.meta?.name ?? ""}: ${file.meta?.description ?? ""}${file.meta?.type === undefined ? "" : ` (${file.meta.type})`}`);

const isType = (value: string): value is MemoryType => (MEMORY_TYPES as ReadonlyArray<string>).includes(value);

/** 모델이 낸 type 을 믿지 않는다. 모르는 값이면 `reference` 다 */
export const typeOf = (value: string | undefined): MemoryType => (value !== undefined && isType(value) ? value : "reference");
