import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import { Result, Schema } from "effect";

import type { SpecDrive } from "./spec";
import type { DriveChange, DrivePull, DriveSaved } from "./wire";
import { errorText } from "../failure";

/**
 * 자리의 디스크에 맞춘 드라이브의 디스크 쪽 일(실행 구조 C-3). 실행기가 턴 앞에 받고(`pullDrive`) 턴 끝에 바뀐 파일을 업로드한다(`pushDrive`).
 *
 * ⚠ **판정하지 않는다.** 받을 것 · 어느 공간의 어느 경로인지 · 올려도 되는지는 서버가 정하고, 여기는 바이트를 디스크에 두고 해시로 바뀐 것을 찾는다.
 * ⚠ **어디까지 받았는지는 맞춘 목록(`manifest`)에 적는다.** 파일마다 받은 버전 · 그때의 해시 · 크기 · 고친 때다. 크기와 고친 때가 같으면 해시를 다시 계산하지 않는다.
 *    올리지 못한 파일은 그 해시(`held`)를 적어 같은 내용을 턴마다 다시 올리지 않는다.
 * ⚠ **같은 자리의 차례는 맞추기를 하나씩 한다.** 코디네이터의 채널 세션과 그 채널 스레드의 세션이 같은 디스크를 쓰므로 맞춘 목록 옆의 잠금 폴더로 막는다.
 * ⚠ **심볼릭 링크는 따라가지 않는다.** 올릴 때는 건너뛰고, 받을 때는 그 위치의 링크를 삭제하고 쓴다. 쓸 폴더가 드라이브 밖으로 풀리면 쓰지 않는다.
 * ⚠ 디스크에서 삭제한 파일은 드라이브에서 삭제하지 않는다. 다음 턴 앞에 다시 받는다. `rm -rf` 한 번이 공간을 비우지 않게 한다.
 */
const ManifestEntry = Schema.Struct({
    version: Schema.Number,
    hash: Schema.optionalKey(Schema.String),
    held: Schema.optionalKey(Schema.String),
    size: Schema.Number,
    mtimeMs: Schema.Number,
});

const Manifest = Schema.Struct({ files: Schema.Record(Schema.String, ManifestEntry) });

type ManifestEntry = typeof ManifestEntry.Type;

type Files = Record<string, ManifestEntry>;

const readManifest = (path: string): Files =>
{
    try
    {
        const decoded = Schema.decodeUnknownResult(Manifest)(JSON.parse(readFileSync(path, "utf8")));

        return Result.isSuccess(decoded) ? { ...decoded.success.files } : {};
    }
    catch
    {
        return {};
    }
};

const writeManifest = (path: string, files: Files): void =>
{
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.next`, JSON.stringify({ files }));
    renameSync(`${path}.next`, path);
};

const hashOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/**
 * 드라이브 뿌리 아래의 위치를 디스크 경로로 옮긴다. 밖으로 나가는 위치는 `undefined` 다.
 * ⚠ 조각 검사는 `@os-playground/agents` 의 `seatFolder` 와 같다. 실행기는 샌드박스 안에서 실행되는 작은 프로그램이라 도메인 패키지를 로드하지 않고 따로 둔다.
 */
const diskPath = (root: string, file: string): string | undefined =>
{
    const parts = file.split("/");

    return file.includes("\\") || parts.some((part) => part === "" || part === "." || part === "..") ? undefined : join(root, ...parts);
};

/**
 * 그 폴더가 드라이브 안에 풀리는가. 아직 없는 폴더면 있는 가장 가까운 윗 폴더로 확인한다. 중간 폴더가 링크로 밖을 가리키면 아니다.
 *
 * ⚠ 폴더를 만들기 전에 확인한다. `mkdirSync` 는 윗 폴더의 링크를 따라가므로, 만든 뒤에 확인하면 드라이브 밖에 빈 폴더가 이미 선 뒤다.
 */
const insideRoot = (root: string, folder: string): boolean =>
{
    const base = realpathSync(root);
    let probe = folder;

    while (!existsSync(probe) && dirname(probe) !== probe)
    {
        probe = dirname(probe);
    }

    const real = realpathSync(probe);

    return real === base || real.startsWith(`${base}${sep}`);
};

/** 턴 앞에 함께 받는 파일 수 */
const PULL_WORKERS = 4;

const LOCK_STALE_MS = 120_000;

const LOCK_WAIT_MS = 60_000;

/** 잠금을 쥔 동안 그 시각을 고치는 간격. 답을 오래 기다려도(`DRIVE_WAIT_MS`) 잠금이 오래된 것으로 보이지 않는다 */
const LOCK_BEAT_MS = 10_000;

const lockOwner = (lock: string): string | undefined =>
{
    try
    {
        return readFileSync(join(lock, "owner"), "utf8");
    }
    catch
    {
        return undefined;
    }
};

/**
 * 오래된 잠금(앞 실행기가 죽었다)을 제거한다. 제거하기 전에 제 이름으로 옮겨 하나만 이기게 한다. 둘이 함께 오래됐다고 보고 삭제하면, 먼저 이긴 쪽이 새로 세운 잠금을
 * 나중 쪽이 삭제해 둘이 함께 쥐게 된다. 옮긴 뒤에 다시 확인해서 오래되지 않았으면(그사이 살아났다) 돌려놓는다.
 *
 * ⚠ 옮긴 이름은 실행할 때 정해지므로 Turbopack 이 경로를 좁히지 못하고 저장소 전체를 함수에 실으려 한다. 이 코드는 샌드박스 안의 실행기에서 실행되고
 *    서버의 파일을 읽지 않으므로 `turbopackIgnore` 로 추적에서 뺀다.
 */
const takeOver = (lock: string, owner: string): boolean =>
{
    try
    {
        if (!existsSync(lock) || Date.now() - statSync(lock).mtimeMs <= LOCK_STALE_MS)
        {
            return false;
        }

        const moved = `${lock}.${owner}`;

        renameSync(lock, moved);

        if (Date.now() - statSync(/*turbopackIgnore: true*/ moved).mtimeMs <= LOCK_STALE_MS)
        {
            renameSync(moved, lock);

            return false;
        }

        rmSync(moved, { recursive: true, force: true });

        return true;
    }
    catch
    {
        return false;
    }
};

/**
 * 잠금 폴더를 세워 맞추기를 하나씩 한다. 오래된 잠금(앞 실행기가 죽었다)은 제거한다. 기다려도 못 잡으면 `undefined` 다.
 * ⚠ 쥔 동안 잠금의 시각을 고쳐 살아 있음을 알리고, 끝에는 제 표(`owner`)가 그대로일 때만 잠금을 삭제한다. 남이 제거하고 다시 세운 잠금을 삭제하지 않는다.
 */
const withLock = async <A>(path: string, run: () => Promise<A>): Promise<A | undefined> =>
{
    const lock = `${path}.lock`;
    const owner = randomUUID();
    const until = Date.now() + LOCK_WAIT_MS;

    mkdirSync(dirname(lock), { recursive: true });

    while (true)
    {
        try
        {
            mkdirSync(lock);
            writeFileSync(join(lock, "owner"), owner);
            break;
        }
        catch
        {
            if (takeOver(lock, owner))
            {
                continue;
            }

            if (Date.now() > until)
            {
                return undefined;
            }

            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }

    const beat = setInterval(() =>
    {
        try
        {
            const now = new Date();

            utimesSync(lock, now, now);
        }
        catch
        {
            // 잠금이 걷혔으면 고칠 것이 없다
        }
    }, LOCK_BEAT_MS);

    try
    {
        return await run();
    }
    finally
    {
        clearInterval(beat);

        if (lockOwner(lock) === owner)
        {
            rmSync(lock, { recursive: true, force: true });
        }
    }
};

/** 서명한 주소에서 바이트를 받는다. 테스트는 가짜를 넣는다 */
export type FetchBytes = (url: string) => Promise<Uint8Array>;

const fetchBytes: FetchBytes = async (url) =>
{
    const response = await fetch(url);

    if (!response.ok)
    {
        throw new Error(`드라이브의 바이트를 받지 못했어요(${response.status})`);
    }

    return new Uint8Array(await response.arrayBuffer());
};

const stamp = (path: string): Pick<ManifestEntry, "size" | "mtimeMs"> =>
{
    const stat = statSync(path);

    return { size: stat.size, mtimeMs: stat.mtimeMs };
};

/** 그 위치에 무엇이 있는지. 링크는 따라가지 않는다. 보통 파일이면 `true`, 다른 것이면 `false`, 없으면 `undefined` 다 */
const isFileAt = (path: string): boolean | undefined =>
{
    try
    {
        return lstatSync(path).isFile();
    }
    catch
    {
        return undefined;
    }
};

/** 받은 바이트를 디스크에 둔다. 그 위치의 링크는 삭제하고 쓰고, 폴더가 드라이브 밖으로 풀리면 쓰지 않는다 */
const place = (root: string, path: string, bytes: Uint8Array): boolean =>
{
    if (!insideRoot(root, dirname(path)))
    {
        return false;
    }

    mkdirSync(dirname(path), { recursive: true });

    // ⚠ 그 위치에 링크가 있으면 따라가지 않고 링크를 삭제한다(끊긴 링크는 existsSync 가 못 본다)
    if (isFileAt(path) !== undefined)
    {
        rmSync(path, { recursive: true, force: true });
    }

    writeFileSync(path, bytes);

    return true;
};

/**
 * 턴 앞에 받는다. 디스크에 있는 버전을 서버에 알리고(`ask`), 받은 답대로 삭제하고 받는다. 받지 못한 파일은 맞춘 목록을 고치지 않아 다음 턴에 다시 받는다.
 */
export const pullDrive = async (drive: SpecDrive, ask: (files: ReadonlyArray<{ readonly file: string; readonly version: number }>) => Promise<DrivePull | undefined>, fetcher: FetchBytes = fetchBytes): Promise<void> =>
{
    mkdirSync(drive.root, { recursive: true });

    await withLock(drive.manifest, async () =>
    {
        const files = readManifest(drive.manifest);
        const present = Object.entries(files).filter(([file]) =>
        {
            const path = diskPath(drive.root, file);

            return path !== undefined && isFileAt(path) === true;
        });
        const answer = await ask(present.map(([file, entry]) => ({ file, version: entry.version })));

        if (answer === undefined)
        {
            return;
        }

        for (const file of answer.remove)
        {
            const path = diskPath(drive.root, file);

            // ⚠ 삭제할 위치가 폴더로 바뀌었어도 이 한 파일에서 멈추고 나머지 맞추기는 이어 간다
            try
            {
                if (path !== undefined && insideRoot(drive.root, dirname(path)))
                {
                    rmSync(path, { recursive: true, force: true });
                }
            }
            catch (error)
            {
                console.error(`[runner] 드라이브의 파일을 삭제하지 못했어요(${file}): ${errorText(error)}`);
            }

            delete files[file];
        }

        // ⚠ 한꺼번에 받지 않고 몇 개씩 받아 연결과 메모리가 받을 파일 수만큼 늘지 않게 한다
        const queue = [...answer.put];
        const receive = async (each: DrivePull["put"][number]): Promise<void> =>
        {
            const path = diskPath(drive.root, each.file);

            if (path === undefined)
            {
                return;
            }

            try
            {
                const bytes = "data" in each.source ? new Uint8Array(Buffer.from(each.source.data, "base64")) : await fetcher(each.source.url);

                if (place(drive.root, path, bytes))
                {
                    files[each.file] = { version: each.version, hash: hashOf(bytes), ...stamp(path) };
                }
            }
            catch (error)
            {
                console.error(`[runner] 드라이브의 파일을 받지 못했어요(${each.file}): ${errorText(error)}`);
            }
        };

        await Promise.all(Array.from({ length: PULL_WORKERS }, async () =>
        {
            for (let each = queue.shift(); each !== undefined; each = queue.shift())
            {
                await receive(each);
            }
        }));

        writeManifest(drive.manifest, files);
    });
};

/** 드라이브 안의 보통 파일 모두(드라이브 뿌리 아래의 위치). 링크와 하드 링크(이름이 둘 이상인 파일, 드라이브 밖의 파일일 수 있다)는 건너뛴다 */
const walk = (root: string, folder: string = root): ReadonlyArray<string> =>
    readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    {
        const path = join(folder, entry.name);

        if (entry.isDirectory())
        {
            return walk(root, path);
        }

        return entry.isFile() && lstatSync(path).nlink === 1 ? [relative(root, path).split(sep).join("/")] : [];
    });

/**
 * 턴 끝에 올린다. 받은 때와 해시가 다른 파일과 새 파일을 서버에 보내고(`ask`), 새 버전으로 적힌 파일만 맞춘 목록의 버전을 올린다. 사본으로 올렸으면 그대로 두어
 * 다음 턴 앞에 원본의 새 버전을 받고, 올리지 않았으면 그 해시를 적어 같은 내용을 다시 보내지 않는다.
 */
export const pushDrive = async (drive: SpecDrive, ask: (files: ReadonlyArray<DriveChange>) => Promise<DriveSaved | undefined>): Promise<void> =>
{
    if (!existsSync(drive.root))
    {
        return;
    }

    await withLock(drive.manifest, async () =>
    {
        const files = readManifest(drive.manifest);
        const changes: Array<DriveChange & { readonly hash: string; readonly seen: Pick<ManifestEntry, "size" | "mtimeMs"> }> = [];
        let load = 0;

        for (const file of walk(drive.root))
        {
            const path = join(drive.root, ...file.split("/"));
            const entry = files[file];
            const seen = stamp(path);

            if (entry !== undefined && entry.size === seen.size && entry.mtimeMs === seen.mtimeMs)
            {
                continue;
            }

            const bytes = readFileSync(path);
            const hash = hashOf(bytes);

            if (entry !== undefined && (entry.hash === hash || entry.held === hash))
            {
                files[file] = { ...entry, ...seen };
                continue;
            }

            // ⚠ 턴 하나에 담는 상한(`batch`)을 넘는 파일은 맞춘 목록을 고치지 않고 두어 다음 턴에 올린다
            const carried = bytes.length > drive.limit ? 0 : bytes.length;

            if (changes.length >= drive.batch.files || load + carried > drive.batch.bytes)
            {
                continue;
            }

            load += carried;
            changes.push({ file, baseVersion: entry?.version ?? 0, size: bytes.length, ...(bytes.length > drive.limit ? {} : { data: bytes.toString("base64") }), hash, seen });
        }

        const answer = changes.length === 0 ? undefined : await ask(changes.map(({ hash: _hash, seen: _seen, ...change }) => change));

        for (const result of answer?.results ?? [])
        {
            const change = changes.find((each) => each.file === result.file);
            const entry = files[result.file];

            if (change === undefined || result.outcome === "copied")
            {
                continue;
            }

            files[result.file] = result.outcome === "written"
                ? { version: result.version, hash: change.hash, ...change.seen }
                : { ...(entry ?? { version: 0 }), held: change.hash, ...change.seen };
        }

        writeManifest(drive.manifest, files);
    });
};
