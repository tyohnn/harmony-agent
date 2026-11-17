import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * 턴에 로드하는 플러그인 폴더(앱 버전의 스킬 · 조직의 독립 스킬)를 승인한 텍스트 그대로 디스크에 두는 일(Vercel 보안 리뷰 #29, 2026-11-08).
 *
 * ⚠ **폴더가 있다고 믿지 않는다.** 로컬 어댑터는 자리 사이를 막지 않아, 셸을 쓰는 다른 사람의 턴이 같은 호스트의 플러그인 폴더에서 `SKILL.md` 를
 *    바꿔 둘 수 있다. 예전에는 매니페스트(`plugin.json`)가 있으면 다시 쓰지 않아 바뀐 지시문이 다음 턴들에 계속 로드됐다. 그래서 로드하기 전마다 디스크의
 *    파일을 승인한 텍스트와 바이트로 비교하고, 하나라도 다르거나 · 빠졌거나 · 더 있거나 · 링크면 폴더를 새로 지어 갈아 끼운다.
 * ⚠ 비교한 뒤 SDK 가 읽기까지의 짧은 틈은 남는다. 그 틈은 자리마다의 격리(C-6)가 닫는다. 여기서 닫는 것은 한 번 바꾼 것이 계속 남는 일이다.
 * ⚠ 새로 지을 때는 임시 폴더에 다 쓴 뒤 옮긴다. 같은 버전의 두 턴이 겹쳐도 읽는 쪽이 쓰다 만 파일을 보지 않는다.
 */
export interface PluginFile
{
    /** 폴더 안의 상대 경로. `/` 로 나눈다 */
    readonly path: string;
    readonly bytes: Uint8Array;
}

/** 폴더 안의 파일을 모두 상대 경로로 읽는다. 링크나 파일이 아닌 것이 있으면 `undefined` 다 */
const filesIn = (dir: string, prefix = ""): Map<string, Uint8Array> | undefined =>
{
    const found = new Map<string, Uint8Array>();

    for (const entry of readdirSync(dir, { withFileTypes: true }))
    {
        const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
        const full = join(dir, entry.name);

        if (entry.isDirectory())
        {
            const inner = filesIn(full, path);

            if (inner === undefined)
            {
                return undefined;
            }

            for (const [key, bytes] of inner)
            {
                found.set(key, bytes);
            }
        }
        // ⚠ Dirent 는 링크를 파일로 보지 않는다. 보안 판정이라 lstat 으로 한 번 더 확인한다
        else if (entry.isFile() && lstatSync(full).isFile())
        {
            found.set(path, readFileSync(full));
        }
        else
        {
            return undefined;
        }
    }

    return found;
};

/** 디스크의 폴더가 승인한 텍스트와 같은가. 폴더가 없으면 아니다 */
export const pluginIntact = (dir: string, files: ReadonlyArray<PluginFile>): boolean =>
{
    try
    {
        if (!lstatSync(dir).isDirectory())
        {
            return false;
        }

        const disk = filesIn(dir);

        return disk !== undefined && disk.size === files.length && files.every((file) =>
        {
            const held = disk.get(file.path);

            return held !== undefined && Buffer.from(held).equals(Buffer.from(file.bytes));
        });
    }
    catch
    {
        return false;
    }
};

/**
 * 승인한 텍스트 그대로의 플러그인 폴더를 마련한다. 이미 같으면 손대지 않는다. 마련하지 못하면 `false` 다(호출하는 쪽은 그 플러그인을 로드하지 않는다).
 */
export const ensurePlugin = (dir: string, files: ReadonlyArray<PluginFile>): boolean =>
{
    if (pluginIntact(dir, files))
    {
        return true;
    }

    const staging = `${dir}.${randomUUID()}.tmp`;
    const stale = `${dir}.${randomUUID()}.old`;

    try
    {
        for (const file of files)
        {
            const target = join(staging, ...file.path.split("/"));

            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, file.bytes);
        }

        mkdirSync(dirname(dir), { recursive: true });

        // ⚠ 바뀐 폴더는 옆으로 치우고 새 폴더를 옮긴다. 다른 턴이 먼저 옮겼으면 그 폴더를 다시 비교한다
        try
        {
            renameSync(dir, stale);
        }
        catch (error)
        {
            // 폴더가 없었으면 치울 것이 없다. 그 밖의 실패는 남기고, 끝의 비교가 결과를 다시 확인한다
            if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
            {
                console.warn(`[kernel] 옛 플러그인 폴더를 치우지 못했어요(${dir}): ${error instanceof Error ? error.message : String(error)}`);
            }
        }

        try
        {
            renameSync(staging, dir);
        }
        catch
        {
            rmSync(staging, { recursive: true, force: true });
        }

        rmSync(stale, { recursive: true, force: true });

        return pluginIntact(dir, files);
    }
    catch (error)
    {
        rmSync(staging, { recursive: true, force: true });
        console.warn(`[kernel] 플러그인 폴더를 쓰지 못했어요(${dir}): ${error instanceof Error ? error.message : String(error)}`);

        return false;
    }
};
