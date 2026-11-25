import { copyPath, toHiggsPath, type FileAuthor } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { type KernelConfig } from "./config";
import type { JudgedWrite } from "./drive";
import { sha256, type HiggsChange, type HiggsSession } from "./higgs";
import { higgsAuthorOf, JUDGED_WRITE, readSession, reconcileIndex, type HiggsReady } from "./higgs-drive";

/**
 * 자리의 드라이브가 턴 끝에 Higgs 에 둔 공간으로 올리는 일(2026-11-25, `docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). 턴 하나의 바뀐 파일은 공간마다 commit 하나다.
 *
 * ⚠ **판정은 파일마다 드라이브 API 그대로다**(`judgeDriveWrite`). 여기에 오는 것은 판정을 지난 파일뿐이고, 여기서는 commit 과 충돌만 다룬다.
 * ⚠ **세션은 디스크가 받은 commit 에 연다.** 파일마다 기준 버전의 commit 가운데 가장 늦은 것이고, 그 commit 의 tree 에서 기준 버전과 다른 파일은 그사이
 *    남이 고친 것이라 사본으로 올린다. 그 commit 뒤의 변경은 Higgs 가 합친다.
 * ⚠ **세션은 쓰기(`JUDGED_WRITE`)로 열고 판정을 지난 파일만 넣는다**(INV-AGENT-01). 「고치기」로 공유받은 이도 그 파일은 넣지만, 사본은 주인 공간에 새 파일을
 *    만드는 일이라 주인 공간에 쓸 수 있는 이(`owned`)만 만든다. 아니면 그 파일은 올리지 않는다(`conflict`). 드라이브 API 의 사본 길과 같다.
 * ⚠ **충돌한 파일만 사본이 된다.** Higgs 가 충돌이라 답하면 같은 base 로 세션을 다시 열어 충돌한 파일을 `copyPath` 의 사본으로 바꿔 한 번 더 commit 한다.
 *    사본마저 충돌하면 그 파일은 올리지 않는다(`conflict`).
 * ⚠ 디스크에서 지운 파일은 실행기가 보내지 않으므로 Higgs 에서도 지우지 않는다.
 */
type HeldReason = Extract<SessionEvent, { kind: "drive.synced" }>["held"][number]["reason"];

/** 턴 끝에 올릴 파일 하나. `file` 은 디스크의 경로, `write` 는 판정을 지난 쓰기다 */
export interface SeatWrite
{
    readonly file: string;
    readonly write: JudgedWrite & { readonly bytes: Uint8Array; readonly baseVersion: number };
}

export type SeatWriteResult =
    | { readonly file: string; readonly outcome: "written"; readonly version: number; readonly uploaded: boolean }
    | { readonly file: string; readonly outcome: "copied"; readonly copy: string }
    | { readonly file: string; readonly outcome: "held"; readonly reason: HeldReason };

/** 사본의 이름을 고르는 위 끝. 지금의 사본 이름 짓기와 같다 */
const COPY_ATTEMPTS = 5;

/** commit 을 거듭하는 위 끝. 처음 commit 과, 충돌한 파일을 사본으로 바꾼 commit, 사본마저 충돌했을 때 그것을 뺀 commit 이다 */
const COMMITS = 3;

/** 파일 하나를 이번 commit 에 어떻게 싣는가. 그대로(`put`) · 사본으로(`copy`) · 빼고(`held`) */
type Plan = { readonly kind: "put" } | { readonly kind: "copy"; readonly path: string } | { readonly kind: "held" };

/**
 * 세션을 열 commit 의 후보(기준 버전들의 commit, 늦게 적은 것부터)와 파일마다 디스크가 받은 해시. 처음 쓰는 파일이거나 기준 버전의 줄이 없으면 해시가 없다
 */
const basesOf = async (spaceId: string, writes: ReadonlyArray<SeatWrite>, config: KernelConfig): Promise<{ readonly candidates: ReadonlyArray<string>; readonly hashes: ReadonlyMap<string, string | undefined> }> =>
{
    const hashes = new Map<string, string | undefined>();
    const seen: Array<{ readonly commit: string; readonly at: string }> = [];

    for (const { write } of writes)
    {
        const row = write.baseVersion === 0 ? undefined : (await config.store.driveFileVersions(config.tenantId, spaceId, write.path)).find((each) => each.version === write.baseVersion);
        const body = row?.body ?? undefined;

        hashes.set(write.path, body?.kind === "higgs" ? body.hash : undefined);

        if (row !== undefined && body?.kind === "higgs")
        {
            seen.push({ commit: body.commit, at: row.createdAt });
        }
    }

    return { candidates: [...new Set(seen.sort((left, right) => right.at.localeCompare(left.at)).map((each) => each.commit))], hashes };
};

/**
 * 디스크가 받은 commit. 후보마다 그 tree 가 디스크의 해시와 몇 개 맞는지 세어 가장 많이 맞는 것(같으면 늦게 적은 것)이다. 후보가 없으면 main 이다.
 * 색인의 커서는 main 에서 이어지므로 늦은 commit 이 앞선 commit 을 품지만, 같은 때에 적은 줄은 때로 가리지 못해 tree 로 잰다
 */
const chooseBase = async (place: HiggsReady, candidates: ReadonlyArray<string>, hashes: ReadonlyMap<string, string | undefined>): Promise<string | undefined> =>
{
    let best: { readonly commit: string; readonly score: number } | undefined;

    for (const commit of candidates)
    {
        const session = await readSession(place, commit);

        if (session !== undefined)
        {
            const tree = new Map((await place.spaces.tree(session)).map((file) => [file.path, file.hash]));
            const score = [...hashes].filter(([path, hash]) => tree.get(toHiggsPath(path)) === hash).length;

            if (best === undefined || score > best.score)
            {
                best = { commit, score };
            }
        }
    }

    return best?.commit;
};

/** 아직 쓰이지 않은 사본의 경로. 고를 수 없으면 `undefined` 다 */
const freeCopy = (path: string, agentName: string, taken: Set<string>): string | undefined =>
{
    for (let attempt = 1; attempt <= COPY_ATTEMPTS; attempt += 1)
    {
        const copy = copyPath(path, agentName, attempt);

        if (!taken.has(copy))
        {
            taken.add(copy);

            return copy;
        }
    }

    return undefined;
};

/**
 * 한 공간에 올릴 턴의 파일들을 commit 하나로 넣고 파일마다의 결과를 돌려준다. Higgs 에 닿지 않으면 `HiggsUnavailable` 을 던지고, 부르는 쪽이 그 공간의
 * 파일을 모두 올리지 못한 것으로 알린다.
 */
export const commitSeatWrites = async (
    place: HiggsReady,
    spaceId: string,
    writes: ReadonlyArray<SeatWrite>,
    turn: { readonly agentName: string; readonly author: FileAuthor },
    config: KernelConfig,
    now: Date = new Date(),
): Promise<ReadonlyArray<SeatWriteResult>> =>
{
    // ⚠ 지난 commit 뒤 색인 전에 멈춘 것이 있으면 먼저 따라잡는다. 기준 버전의 줄과 사본 이름이 그 색인을 본다
    await reconcileIndex(place, {}, config, now);

    const { candidates, hashes } = await basesOf(spaceId, writes, config);
    const base = await chooseBase(place, candidates, hashes);
    const indexed = new Set((await config.store.listDriveFiles(config.tenantId, spaceId)).map((entry) => entry.path));
    const open = async (): Promise<HiggsSession> =>
    {
        const session = (base === undefined ? undefined : await place.spaces.open({ drive: place.drive, access: JUDGED_WRITE, author: higgsAuthorOf(turn.author), base }))
            ?? await place.spaces.open({ drive: place.drive, access: JUDGED_WRITE, author: higgsAuthorOf(turn.author) });

        if (session === undefined)
        {
            throw new Error("Higgs 가 세션을 열지 않았어요");
        }

        return session;
    };

    let session = await open();
    const tree = new Map((await place.spaces.tree(session)).map((file) => [file.path, file.hash]));
    const taken = new Set([...indexed, ...[...tree.keys()].map((path) => path.slice(1))]);
    const results = new Map<string, SeatWriteResult>();
    const plans = new Map<string, Plan>();

    for (const { file, write } of writes)
    {
        const mine = hashes.get(write.path);

        // ⚠ 디스크가 받은 바이트 그대로면 올릴 것이 없다
        if (mine !== undefined && mine === sha256(write.bytes))
        {
            results.set(file, { file, outcome: "written", version: write.baseVersion, uploaded: false });
            continue;
        }

        // ⚠ 세션의 base 에서 본 파일이 디스크가 받은 것과 다르면 그사이 남이 고친 것이다
        if (tree.get(toHiggsPath(write.path)) === mine)
        {
            plans.set(file, { kind: "put" });
            continue;
        }

        const copy = write.granted.owned ? freeCopy(write.path, turn.agentName, taken) : undefined;

        plans.set(file, copy === undefined ? { kind: "held" } : { kind: "copy", path: copy });
    }

    const pending = writes.filter(({ file }) => plans.has(file));
    let settled = pending.length === 0;

    for (let attempt = 0; attempt < COMMITS && !settled; attempt += 1)
    {
        const changes: Array<HiggsChange> = [];
        const pathOf = new Map<string, string>();

        for (const { file, write } of pending)
        {
            const plan = plans.get(file);
            const path = plan?.kind === "put" ? write.path : plan?.kind === "copy" ? plan.path : undefined;

            if (path !== undefined)
            {
                pathOf.set(toHiggsPath(path), file);
                changes.push(await place.spaces.put(session, toHiggsPath(path), write.bytes));
            }
        }

        const outcome = changes.length === 0 ? { outcome: "unchanged" as const } : await place.spaces.commit(session, changes, `${turn.agentName}의 턴`);

        if (outcome.outcome !== "conflicted")
        {
            settled = true;
            break;
        }

        // ⚠ 충돌한 파일만 사본으로 바꾸고(사본이 충돌하면 뺀다) 같은 base 로 다시 연다
        for (const conflict of outcome.conflicts)
        {
            const file = pathOf.get(conflict.path);
            const write = writes.find((each) => each.file === file)?.write;
            const plan = file === undefined ? undefined : plans.get(file);

            if (file !== undefined && write !== undefined)
            {
                const copy = plan?.kind === "put" && write.granted.owned ? freeCopy(write.path, turn.agentName, taken) : undefined;

                plans.set(file, copy === undefined ? { kind: "held" } : { kind: "copy", path: copy });
            }
        }

        session = await open();
    }

    // ⚠ 이 턴이 commit 한 경로만 그 쓴 이로 적는다. 올리지 못한 파일의 경로에 선 남의 변경은 시스템의 것이다
    await reconcileIndex(place, { written: { author: turn.author, mediaTypes: new Map(settled ? pending.flatMap(({ file, write }) =>
    {
        const plan = plans.get(file);

        return plan?.kind === "put" ? [[write.path, write.mediaType] as const] : plan?.kind === "copy" ? [[plan.path, write.mediaType] as const] : [];
    }) : []) } }, config, now);

    for (const { file, write } of pending)
    {
        const plan = plans.get(file);
        const row = plan?.kind === "put" ? await config.store.readDriveFile(config.tenantId, spaceId, write.path) : undefined;

        results.set(file, !settled
            ? { file, outcome: "held", reason: "conflict" }
            : plan?.kind === "copy"
            ? { file, outcome: "copied", copy: plan.path }
            : plan?.kind === "put" && row !== undefined
                ? { file, outcome: "written", version: row.version, uploaded: row.version !== write.baseVersion }
                : { file, outcome: "held", reason: "conflict" });
    }

    return writes.flatMap(({ file }) => results.get(file) ?? []);
};
