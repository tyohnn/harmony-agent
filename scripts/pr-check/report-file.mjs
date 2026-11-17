/**
 * 리뷰 기록을 읽고 쓰며 보고서를 `.pr-check/report.html` 로 남긴다. `pr-check.mjs` 가 기계 점검을 마치면, `pr-review.mjs` 가
 * 기록을 남길 때마다 다시 그린다
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { config, repoRoot } from "./context.mjs";
import { renderReport } from "./report.mjs";
import { REVIEWERS } from "./review.mjs";
import { collectShots } from "./shots.mjs";

export const REVIEWS_DIR = join(repoRoot, ".pr-check/reviews");
export const RESULT_PATH = join(repoRoot, ".pr-check/result.json");
export const REPORT_PATH = join(repoRoot, ".pr-check/report.html");

export const reviewPath = (reviewer) => join(REVIEWS_DIR, `${reviewer}.json`);

/** 남겨 둔 리뷰 기록이다. 모르는 리뷰어의 파일은 읽지 않고, 깨진 파일은 보고서가 「기록이 깨짐」으로 세운다 */
export const readReviews = () =>
{
    if (!existsSync(REVIEWS_DIR))
    {
        return {};
    }

    return Object.fromEntries(readdirSync(REVIEWS_DIR)
        .filter((file) => file.endsWith(".json") && Object.hasOwn(REVIEWERS, file.slice(0, -5)))
        .flatMap((file) =>
        {
            try
            {
                return [[file.slice(0, -5), JSON.parse(readFileSync(join(REVIEWS_DIR, file), "utf8"))]];
            }
            catch (error)
            {
                const reviewer = file.slice(0, -5);

                return [[reviewer, { reviewer, broken: `${file} 를 읽지 못했어요(${error instanceof Error ? error.message : "알 수 없는 이유"})` }]];
            }
        }));
};

export const writeReview = (review) =>
{
    mkdirSync(REVIEWS_DIR, { recursive: true });
    writeFileSync(reviewPath(review.reviewer), `${JSON.stringify(review, null, 4)}\n`);
};

/**
 * 보고서를 다시 그린다. 기계 점검의 결과가 아직 없으면 그리지 않고 null 을 돌려준다
 *
 * @param {string} fingerprint 지금 코드의 지문. 리뷰와 기계 점검이 이 코드를 보았는지 구분한다
 */
export const writeReport = (fingerprint) =>
{
    if (!existsSync(RESULT_PATH))
    {
        return null;
    }

    const result = JSON.parse(readFileSync(RESULT_PATH, "utf8"));
    const html = renderReport({ result, reviews: readReviews(), shots: collectShots(repoRoot, config.e2e?.apps ?? {}), fingerprint });

    writeFileSync(REPORT_PATH, html);

    return REPORT_PATH;
};
