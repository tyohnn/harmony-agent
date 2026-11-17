import { filesOfVersion, mediaTypeOf, skillObjectKey, SKILL_ENTRY, skillFolderIssue, skillIssueText, type SkillFile, type SkillVersion } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { sha256Hex } from "./drive-bytes";

/**
 * 스킬 폴더(2026-11-07, 사람의 결정). 올린 폴더를 버전의 파일 목록과 바이트로 나누고, 버전의 파일을 읽는다.
 *
 * ⚠ **파일 목록은 DB 에, 바이트는 바이트 저장소에 둔다.** 키는 `skills/<조직>/<sha256>` 이라 버전이 바뀌어도 같은 파일은 한 번만 둔다.
 * ⚠ 루트의 `SKILL.md` 는 버전의 `content` 가 정본이다. 바이트 저장소에 두지 않고, 읽을 때도 `content` 에서 읽는다.
 * ⚠ 텍스트 하나(`string`)를 받으면 `SKILL.md` 하나뿐인 폴더로 본다. 폴더를 받기 전의 창구와 시스템 도구가 그 경로를 쓴다.
 * ⚠ 확장자로 형식을 모르는 파일(`run.sh` · `Makefile`)은 바이트가 UTF-8 텍스트이고 NUL 이 없으면 `text/plain` 으로 적는다. 화면이 텍스트로 미리 보게 한다.
 */
export interface UploadedFile
{
    readonly path: string;
    readonly bytes: Uint8Array;
}

export type SkillUpload = string | ReadonlyArray<UploadedFile>;

export type PreparedFolder =
    | { readonly ok: true; readonly entry: string; readonly files: ReadonlyArray<SkillFile>; readonly blobs: ReadonlyArray<{ readonly key: string; readonly bytes: Uint8Array; readonly mediaType: string }> }
    | { readonly ok: false; readonly reason: string };

const encoder = new TextEncoder();

const UNKNOWN = "application/octet-stream";

const sniffed = (path: string, bytes: Uint8Array): string =>
{
    const known = mediaTypeOf(path, UNKNOWN);

    if (known !== UNKNOWN || bytes.includes(0))
    {
        return known;
    }

    try
    {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);

        return "text/plain";
    }
    catch
    {
        return UNKNOWN;
    }
};

const entryFile = (content: string): SkillFile =>
{
    const bytes = encoder.encode(content);

    return { path: SKILL_ENTRY, size: bytes.length, sha256: sha256Hex(bytes), mediaType: "text/markdown" };
};

/** 올린 폴더를 버전의 파일 목록과 둘 바이트로 나눈다. 서지 않으면 해요체의 이유이다 */
export const prepareFolder = (name: string, upload: SkillUpload, tenantId: string): PreparedFolder =>
{
    const uploaded: ReadonlyArray<UploadedFile> = typeof upload === "string" ? [{ path: SKILL_ENTRY, bytes: encoder.encode(upload) }] : upload;
    const root = uploaded.find((file) => file.path === SKILL_ENTRY);
    let entry: string | undefined;

    try
    {
        entry = root === undefined ? undefined : new TextDecoder("utf-8", { fatal: true }).decode(root.bytes);
    }
    catch
    {
        return { ok: false, reason: "SKILL.md를 UTF-8 텍스트로 저장해 주세요." };
    }

    const issue = skillFolderIssue(name, uploaded.map((file) => ({ path: file.path, size: file.bytes.length })), entry);

    if (issue !== undefined || entry === undefined)
    {
        return { ok: false, reason: issue === undefined ? "폴더 맨 위에 SKILL.md를 넣어 주세요." : skillIssueText(issue) };
    }

    const files = uploaded.map((file): SkillFile => (file.path === SKILL_ENTRY ? entryFile(entry) : { path: file.path, size: file.bytes.length, sha256: sha256Hex(file.bytes), mediaType: sniffed(file.path, file.bytes) }));
    const blobs = uploaded.flatMap((file, index) =>
    {
        const meta = files[index];

        return file.path === SKILL_ENTRY || meta === undefined ? [] : [{ key: skillObjectKey(tenantId, meta.sha256), bytes: file.bytes, mediaType: meta.mediaType }];
    });

    return { ok: true, entry, files, blobs };
};

/** 바이트를 둔다. 같은 키에 같은 바이트가 이미 있으면 그대로 둔다. 하나라도 두지 못하면 `false` 다 */
export const storeBlobs = async (blobs: Extract<PreparedFolder, { ok: true }>["blobs"], config: KernelConfig): Promise<boolean> =>
{
    for (const blob of blobs)
    {
        try
        {
            await config.bytes.put(blob.key, blob.bytes, blob.mediaType);
        }
        catch (error)
        {
            // ⚠ 저장소는 있는 키면 던진다. 키가 해시라 이미 있으면 같은 바이트여야 하므로 해시를 다시 계산한다. 쓰다 만 바이트를 받아 두지 않는다
            const existing = await config.bytes.get(blob.key);

            if (existing === undefined || skillObjectKey(config.tenantId, sha256Hex(existing)) !== blob.key)
            {
                console.warn(`[kernel] 스킬 파일의 바이트를 두지 못했어요(${blob.key}): ${error instanceof Error ? error.message : String(error)}`);

                return false;
            }
        }
    }

    return true;
};

/** 버전의 파일들. 폴더를 받기 전에 올린 버전은 `SKILL.md` 하나다 */
export const skillFilesOf = (version: Pick<SkillVersion, "files" | "content">): ReadonlyArray<SkillFile> => filesOfVersion(version, () => entryFile(version.content));

/** 버전의 파일 하나의 바이트. 버전에 없는 경로이거나 바이트를 찾지 못하면 `undefined` 다 */
export const skillFileBytes = async (version: Pick<SkillVersion, "files" | "content">, path: string, config: KernelConfig): Promise<{ readonly file: SkillFile; readonly bytes: Uint8Array } | undefined> =>
{
    const file = skillFilesOf(version).find((each) => each.path === path);

    if (file === undefined)
    {
        return undefined;
    }

    if (file.path === SKILL_ENTRY)
    {
        return { file, bytes: encoder.encode(version.content) };
    }

    const bytes = await config.bytes.get(skillObjectKey(config.tenantId, file.sha256));

    return bytes === undefined ? undefined : { file, bytes };
};
