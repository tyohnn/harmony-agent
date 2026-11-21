import { frontmatterOf } from "./memory-folder";
import { isOrgOwner, type Actor, type Roster } from "./roster";
import type { SkillReview } from "./skill-review";

/**
 * 조직의 스킬(2026-11-06, 사람의 결정). 버전이 쌓이는 조직의 객체이고, 2026-11-16 부터 조직 앱(`org-app.ts`) 하나에 든다. 보관하지 않은 것은 고용한 에이전트의 세션이 모두 싣고 자리마다 끈다(`toggle.ts`, 2026-11-11).
 *
 * ⚠ **버전은 사람이 승인해야 선다.** 사람이 올린 버전은 곧바로 승인한 버전이 되고, 에이전트는 새 버전을 제안만 한다(`proposed`). 승인한 버전 가운데
 *    가장 높은 번호가 지금 버전이다. 거절한 버전의 번호는 비어 있는 채로 남는다.
 * ⚠ **스킬은 폴더다**(2026-11-07, 사람의 결정). 루트에 `SKILL.md` 가 있고 스크립트 · 참고 파일이 함께 든다. 버전마다 파일 목록(`SkillFile`)이 DB 에
 *    서고 바이트는 바이트 저장소에 해시를 키로 둔다. `SKILL.md` 의 글은 버전의 `content` 에도 두고 frontmatter 의 `name` 은 스킬의 이름과 같아야 한다.
 * ⚠ 세션이 호출하는 이름은 다른 앱의 스킬처럼 `<앱 번호>:<이름>` 이다. 이름은 지금처럼 조직 안에서 하나다(호출 기록과 이름 찾기가 그대로 선다).
 */
export interface OrgSkill
{
    readonly id: string;
    readonly tenantId: string;
    /** 이 스킬이 든 조직 앱의 번호(2026-11-16). 세션이 호출하는 이름은 `<앱 번호>:<이름>` 이다 */
    readonly appId: string;
    /** 조직 안에서 유일한 이름. 소문자 · 숫자 · 하이픈 */
    readonly name: string;
    /** 만든 사람 */
    readonly createdBy: string;
    readonly createdAt: string;
    readonly archived: boolean;
}

export type NewOrgSkill = Pick<OrgSkill, "id" | "appId" | "name" | "createdBy" | "createdAt">;

export type VersionStatus = "approved" | "proposed" | "rejected";

/** 버전의 파일 하나. 바이트는 바이트 저장소에 `sha256` 을 키로 둔다(`SKILL.md` 는 버전의 `content` 다) */
export interface SkillFile
{
    /** 폴더 안의 경로. `/` 로 나누고 `.` · `..` 칸이 없다 */
    readonly path: string;
    readonly size: number;
    /** 바이트의 SHA-256(16진수 소문자) */
    readonly sha256: string;
    readonly mediaType: string;
}

export interface SkillVersion
{
    readonly skillId: string;
    /** 1 부터. 제안도 번호를 받는다 */
    readonly version: number;
    /** 루트의 `SKILL.md` 글 */
    readonly content: string;
    /** 폴더의 파일들. 경로 차례이고 `SKILL.md` 도 든다. 폴더를 받기 전에 올린 버전은 비어 있고, 그때는 `SKILL.md` 하나다(`filesOfVersion`) */
    readonly files: ReadonlyArray<SkillFile>;
    /** frontmatter 의 `description`. 목록이 읽는다 */
    readonly description: string;
    readonly status: VersionStatus;
    readonly authoredBy: Actor;
    readonly authoredAt: string;
    /** 승인하거나 거절한 사람. 사람이 올려 곧바로 승인된 버전에는 올린 사람이 든다. 리뷰어의 점검을 지나 선 제안에는 없다 */
    readonly decidedBy?: string;
    readonly decidedAt?: string;
    /** 리뷰어의 점검(2026-11-07). 아직 점검하지 않은 버전에는 없다 */
    readonly review?: SkillReview;
}

export interface NewSkillVersion
{
    readonly content: string;
    /** 폴더의 파일들. `skillFolderIssue` 를 지난 목록이다 */
    readonly files: ReadonlyArray<SkillFile>;
    /** frontmatter 의 `description`. 커널이 `skillIssue` 를 지난 글에서 읽어 넘긴다 */
    readonly description: string;
    readonly authoredBy: Actor;
    readonly now: string;
}

export const SKILL_NAME_LIMIT = 64;
export const SKILL_DESCRIPTION_LIMIT = 1024;
export const SKILL_CONTENT_LIMIT = 100_000;
/** 루트의 스킬 글이다 */
export const SKILL_ENTRY = "SKILL.md";
/** 버전 하나의 파일 수다 */
export const SKILL_FILE_COUNT_LIMIT = 500;
/**
 * 버전 하나의 바이트 합: 4MB. 사람이 올리는 폴더는 창의 서버 함수를 한 번에 지나는데, Vercel 함수가 받는 본문이 4.5MB 까지다(드라이브 파일의 상한과 같다).
 * 더 큰 폴더는 서명한 올리기 주소로 바로 올리는 길이 서야 한다.
 */
export const SKILL_FOLDER_LIMIT = 4 * 1024 * 1024;
export const SKILL_PATH_LIMIT = 255;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const validSkillName = (name: string): boolean => name.length <= SKILL_NAME_LIMIT && NAME.test(name);

export type SkillIssue =
    | { readonly kind: "bad_name" }
    | { readonly kind: "too_large"; readonly limit: number }
    | { readonly kind: "no_frontmatter" }
    | { readonly kind: "name_mismatch"; readonly found: string | undefined }
    | { readonly kind: "no_description" }
    | { readonly kind: "description_too_long"; readonly limit: number }
    | { readonly kind: "no_entry" }
    | { readonly kind: "bad_path"; readonly path: string }
    | { readonly kind: "duplicate_path"; readonly path: string }
    | { readonly kind: "path_clash"; readonly path: string }
    | { readonly kind: "too_many_files"; readonly limit: number }
    | { readonly kind: "folder_too_large"; readonly limit: number };

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** 스킬의 이름과 `SKILL.md` 가 서는 모양인가. 서면 `undefined` 다 */
export const skillIssue = (name: string, content: string): SkillIssue | undefined =>
{
    if (!validSkillName(name))
    {
        return { kind: "bad_name" };
    }

    if (byteLength(content) > SKILL_CONTENT_LIMIT)
    {
        return { kind: "too_large", limit: SKILL_CONTENT_LIMIT };
    }

    const meta = frontmatterOf(content);

    if (meta === undefined)
    {
        return { kind: "no_frontmatter" };
    }

    if (meta.name !== name)
    {
        return { kind: "name_mismatch", found: meta.name };
    }

    if (meta.description === undefined)
    {
        return { kind: "no_description" };
    }

    return meta.description.length > SKILL_DESCRIPTION_LIMIT ? { kind: "description_too_long", limit: SKILL_DESCRIPTION_LIMIT } : undefined;
};

export const skillIssueText = (issue: SkillIssue): string =>
{
    switch (issue.kind)
    {
        case "bad_name":
            return `스킬 이름은 소문자 · 숫자 · 하이픈으로 ${SKILL_NAME_LIMIT}자까지 적을 수 있어요.`;
        case "too_large":
            return `스킬은 ${Math.round(issue.limit / 1000)}KB 까지 적을 수 있어요.`;
        case "no_frontmatter":
            return "SKILL.md 맨 앞에 name 과 description 을 적어 주세요.";
        case "name_mismatch":
            return issue.found === undefined ? "SKILL.md 의 name 을 적어 주세요." : `SKILL.md 의 name(${issue.found})이 스킬 이름과 달라요.`;
        case "no_description":
            return "SKILL.md 의 description 을 적어 주세요.";
        case "description_too_long":
            return `description 은 ${issue.limit}자까지 적을 수 있어요.`;
        case "no_entry":
            return "폴더 맨 위에 SKILL.md를 넣어 주세요.";
        case "bad_path":
            return `${issue.path} 경로는 쓸 수 없어요. 폴더 안의 경로로 바꿔 주세요.`;
        case "duplicate_path":
            return `${issue.path} 파일이 둘 있어요. 하나만 남겨 주세요.`;
        case "path_clash":
            return `${issue.path} 파일과 같은 이름의 폴더가 있어요. 둘 중 하나의 이름을 바꿔 주세요.`;
        case "too_many_files":
            return `스킬 하나에는 파일을 ${issue.limit}개까지 넣을 수 있어요.`;
        case "folder_too_large":
            return `스킬 폴더는 모두 합쳐 ${Math.floor(issue.limit / (1024 * 1024))}MB까지 올릴 수 있어요.`;
    }
};

/**
 * 폴더 안의 경로로 쓸 수 있는가. 상대 경로이고 `/` 로 나누며, 빈 칸 · `.` · `..` · 역슬래시 · 제어 문자가 없다. 플러그인 폴더에 그대로 쓰므로
 * 폴더 밖을 가리키지 못하게 한다.
 */
export const validSkillPath = (path: string): boolean =>
    path.length > 0
    && path.length <= SKILL_PATH_LIMIT
    && !path.includes("\\")
    // 제어 문자는 글자 번호로 잰다
    && ![...path].some((char) => (char.codePointAt(0) ?? 0) < 0x20 || char.codePointAt(0) === 0x7f)
    && path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");

/**
 * 폴더로 올린 버전이 서는 모양인가. 파일들(경로와 크기)과 루트 `SKILL.md` 의 글을 받는다. 서면 `undefined` 다.
 * 경로 → 수 → 크기 → 루트 `SKILL.md` → 그 글(`skillIssue`) 차례로 본다.
 */
export const skillFolderIssue = (name: string, files: ReadonlyArray<Pick<SkillFile, "path" | "size">>, entry: string | undefined): SkillIssue | undefined =>
{
    if (!validSkillName(name))
    {
        return { kind: "bad_name" };
    }

    // ⚠ 대소문자만 다른 경로도 같은 경로로 본다. 대소문자를 가리지 않는 디스크에 쓰면 하나가 다른 하나를 덮는다
    const seen = new Set<string>();

    for (const file of files)
    {
        if (!validSkillPath(file.path))
        {
            return { kind: "bad_path", path: file.path };
        }

        if (seen.has(file.path.toLowerCase()))
        {
            return { kind: "duplicate_path", path: file.path };
        }

        seen.add(file.path.toLowerCase());
    }

    // ⚠ 파일 `x` 와 `x/y` 는 함께 설 수 없다. 폴더에 쓸 때 하나는 파일이고 하나는 폴더여야 해서 쓰기가 깨진다
    for (const file of files)
    {
        const parts = file.path.toLowerCase().split("/");
        const clash = parts.slice(0, -1).some((_, index) => seen.has(parts.slice(0, index + 1).join("/")));

        if (clash)
        {
            return { kind: "path_clash", path: file.path };
        }
    }

    if (files.length > SKILL_FILE_COUNT_LIMIT)
    {
        return { kind: "too_many_files", limit: SKILL_FILE_COUNT_LIMIT };
    }

    if (files.reduce((sum, file) => sum + file.size, 0) > SKILL_FOLDER_LIMIT)
    {
        return { kind: "folder_too_large", limit: SKILL_FOLDER_LIMIT };
    }

    if (entry === undefined || !files.some((file) => file.path === SKILL_ENTRY))
    {
        return { kind: "no_entry" };
    }

    return skillIssue(name, entry);
};

/** 버전의 파일들. 폴더를 받기 전에 올린 버전은 `SKILL.md` 하나로 읽는다 */
export const filesOfVersion = (version: Pick<SkillVersion, "files" | "content">, entry: () => SkillFile): ReadonlyArray<SkillFile> =>
    version.files.length > 0 ? version.files : [entry()];

export type FileChange = "added" | "changed" | "removed" | "same";

/** 두 버전의 파일을 경로마다 견준다. 앞 버전이 없으면 모두 `added` 다. 경로 차례다 */
export const compareSkillFiles = (before: ReadonlyArray<Pick<SkillFile, "path" | "sha256">> | undefined, after: ReadonlyArray<Pick<SkillFile, "path" | "sha256">>): ReadonlyArray<{ readonly path: string; readonly change: FileChange }> =>
{
    const old = new Map((before ?? []).map((file) => [file.path, file.sha256]));
    const now = new Map(after.map((file) => [file.path, file.sha256]));
    const paths = [...new Set([...old.keys(), ...now.keys()])].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));

    return paths.map((path) =>
    {
        const was = old.get(path);
        const is = now.get(path);

        return { path, change: was === undefined ? "added" : is === undefined ? "removed" : was === is ? "same" : "changed" };
    });
};

/** 새 버전의 상태. 사람이 올린 버전은 곧바로 서고, 에이전트가 올린 버전은 제안이다 */
export const statusOfNew = (author: Actor): VersionStatus => (author.type === "user" ? "approved" : "proposed");

/** 지금 버전. 승인한 버전 가운데 가장 높은 번호이고, 없으면 `undefined` 다 */
export const currentVersionOf = (versions: ReadonlyArray<Pick<SkillVersion, "version" | "status">>): number | undefined =>
{
    const approved = versions.filter((each) => each.status === "approved").map((each) => each.version);

    return approved.length === 0 ? undefined : Math.max(...approved);
};

/** 스킬을 보관하거나 제안을 정하는 사람인가. 조직 소유자이거나 스킬을 만든 사람이다. 에이전트는 아니다 */
export const canManageSkill = (roster: Roster, actor: Actor, skill: Pick<OrgSkill, "createdBy">): boolean =>
    actor.type === "user" && (isOrgOwner(roster, actor) || (actor.userId === skill.createdBy && roster.members.some((member) => member.userId === actor.userId)));

export type DecideVerdict =
    | { readonly kind: "allowed" }
    | { readonly kind: "agent_actor" }
    | { readonly kind: "not_allowed" }
    /** 제안 상태가 아니다. 이미 승인했거나 거절했다 */
    | { readonly kind: "not_proposed" }
    | { readonly kind: "archived" };

/** 제안을 승인하거나 거절할 수 있는가 */
export const decideVerdict = (roster: Roster, actor: Actor, skill: Pick<OrgSkill, "createdBy" | "archived">, version: Pick<SkillVersion, "status">): DecideVerdict =>
{
    if (actor.type !== "user")
    {
        return { kind: "agent_actor" };
    }

    if (!canManageSkill(roster, actor, skill))
    {
        return { kind: "not_allowed" };
    }

    if (skill.archived)
    {
        return { kind: "archived" };
    }

    return version.status === "proposed" ? { kind: "allowed" } : { kind: "not_proposed" };
};

export const decideRefusal = (verdict: DecideVerdict): string | undefined =>
{
    switch (verdict.kind)
    {
        case "allowed":
            return undefined;
        case "agent_actor":
            return "제안은 사람만 승인하거나 거절할 수 있어요.";
        case "not_allowed":
            return "스킬을 만든 사람이나 조직 소유자만 정할 수 있어요.";
        case "not_proposed":
            return "이미 정한 제안이에요.";
        case "archived":
            return "보관한 스킬의 제안은 정할 수 없어요.";
    }
};
