import { reviewOutcome, reviewPlan, settleReview, unreadableReview, type ReviewAnswer, type SkillFile, type SkillReview, type SkillVersion } from "@os-playground/agents";

import { ModelUnavailableError } from "./anthropic-messages";
import type { KernelConfig } from "./config";
import { skillFileBytes, skillFilesOf } from "./skill-folders";

/**
 * 스킬 버전의 점검(2026-11-07, 사람의 결정). 시계가 점검을 기다리는 버전을 꺼내 리뷰어에게 읽히고, 결과를 버전에 적는다.
 *
 * ⚠ **에이전트가 낸 제안은 점검을 지나면 곧바로 선다.** 걸리거나 다 읽지 못하면 제안으로 남아 사람이 정한다. 사람이 올린 버전은 경고만 받는다(`reviewOutcome`).
 * ⚠ **다 읽지 못한 버전은 모델을 호출하지 않는다.** 바이너리가 있거나 텍스트가 한도를 넘거나 바이트를 찾지 못하면 곧바로 `unreadable` 로 적는다.
 * ⚠ **이름만 그림인 파일은 읽지 못한 파일이다.** 그림은 텍스트로 읽지 않으므로 헤더 바이트가 그 형식인지 본다(`looksLike`). 스크립트를 `.png` 로 숨기지 못하게 한다.
 * ⚠ 모델에 닿지 못하면(`ModelUnavailableError`) 적지 않고 다음 시계에 다시 한다. 모델이 꼴이 틀린 답을 내면 다시 해도 같으니 `unreadable` 로 적어
 *    사람에게 넘긴다. 같은 버전을 되풀이해 호출하며 턴을 막지 않게 한다. 조직마다 한 번에 `REVIEW_BATCH` 개까지만 본다.
 * ⚠ 녹화 재생 · 테스트에서는 리뷰어가 없어 실행되지 않는다. 그때 에이전트의 제안은 지금처럼 사람이 정한다.
 */
export const REVIEW_BATCH = 5;

export interface ReviewInput
{
    readonly skill: string;
    readonly files: ReadonlyArray<{ readonly path: string; readonly text: string }>;
    /** 읽지 않고 이름만 넘기는 그림 */
    readonly images: ReadonlyArray<{ readonly path: string; readonly size: number }>;
}

/** 버전을 읽고 답을 내는 리뷰어. 실물은 모델이고(`skill-reviewer-anthropic.ts`) 테스트는 가짜다 */
export interface SkillReviewer
{
    /** 점검에 적는 리뷰어의 이름(모델) */
    readonly name: string;
    review(input: ReviewInput): Promise<ReviewAnswer>;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

const startsWith = (bytes: Uint8Array, head: ReadonlyArray<number>, offset = 0): boolean => head.every((byte, index) => bytes[offset + index] === byte);

/** 헤더 바이트가 그 그림 형식인가 */
const looksLike = (mediaType: string, bytes: Uint8Array): boolean =>
{
    switch (mediaType)
    {
        case "image/png":
            return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        case "image/jpeg":
            return startsWith(bytes, [0xff, 0xd8, 0xff]);
        case "image/gif":
            return startsWith(bytes, [0x47, 0x49, 0x46, 0x38]);
        case "image/webp":
            return startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8);
        case "image/avif":
            return startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4);
        default:
            return false;
    }
};

/**
 * 바이트 전체가 UTF-8 텍스트로 읽히는가. 진짜 그림은 헤더 뒤에 UTF-8 로 읽히지 않는 바이트가 꼭 섞인다.
 *
 * ⚠ 헤더 바이트만으로는 그림이라 믿지 않는다(Vercel 보안 리뷰 #31). 에이전트는 `skill.propose` 로 UTF-8 텍스트만 올리므로 `GIF8` 로 시작하는 텍스트를
 *    `.gif` 로 내면 헤더는 맞는다. 그 뒤의 지시문을 리뷰어가 읽지 못한 채 버전 전체가 통과하던 것을 막는다.
 */
const readsAsText = (bytes: Uint8Array): boolean =>
{
    try
    {
        decoder.decode(bytes);

        return true;
    }
    catch
    {
        return false;
    }
};

/** 그림이라 적힌 파일 가운데 헤더 바이트가 맞지 않거나, 바이트를 찾지 못했거나, 통째로 텍스트로 읽히는 것은 형식을 모르는 파일로 실행한다 */
const checkedImages = async (version: SkillVersion, files: ReadonlyArray<SkillFile>, images: ReadonlySet<string>, config: KernelConfig): Promise<ReadonlyArray<SkillFile>> =>
    Promise.all(files.map(async (file) =>
    {
        if (!images.has(file.path))
        {
            return file;
        }

        const read = await skillFileBytes(version, file.path, config);

        return read !== undefined && looksLike(file.mediaType, read.bytes) && !readsAsText(read.bytes) ? file : { ...file, mediaType: "application/octet-stream" };
    }));

/** 리뷰어가 읽을 텍스트. 하나라도 읽지 못하면 `undefined` 다 */
const textsOf = async (version: SkillVersion, paths: ReadonlyArray<string>, config: KernelConfig): Promise<ReadonlyArray<{ readonly path: string; readonly text: string }> | undefined> =>
{
    const texts: Array<{ readonly path: string; readonly text: string }> = [];

    for (const path of paths)
    {
        const read = await skillFileBytes(version, path, config);

        if (read === undefined)
        {
            return undefined;
        }

        try
        {
            texts.push({ path, text: decoder.decode(read.bytes) });
        }
        catch
        {
            return undefined;
        }
    }

    return texts;
};

/** 버전 하나를 점검한다. 모델에 닿지 못하면 던진다 */
export const reviewVersion = async (skill: string, version: SkillVersion, reviewer: SkillReviewer, config: KernelConfig, now: Date = new Date()): Promise<SkillReview> =>
{
    const listed = skillFilesOf(version);
    const files = await checkedImages(version, listed, new Set(reviewPlan(listed).inert.map((file) => file.path)), config);
    const plan = reviewPlan(files);
    const at = now.toISOString();

    if (plan.overLimit || plan.opaque.length > 0)
    {
        return unreadableReview(plan, files, reviewer.name, at);
    }

    const texts = await textsOf(version, plan.text.map((file) => file.path), config);
    const unread = (reason: string): SkillReview => ({ status: "unreadable", summary: "다 읽지 못해 사람이 봐야 해요.", findings: [{ severity: "medium", reason }], reviewer: reviewer.name, reviewedAt: at });

    if (texts === undefined)
    {
        return unread("파일을 모두 찾지 못해 점검하지 못했어요.");
    }

    try
    {
        const answer = await reviewer.review({ skill, files: texts, images: plan.inert.map((file) => ({ path: file.path, size: file.size })) });

        return settleReview(plan, answer, files, reviewer.name, at);
    }
    catch (error)
    {
        if (error instanceof ModelUnavailableError)
        {
            throw error;
        }

        console.warn(`[kernel] 리뷰어가 꼴이 틀린 답을 냈어요(${skill} v${version.version}): ${error instanceof Error ? error.message : String(error)}`);

        return unread("리뷰어가 답하지 못했어요.");
    }
};

/** 점검을 기다리는 버전을 점검한다. 적은 수를 돌려준다 */
export const reviewSkills = async (config: KernelConfig, reviewer: SkillReviewer, now: Date = new Date(), limit: number = REVIEW_BATCH): Promise<number> =>
{
    let reviewed = 0;

    for (const version of await config.store.listUnreviewedSkillVersions(config.tenantId, limit))
    {
        const skill = await config.store.getSkill(config.tenantId, version.skillId);

        if (skill === undefined)
        {
            continue;
        }

        try
        {
            const review = await reviewVersion(skill.name, version, reviewer, config, now);
            const recorded = await config.store.recordSkillReview(config.tenantId, version.skillId, version.version, review, reviewOutcome(version, review) === "approve");

            reviewed += typeof recorded === "object" ? 1 : 0;
        }
        catch (error)
        {
            console.warn(`[kernel] 스킬 버전을 점검하지 못했어요(${skill.name} v${version.version}): ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    return reviewed;
};
