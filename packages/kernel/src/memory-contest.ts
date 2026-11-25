import { randomUUID } from "node:crypto";

import { isMemoryFile, memoryFileIssue, proposalPath, settleContest, type ContestChoice, type ContestedClaim, type SpaceScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { fileAccess } from "./drive-access";
import { postToInbox } from "./inbox";
import { loggedAs } from "./failure";

/**
 * 메모리의 충돌(2026-11-06, Living Brain 의 `contested` · `resolve`, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`).
 *
 * 정리기가 새로 배운 것이 파일에 적힌 것과 맞지 않으면 파일을 고치지 않고 두 주장과 출처를 그 파일의 meta(`contested`)에 남긴다. 새 주장을 받아들인
 * 버전은 같은 공간의 숨은 폴더(`memory/.contested/…`)에 제안으로 두고, 그 공간을 읽는 사람의 받은편지함에 알린다. 사람이 메모리 탭에서 선택한다.
 *
 * | 선택하기 | 하는 일 |
 * |---|---|
 * | `new` | 제안을 그 파일의 새 버전으로 쓴다 |
 * | `old` | 파일은 그대로 두고 충돌만 걷는다 |
 * | `manual` | 사람이 쓴 글을 새 버전으로 쓴다 |
 *
 * ⚠ **판정은 드라이브 API 그대로다.** 충돌을 적는 것도 걷는 것도 그 파일에 쓸 수 있는 이만 한다(`fileAccess` 의 `writable`). 정리기는 날것의 청중으로,
 *    사람은 드라이브의 쓰기 판정으로 잰다. 그래서 에이전트 공간의 충돌은 조직 소유자만 선택한다.
 * ⚠ 어느 것을 선택하든 제안 파일을 삭제한다(버전은 내력에 남는다).
 */
export type ContestMark = { readonly kind: "marked"; readonly contest: ContestedClaim } | { readonly kind: "denied" } | { readonly kind: "conflict" };

/** 정리기가 충돌을 적는다. 제안을 쓰고 지금 버전의 meta 에 두 주장을 더한 뒤 받은편지함에 알린다 */
export const markContested = async (
    scope: SpaceScope,
    path: string,
    found: { readonly version: number; readonly claim: string; readonly existing: string; readonly proposal: string; readonly captureId: string },
    by: DriveCaller,
    config: KernelConfig,
    now: Date,
): Promise<ContestMark> =>
{
    const granted = await fileAccess(scope, path, by, config);
    const current = await readDriveFile(scope, path, by, config);

    if (granted?.writable !== true || current === undefined || granted.spaceId === undefined || !isMemoryFile(path))
    {
        return { kind: "denied" };
    }

    if (current.version !== found.version)
    {
        return { kind: "conflict" };
    }

    const id = randomUUID();
    const proposal = proposalPath(path, id);
    const written = await writeDriveFile(scope, { path: proposal, content: found.proposal, baseVersion: 0 }, by, config, now);

    if (written?.kind !== "written")
    {
        // ⚠ 드라이브에 닿지 못했으면 어긋난 것으로 답해 정리기가 다음에 다시 한다
        return written?.kind === "conflict" || written?.kind === "unavailable" ? { kind: "conflict" } : { kind: "denied" };
    }

    const contest: ContestedClaim = { id, claim: found.claim, existing: found.existing, captureId: found.captureId, proposal, at: now.toISOString() };
    const marked = await config.store.setDriveFileMeta(config.tenantId, granted.spaceId, path, current.version, { ...current.meta, contested: [...(current.meta?.contested ?? []), contest] });

    if (!marked)
    {
        return { kind: "conflict" };
    }

    await postToInbox(
        { title: "메모리 충돌 해결하기", body: `「${current.meta?.name ?? path.replace(/^memory\//u, "").replace(/\.md$/u, "")}」에 새로 알게 된 것과 지금 적힌 것이 충돌해요. 메모리 탭에서 어느 쪽을 남길지 선택해 주세요.` },
        { type: "memory_compiler", space: scope, path },
        config,
        now,
    ).catch((error: unknown) => console.warn(`[kernel] 메모리의 충돌을 받은편지함에 알리지 못했어요(${path}): ${error instanceof Error ? error.message : String(error)}`));

    return { kind: "marked", contest };
};

export type ContestResolution =
    | { readonly kind: "resolved"; readonly version: number }
    /** 없는 파일 · 없는 충돌이거나 읽지 못한다 */
    | { readonly kind: "missing" }
    /** 읽기만 한다 */
    | { readonly kind: "denied" }
    /** 사람이 쓴 글이 비었거나 메모리 파일의 규칙에 어긋난다 */
    | { readonly kind: "invalid" }
    | { readonly kind: "conflict" }
    /** 드라이브에 닿지 못해 쓰지 못했다 */
    | { readonly kind: "unavailable" };

/** 사람이 충돌 하나를 선택한다. `manual` 이면 `text` 가 새 버전의 글이다 */
export const resolveContest = async (scope: SpaceScope, path: string, contestId: string, choice: ContestChoice, text: string | undefined, by: DriveCaller, config: KernelConfig, now: Date = new Date()): Promise<ContestResolution> =>
{
    const granted = await fileAccess(scope, path, by, config);
    const current = await readDriveFile(scope, path, by, config);
    const contest = current?.meta?.contested?.find((each) => each.id === contestId);

    if (granted === undefined || current === undefined || contest === undefined || granted.spaceId === undefined)
    {
        return { kind: "missing" };
    }

    if (!granted.writable)
    {
        return { kind: "denied" };
    }

    const replacement = choice === "old" ? undefined : choice === "new" ? (await readDriveFile(scope, contest.proposal, by, config))?.content ?? undefined : text;

    if (choice !== "old" && (replacement === undefined || replacement.trim() === ""))
    {
        return choice === "new" ? { kind: "missing" } : { kind: "invalid" };
    }

    if (replacement !== undefined && memoryFileIssue(path, replacement) !== undefined)
    {
        return { kind: "invalid" };
    }

    let version = current.version;

    if (replacement !== undefined)
    {
        const written = await writeDriveFile(scope, { path, content: replacement, baseVersion: current.version }, by, config, now);

        switch (written?.kind)
        {
            case "written":
                version = written.version.version;
                break;
            case "unchanged":
                break;
            case "conflict":
                return { kind: "conflict" };
            case "invalid":
                return { kind: "invalid" };
            case "unavailable":
                return { kind: "unavailable" };
            default:
                return { kind: "denied" };
        }
    }

    const after = await readDriveFile(scope, path, by, config);

    if (after === undefined || after.version !== version || !(await config.store.setDriveFileMeta(config.tenantId, granted.spaceId, path, version, settleContest(after.meta, contestId))))
    {
        return { kind: "conflict" };
    }

    // ⚠ 제안은 선택한 뒤에 삭제한다. 삭제하지 못해도 목록에 서지 않는 자리라 선택하기는 끝난 것이다
    const proposal = await readDriveFile(scope, contest.proposal, by, config);

    if (proposal !== undefined)
    {
        await writeDriveFile(scope, { path: contest.proposal, content: null, baseVersion: proposal.version }, by, config, now).catch(loggedAs(`선택한 뒤 제안을 삭제하지 못했어요(${contest.proposal})`, undefined));
    }

    return { kind: "resolved", version };
};
