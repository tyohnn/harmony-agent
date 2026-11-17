import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { ensured, SANDBOX_PATHS, type SandboxFile, type SandboxMachine } from "./sandbox-port";
import type { TurnSpec } from "./spec";

/**
 * 명세의 플러그인 폴더를 샌드박스의 `.plugins/<해시>` 로 올린다. 기본 사용자가 쓰는 폴더라 에이전트 사용자가 고치지 못한다.
 */
/** 플러그인 폴더 하나로 올리는 바이트의 상한. 넘으면 그 플러그인을 올리지 않는다 */
const PLUGIN_BYTES_LIMIT = 32 * 1024 * 1024;

/** 플러그인 폴더의 파일들. 링크는 따라가지 않는다 */
const folderFiles = (root: string): Array<{ readonly rel: string; readonly content: Uint8Array }> =>
{
    const walk = (dir: string): Array<{ readonly rel: string; readonly content: Uint8Array }> =>
        readdirSync(dir).flatMap((name) =>
        {
            const path = join(dir, name);
            const stat = lstatSync(path);

            if (stat.isDirectory())
            {
                return walk(path);
            }

            return stat.isFile() ? [{ rel: relative(root, path).split(sep).join("/"), content: readFileSync(path) }] : [];
        });

    return walk(root);
};

/** 플러그인 폴더 하나를 샌드박스의 경로로. 올릴 파일과 그 폴더의 해시다. 너무 크면 `undefined` 다 */
export const pluginUpload = (path: string): { readonly target: string; readonly files: ReadonlyArray<SandboxFile> } | undefined =>
{
    const files = folderFiles(path).sort((a, b) => a.rel.localeCompare(b.rel));
    const bytes = files.reduce((sum, file) => sum + file.content.byteLength, 0);

    if (bytes > PLUGIN_BYTES_LIMIT)
    {
        return undefined;
    }

    const hash = files.reduce((digest, file) => digest.update(file.rel).update("\0").update(file.content).update("\0"), createHash("sha256")).digest("hex").slice(0, 24);
    const target = `${SANDBOX_PATHS.plugins}/${hash}`;

    return { target, files: files.map((file) => ({ path: `${target}/${file.rel}`, content: file.content })) };
};

/** 플러그인 폴더를 읽어 올릴 것으로. 읽지 못했거나 너무 크면 이유를 돌려준다 */
const pluginUploadOf = (path: string): { readonly kind: "ok"; readonly target: string; readonly files: ReadonlyArray<SandboxFile> } | { readonly kind: "skipped"; readonly reason: string } =>
{
    try
    {
        const upload = pluginUpload(path);

        return upload === undefined ? { kind: "skipped", reason: `${PLUGIN_BYTES_LIMIT} 바이트를 넘어요` } : { kind: "ok", ...upload };
    }
    catch (error)
    {
        return { kind: "skipped", reason: error instanceof Error ? error.message : String(error) };
    }
};

/** 명세의 플러그인을 샌드박스에 올린다. 서버 경로 → 샌드박스 경로 */
export const ensurePlugins = async (machine: SandboxMachine, spec: TurnSpec): Promise<ReadonlyMap<string, string>> =>
{
    const placed = new Map<string, string>();

    for (const plugin of spec.plugins)
    {
        const upload = pluginUploadOf(plugin.path);

        if (upload.kind !== "ok")
        {
            console.warn(`[kernel] 플러그인을 샌드박스에 올리지 못했어요(${plugin.path}): ${upload.reason}`);
            continue;
        }

        // ⚠ 턴마다 삭제하고 다시 쓴다. 샌드박스의 셸이 지난 턴에 플러그인의 지시문을 바꿔 두었어도 이 턴에는 승인한 내용이 올라간다(Vercel 보안 리뷰 #29)
        await ensured(machine, "rm", ["-rf", upload.target], {});
        await machine.writeFiles(upload.files);

        placed.set(plugin.path, upload.target);
    }

    return placed;
};
