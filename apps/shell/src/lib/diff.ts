/**
 * `git diff` 꼴의 패치(드라이브의 변경 사항, `files.changed`)를 파일마다 줄로 나눈다. 「변경 사항」 칸이 tyohnn 의 DiffView 로 그린다.
 *
 * ⚠ 줄 번호는 덩어리 머리(`@@ -a,b +c,d @@`)에서 세기 시작한다. 바이너리 파일은 줄 없이 선다.
 */
export type PatchLine =
    | { readonly kind: "hunk"; readonly text: string }
    | { readonly kind: "context" | "add" | "del"; readonly old?: number; readonly new?: number; readonly text: string };

export interface PatchFile
{
    readonly path: string;
    readonly lines: ReadonlyArray<PatchLine>;
}

export const parsePatch = (patch: string): ReadonlyArray<PatchFile> =>
{
    const files: Array<{ path: string; lines: Array<PatchLine> }> = [];
    let oldLine = 0;
    let newLine = 0;

    for (const raw of patch.split("\n"))
    {
        if (raw.startsWith("diff --git "))
        {
            const path = / b\/(.+)$/.exec(raw)?.[1] ?? raw.slice("diff --git ".length);

            files.push({ path, lines: [] });
            continue;
        }

        const file = files.at(-1);

        if (file === undefined || raw.startsWith("+++ ") || raw.startsWith("--- ") || raw.startsWith("index ") || raw.startsWith("new file") || raw.startsWith("deleted file"))
        {
            continue;
        }

        const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);

        if (hunk !== null)
        {
            oldLine = Number(hunk[1]);
            newLine = Number(hunk[2]);
            file.lines.push({ kind: "hunk", text: raw });
            continue;
        }

        if (raw.startsWith("+"))
        {
            file.lines.push({ kind: "add", new: newLine, text: raw.slice(1) });
            newLine += 1;
        }
        else if (raw.startsWith("-"))
        {
            file.lines.push({ kind: "del", old: oldLine, text: raw.slice(1) });
            oldLine += 1;
        }
        else if (raw.startsWith(" "))
        {
            file.lines.push({ kind: "context", old: oldLine, new: newLine, text: raw.slice(1) });
            oldLine += 1;
            newLine += 1;
        }
    }

    return files;
};
