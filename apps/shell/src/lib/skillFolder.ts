import { compareSkillFiles, SKILL_ENTRY, SKILL_FOLDER_LIMIT, type FileChange } from "@os-playground/agents";

/**
 * 선택한 폴더를 스킬의 버전으로 올릴 모양으로 바꾸고, 버전끼리 비교한다(2026-11-07).
 *
 * ⚠ 브라우저가 주는 경로(`webkitRelativePath`)는 선택한 폴더의 이름부터 시작한다. 맨 앞 조각을 떼어 폴더 안의 경로로 쓴다.
 * ⚠ 숨김 파일(조각 하나라도 `.` 로 시작)은 뺀다. `.git` · `.DS_Store` 같은 것이 스킬에 섞이지 않게 한다.
 * ⚠ 크기는 서버가 다시 측정하지만, 셸의 서버 함수가 받는 본문이 4.5MB 까지라 넘는 폴더는 업로드 전에 여기서 막는다.
 */
export interface PickedFile
{
    readonly webkitRelativePath: string;
    readonly name: string;
    readonly size: number;
}

export type PickedFolder<F extends PickedFile> =
    | { readonly ok: true; readonly files: ReadonlyArray<{ readonly path: string; readonly file: F }>; readonly skipped: number; readonly size: number }
    | { readonly ok: false; readonly reason: string };

const hidden = (path: string): boolean => path.split("/").some((part) => part.startsWith("."));

export const pickFolder = <F extends PickedFile>(picked: ReadonlyArray<F>): PickedFolder<F> =>
{
    const all = picked.map((file) =>
    {
        const parts = (file.webkitRelativePath === "" ? file.name : file.webkitRelativePath).split("/");

        return { path: (parts.length > 1 ? parts.slice(1) : parts).join("/"), file };
    });
    const files = all.filter((each) => !hidden(each.path));
    const size = files.reduce((sum, each) => sum + each.file.size, 0);

    if (!files.some((each) => each.path === SKILL_ENTRY))
    {
        return { ok: false, reason: "맨 위에 SKILL.md가 있는 폴더를 선택해 주세요." };
    }

    if (size > SKILL_FOLDER_LIMIT)
    {
        return { ok: false, reason: `스킬 폴더는 모두 합쳐 ${Math.floor(SKILL_FOLDER_LIMIT / 1024 / 1024)}MB까지 업로드할 수 있어요.` };
    }

    return { ok: true, files, skipped: all.length - files.length, size };
};

/** 사람이 읽는 크기다 */
export const sizeLabel = (bytes: number): string =>
    bytes < 1024 ? `${bytes}B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)}KB` : `${(bytes / 1024 / 1024).toFixed(1)}MB`;

/** 앞 버전과 비교한 파일마다의 바뀜. 경로를 키로 찾는다. 첫 버전이면 비교하지 않는다 */
export const changesOf = (
    before: ReadonlyArray<{ readonly path: string; readonly sha256: string }> | undefined,
    after: ReadonlyArray<{ readonly path: string; readonly sha256: string }>,
): ReadonlyMap<string, FileChange> => new Map(before === undefined ? [] : compareSkillFiles(before, after).map((each) => [each.path, each.change]));
