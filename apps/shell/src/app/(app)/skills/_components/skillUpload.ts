import { SKILL_ENTRY, SKILL_FOLDER_LIMIT } from "@os-playground/agents";

import { splitSkillText } from "./skillText";

/**
 * 스킬 업로드(2026-11-10)의 순수 규칙. 업로드한 파일 하나는 스킬 하나다.
 *
 * ⚠ `.md` 는 앞머리에 `name` 과 `description` 이 있어야 한다. 이름이 곧 스킬의 이름이라 앞머리가 정한다.
 * ⚠ `.zip` · `.skill` 은 `SKILL.md` 가 맨 위에 있거나, 최상위 폴더 하나 안에 있어야 한다. 숨김 파일(조각 하나라도 `.` 로 시작)은 뺀다.
 */
export type UploadProblem = { readonly ok: false; readonly reason: string };

export type SkillMdRead = { readonly ok: true; readonly name: string; readonly description: string } | UploadProblem;

/** `SKILL.md` 텍스트에서 이름과 설명을 읽는다. 어느 한 칸이라도 비면 거절한다 */
export const readSkillMd = (text: string): SkillMdRead =>
{
    const { fields } = splitSkillText(text);
    const name = fields.get("name")?.trim() ?? "";
    const description = fields.get("description")?.trim() ?? "";

    return name === "" || description === ""
        ? { ok: false, reason: "SKILL.md 맨 위에 name과 description을 적어 주세요." }
        : { ok: true, name, description };
};

export type EntryList = { readonly ok: true; readonly prefix: string; readonly paths: ReadonlyArray<string> } | UploadProblem;

const hidden = (path: string): boolean => path.split("/").some((part) => part.startsWith("."));

/** 압축 파일 안의 경로들에서 스킬 폴더를 찾는다. `prefix` 는 떼어 낼 최상위 폴더(`폴더/`)이거나 빈 문자열이다 */
export const findSkillRoot = (entries: ReadonlyArray<{ readonly path: string; readonly size: number }>): EntryList =>
{
    const kept = entries.filter((entry) => !hidden(entry.path) && !entry.path.startsWith("__MACOSX/"));
    const direct = kept.some((entry) => entry.path === SKILL_ENTRY);
    const tops = [...new Set(kept.filter((entry) => entry.path.includes("/")).map((entry) => entry.path.split("/")[0] ?? ""))];
    const prefix = direct ? "" : tops.length === 1 && kept.some((entry) => entry.path === `${tops[0]}/${SKILL_ENTRY}`) ? `${tops[0]}/` : undefined;

    if (prefix === undefined)
    {
        return { ok: false, reason: "압축 파일 맨 위에 SKILL.md가 있어야 해요." };
    }

    const inside = kept.filter((entry) => entry.path.startsWith(prefix));
    const size = inside.reduce((sum, entry) => sum + entry.size, 0);

    if (size > SKILL_FOLDER_LIMIT)
    {
        return { ok: false, reason: `스킬 폴더는 모두 합쳐 ${Math.floor(SKILL_FOLDER_LIMIT / 1024 / 1024)}MB까지 업로드할 수 있어요.` };
    }

    return { ok: true, prefix, paths: inside.map((entry) => entry.path.slice(prefix.length)) };
};

/** 업로드할 수 있는 파일 이름인가(`.md` · `.zip` · `.skill`) */
export const uploadKind = (fileName: string): "md" | "zip" | undefined =>
{
    const lower = fileName.toLowerCase();

    return lower.endsWith(".md") ? "md" : lower.endsWith(".zip") || lower.endsWith(".skill") ? "zip" : undefined;
};
