import { reviewOutcome, reviewPlan, settleReview, unreadableReview, type ReviewAnswer, type SkillReview, type SkillVersion } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { skillFileBytes, skillFilesOf } from "./skill-folders";

/**
 * 스킬 판의 점검(2026-11-07, 사람의 결정). 시계가 점검을 기다리는 판을 꺼내 리뷰어에게 읽히고, 결과를 판에 적는다.
 *
 * ⚠ **에이전트가 낸 제안은 점검을 지나면 곧바로 선다.** 걸리거나 다 읽지 못하면 제안으로 남아 사람이 정한다. 사람이 올린 판은 경고만 받는다(`reviewOutcome`).
 * ⚠ **다 읽지 못한 판은 모델을 부르지 않는다.** 바이너리가 있거나 글이 한도를 넘거나 바이트를 찾지 못하면 곧바로 `unreadable` 로 적는다.
 * ⚠ 모델이 실패하면 적지 않고 다음 시계에 다시 한다. 한 번에 `REVIEW_BATCH` 개까지만 본다.
 * ⚠ 녹취 재생 · 테스트에서는 리뷰어가 없어 돌지 않는다. 그때 에이전트의 제안은 지금처럼 사람이 정한다.
 */
export const REVIEW_BATCH = 5;

export interface ReviewInput
{
    readonly skill: string;
    readonly files: ReadonlyArray<{ readonly path: string; readonly text: string }>;
    /** 읽지 않고 이름만 넘기는 그림 */
    readonly images: ReadonlyArray<{ readonly path: string; readonly size: number }>;
}

/** 판을 읽고 답을 내는 리뷰어. 실물은 모델이고(`skill-reviewer-anthropic.ts`) 테스트는 가짜다 */
export interface SkillReviewer
{
    /** 점검에 적는 리뷰어의 이름(모델) */
    readonly name: string;
    review(input: ReviewInput): Promise<ReviewAnswer>;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

/** 리뷰어가 읽을 글. 하나라도 읽지 못하면 `undefined` 다 */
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

/** 판 하나를 점검한다. 모델이 실패하면 던진다 */
export const reviewVersion = async (skill: string, version: SkillVersion, reviewer: SkillReviewer, config: KernelConfig, now: Date = new Date()): Promise<SkillReview> =>
{
    const files = skillFilesOf(version);
    const plan = reviewPlan(files);

    if (plan.overLimit || plan.opaque.length > 0)
    {
        return unreadableReview(plan, files, reviewer.name, now.toISOString());
    }

    const texts = await textsOf(version, plan.text.map((file) => file.path), config);

    if (texts === undefined)
    {
        return { ...unreadableReview(plan, files, reviewer.name, now.toISOString()), status: "unreadable", findings: [{ severity: "medium", reason: "판의 파일을 다 찾지 못했어요." }] };
    }

    const answer = await reviewer.review({ skill, files: texts, images: plan.inert.map((file) => ({ path: file.path, size: file.size })) });

    return settleReview(plan, answer, files, reviewer.name, now.toISOString());
};

/** 점검을 기다리는 판을 점검한다. 적은 수를 돌려준다 */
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
            console.warn(`[kernel] 스킬 판을 점검하지 못했어요(${skill.name} v${version.version}): ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    return reviewed;
};
