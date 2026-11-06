import { randomUUID } from "node:crypto";

import { approvalPath, isApprovalPath, isMemoryFile, memoryFileIssue, type ProposedWrite, type SpaceScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { listSpace, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { fileAccess } from "./drive-access";
import { postToInbox } from "./inbox";

/**
 * 에이전트 공간에 쓰는 정리의 승인(2026-11-06, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md` 「아직 열린 것」).
 *
 * 에이전트 공간은 그 배포의 모든 대화에 실리고 조직 모두가 읽는다. 공개 채널 · 사람 없는 실행의 날것에서 뽑은 사실이 사람의 눈 없이 거기 오르지 않도록,
 * 정리기는 에이전트 공간에 바로 쓰지 않고 같은 공간의 숨은 폴더(`memory/.proposed/…`)에 쓸 글을 제안으로 두고 알린다. 조직 소유자가 받아들이면 그때 쓴다.
 *
 * | 고르기 | 하는 일 |
 * |---|---|
 * | `approve` | 제안을 목표 파일의 새 판으로 쓰고 제안을 지운다. 목표 파일이 제안한 뒤 바뀌었으면 쓰지 않고 충돌로 답한다 |
 * | `reject` | 목표 파일은 그대로 두고 제안만 지운다 |
 *
 * ⚠ **고르는 이는 사람이다.** 에이전트 · 앱 · 정리기가 자기 제안을 받아들이지 못한다. 쓰기는 드라이브 API 그대로라서 그 공간에 쓸 수 있는 이(조직 소유자)만 한다.
 * ⚠ 같은 날것이 같은 파일을 두 번 제안하지 않는다(다시 잡힌 날것). 받아들인 글은 사람이 쓴 판이고 내력에는 고른 사람이 남는다.
 */
export type ProposalMark = { readonly kind: "proposed"; readonly proposal: ProposedWrite } | { readonly kind: "exists" } | { readonly kind: "denied" } | { readonly kind: "conflict" };

/** 정리기가 쓸 글을 제안으로 둔다. 제안 파일을 쓰고 그 파일의 meta 에 목표를 적은 뒤 받은편지함에 알린다 */
export const proposeWrite = async (
    scope: SpaceScope,
    target: string,
    found: { readonly content: string; readonly baseVersion: number; readonly captureId: string; readonly name: string },
    by: DriveCaller,
    config: KernelConfig,
    now: Date,
): Promise<ProposalMark> =>
{
    if (!isMemoryFile(target))
    {
        return { kind: "denied" };
    }

    const taken = (await listSpace(scope, by, config)) ?? [];

    if (taken.some((entry) => entry.shared === undefined && isApprovalPath(entry.path) && entry.meta?.proposal?.target === target && entry.meta.proposal.captureId === found.captureId))
    {
        return { kind: "exists" };
    }

    const id = randomUUID();
    const path = approvalPath(target, id);
    const written = await writeDriveFile(scope, { path, content: found.content, baseVersion: 0 }, by, config, now);

    if (written?.kind !== "written")
    {
        return written?.kind === "conflict" ? { kind: "conflict" } : { kind: "denied" };
    }

    const granted = await fileAccess(scope, path, by, config);
    const proposal: ProposedWrite = { id, target, baseVersion: found.baseVersion, captureId: found.captureId, at: now.toISOString() };

    if (granted?.spaceId === undefined || !(await config.store.setDriveFileMeta(config.tenantId, granted.spaceId, path, written.version.version, { proposal })))
    {
        return { kind: "conflict" };
    }

    await postToInbox(
        { title: "에이전트 메모리 승인하기", body: `「${found.name}」을 에이전트 메모리에 적자는 제안이 있어요. 조직 소유자가 에이전트 공간의 드라이브에서 받아들이거나 거절해 주세요.` },
        { type: "memory_compiler", space: scope, path: target },
        config,
        now,
    ).catch((error: unknown) => console.warn(`[kernel] 메모리 제안을 받은편지함에 알리지 못했어요(${target}): ${error instanceof Error ? error.message : String(error)}`));

    return { kind: "proposed", proposal };
};

export type ApprovalChoice = "approve" | "reject";

export type ApprovalResolution =
    | { readonly kind: "resolved"; readonly written: boolean }
    /** 없는 제안이거나 이미 골랐다 */
    | { readonly kind: "missing" }
    /** 사람이 아니거나 그 공간에 쓸 수 없다 */
    | { readonly kind: "denied" }
    /** 제안의 글이 메모리 파일의 규칙에 어긋난다 */
    | { readonly kind: "invalid" }
    /** 제안한 뒤 목표 파일이 바뀌었다 */
    | { readonly kind: "conflict" };

/** 조직 소유자가 제안 하나를 받아들이거나 거절한다 */
export const resolveApproval = async (scope: SpaceScope, proposalFile: string, choice: ApprovalChoice, by: DriveCaller, config: KernelConfig, now: Date = new Date()): Promise<ApprovalResolution> =>
{
    if (by.type !== "user_actor")
    {
        return { kind: "denied" };
    }

    const granted = isApprovalPath(proposalFile) ? await fileAccess(scope, proposalFile, by, config) : undefined;
    const current = granted === undefined ? undefined : await readDriveFile(scope, proposalFile, by, config);
    const proposal = current?.meta?.proposal;

    if (granted === undefined || current === undefined || proposal === undefined)
    {
        return { kind: "missing" };
    }

    if (!granted.writable || !granted.owned)
    {
        return { kind: "denied" };
    }

    let written = false;

    if (choice === "approve")
    {
        const content = current.content;

        if (content === null || content.trim() === "" || !isMemoryFile(proposal.target) || memoryFileIssue(proposal.target, content) !== undefined)
        {
            return { kind: "invalid" };
        }

        const target = await readDriveFile(scope, proposal.target, by, config);

        if ((target?.version ?? 0) !== proposal.baseVersion)
        {
            return { kind: "conflict" };
        }

        const outcome = await writeDriveFile(scope, { path: proposal.target, content, baseVersion: proposal.baseVersion }, by, config, now);

        switch (outcome?.kind)
        {
            case "written":
                written = true;
                break;
            case "unchanged":
                break;
            case "conflict":
                return { kind: "conflict" };
            case "invalid":
                return { kind: "invalid" };
            default:
                return { kind: "denied" };
        }
    }

    // ⚠ 제안은 고른 뒤에 지운다. 지우지 못해도 목록에 서지 않는 자리라 고르기는 끝난 것이다
    await writeDriveFile(scope, { path: proposalFile, content: null, baseVersion: current.version }, by, config, now).catch(() => undefined);

    return { kind: "resolved", written };
};
