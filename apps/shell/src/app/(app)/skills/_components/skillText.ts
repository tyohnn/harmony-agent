/**
 * 스킬 화면이 쓰는 텍스트 규칙(2026-11-08). 화면 코드 안의 판단을 순수 함수로 뺐다.
 *
 * ⚠ `SKILL.md` 의 앞머리는 맨 위 `---` 줄 둘 사이의 `키: 값` 줄이다. 값은 한 줄만 읽고, 따옴표는 다루지 않는다
 *    (서버의 검사가 같은 모양을 읽는다). 앞머리가 없으면 본문 전체가 본문이다.
 */
export const SKILL_ENTRY_PATH = "SKILL.md";

/** 설명 칸을 비워 둔 새 스킬의 `description`. 서버가 `description` 이 비면 막으므로 예시 텍스트를 둔다 */
export const DEFAULT_DESCRIPTION = "이 스킬을 언제 쓰는지 한 줄로 적어 주세요."; // ux-writing: 새 스킬의 본보기 SKILL.md 다. 사람이 고쳐 쓰는 원문이다

const DEFAULT_BODY = "여기에 스킬이 알려 줄 내용을 적어 주세요.\n"; // ux-writing: 새 스킬의 본보기 SKILL.md 다. 사람이 고쳐 쓰는 원문이다

const FRONT = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export interface SkillText
{
    /** 앞머리의 키와 값(한 줄 값만) */
    readonly fields: ReadonlyMap<string, string>;
    /** 앞머리를 뺀 본문. 앞머리가 없으면 텍스트 전체 */
    readonly body: string;
    /** 앞머리가 있는가 */
    readonly framed: boolean;
}

export const splitSkillText = (text: string): SkillText =>
{
    const found = FRONT.exec(text);

    if (found === null)
    {
        return { fields: new Map(), body: text, framed: false };
    }

    const fields = new Map<string, string>();

    for (const line of (found[1] ?? "").split(/\r?\n/))
    {
        const at = line.indexOf(":");

        if (at > 0 && !line.startsWith(" "))
        {
            fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
        }
    }

    return { fields, body: text.slice(found[0].length).replace(/^\r?\n/, ""), framed: true };
};

/** 앞머리의 한 칸을 바꾼다. 칸이 없으면 앞머리 끝에 더하고, 앞머리가 없으면 새로 세운다 */
export const setSkillField = (text: string, key: string, value: string): string =>
{
    const found = FRONT.exec(text);

    if (found === null)
    {
        return `---\n${key}: ${value}\n---\n\n${text}`;
    }

    const lines = (found[1] ?? "").split(/\r?\n/);
    const at = lines.findIndex((line) => line.startsWith(`${key}:`));
    const next = `${key}: ${value}`;

    if (at === -1)
    {
        lines.push(next);
    }
    else
    {
        lines[at] = next;
    }

    return `---\n${lines.join("\n")}\n---\n${text.slice(found[0].length)}`;
};

/** 새 스킬의 `SKILL.md` 프레임. 앞머리는 이름과 설명이고 본문은 예시 텍스트다 */
export const skillTemplate = (name: string, description: string): string =>
    `---\nname: ${name === "" ? "my-skill" : name}\ndescription: ${description === "" ? DEFAULT_DESCRIPTION : description}\n---\n\n${DEFAULT_BODY}`;

/** 설명 칸에 보일 텍스트. 예시 텍스트 그대로면 빈 텍스트다(칸의 안내 문구가 대신 선다) */
export const descriptionOf = (text: string): string =>
{
    const value = splitSkillText(text).fields.get("description") ?? "";

    return value === DEFAULT_DESCRIPTION ? "" : value;
};

/** 설명 칸의 텍스트를 앞머리의 `description` 에 넣는다. 비우면 예시 텍스트로 돌아간다 */
export const withDescription = (text: string, description: string): string => setSkillField(text, "description", description === "" ? DEFAULT_DESCRIPTION : description);

/** 이름 칸의 텍스트를 앞머리의 `name` 에 넣는다. 비우면 `my-skill` 이다 */
export const withName = (text: string, name: string): string => setSkillField(text, "name", name === "" ? "my-skill" : name);

export interface DraftFile
{
    readonly path: string;
    readonly content: string;
}

/** 편집기 파일의 경로를 폴더 안의 경로로 다듬는다. 앞의 `./` · `/` 와 앞뒤 공백을 제거한다 */
export const cleanPath = (path: string): string => path.trim().replace(/^(?:\.?\/)+/, "");

/** 편집기의 파일 경로에서 나는 문제. 없으면 `undefined` 다 */
export const pathProblem = (path: string, others: ReadonlyArray<string>): string | undefined =>
{
    const clean = cleanPath(path);

    if (clean === "")
    {
        return "파일 이름을 적어 주세요.";
    }

    if (clean === SKILL_ENTRY_PATH || others.includes(clean))
    {
        return "같은 이름의 파일이 있어요.";
    }

    if (clean.split("/").some((part) => part === "" || part === "." || part === ".." || part.startsWith(".")))
    {
        return "숨김 파일이나 상위 폴더는 쓸 수 없어요.";
    }

    return undefined;
};

/** 새 파일의 이름. 이미 있으면 번호를 붙인다 */
export const nextFilePath = (taken: ReadonlyArray<string>): string =>
{
    for (let index = 1; ; index += 1)
    {
        const path = index === 1 ? "notes.md" : `notes-${index}.md`;

        if (!taken.includes(path))
        {
            return path;
        }
    }
};

export const isMarkdownPath = (path: string): boolean => /\.(?:md|markdown)$/i.test(path);

/**
 * 스킬이 도구를 쓰는지. `SKILL.md` 와 마크다운 텍스트뿐이면 지시만 더하고, 그 밖의 파일(스크립트 · 자료)이 있으면 함께 담겨 간다.
 * ⚠ 파일이 어떻게 쓰이는지는 모르므로 「실행한다」고 단정하지 않고 담긴 것만 말한다.
 */
export const toolUse = (files: ReadonlyArray<{ readonly path: string }>): { readonly scripts: boolean; readonly label: string } =>
{
    const extra = files.filter((file) => !isMarkdownPath(file.path));

    return extra.length === 0 ? { scripts: false, label: "지시만 있어요" } : { scripts: true, label: `파일 ${extra.length}개가 있어요` };
};

/** 버전 선택의 한 줄. 「v3 · 지금」 · 「v4 · 제안」 · 「v2」 */
export const versionOption = (version: { readonly version: number; readonly status: "approved" | "proposed" | "rejected" }, current: number | undefined): string =>
    version.version === current ? `v${version.version} · 지금` : version.status === "proposed" ? `v${version.version} · 제안` : version.status === "rejected" ? `v${version.version} · 거절` : `v${version.version}`;

/** 경로가 `.md` 가 아닌 텍스트 파일이어도 줄 수 있는 쪽. 편집기가 만든 텍스트 파일의 매체 종류 */
export const draftBlob = (content: string): Blob => new Blob([content], { type: "text/plain" });
