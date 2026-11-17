#!/usr/bin/env node

/**
 * 리뷰어의 보고를 남기고 pr:check 보고서(`.pr-check/report.html`)를 다시 그린다. `pr-check` 스킬 2단계가 호출한다.
 *
 *   npm run pr:review -- record convention .pr-check/convention.json   # 옮긴 보고를 남긴다. 형식은 scripts/pr-check/review.mjs 헤더 주석
 *   npm run pr:review -- resolve convention 2 "수정(1a2b3c)"            # 지적 하나를 처리했다고 적는다
 *   npm run pr:review -- clear                                         # 지난 PR 의 기록을 삭제한다
 *   npm run pr:review -- report                                        # 보고서만 다시 그린다
 *
 * 기록에는 검토한 코드의 지문이 함께 남는다. 고친 뒤 코드가 바뀌면 보고서가 그 리뷰를 「검토한 뒤 코드가 바뀌었다」로 알린다.
 */

import { readFileSync, rmSync } from "node:fs";

import { codeFingerprint } from "./pr-check/state.mjs";
import { config } from "./pr-check/context.mjs";
import { readReviews, REVIEWS_DIR, writeReport, writeReview } from "./pr-check/report-file.mjs";
import { openFindings, parseReview, resolveFinding, REVIEWERS } from "./pr-check/review.mjs";

const USAGE = "쓰는 법: npm run pr:review -- record <리뷰어> <보고.json> | resolve <리뷰어> <번호> <처리 내용> | clear | report";

const base = process.env.PR_CHECK_BASE ?? config.baseBranch ?? "origin/main";

const main = () =>
{
    const [command, ...args] = process.argv.slice(2);
    const fingerprint = codeFingerprint(base);

    if (command === "record")
    {
        const [reviewer, file] = args;

        if (reviewer === undefined || file === undefined)
        {
            throw new Error(USAGE);
        }

        // 파일을 읽기 전에 이름부터 본다. 모르는 리뷰어면 파일이 없다는 말보다 그 말이 먼저 가야 한다
        if (!Object.hasOwn(REVIEWERS, reviewer))
        {
            throw new Error(`모르는 리뷰어예요: ${reviewer}. 쓸 수 있는 이름은 ${Object.keys(REVIEWERS).join(" · ")} 예요.`);
        }

        const review = parseReview(reviewer, JSON.parse(readFileSync(file, "utf8")), { fingerprint, recordedAt: new Date().toISOString() });
        const open = openFindings(review);

        writeReview(review);
        console.log(`${REVIEWERS[reviewer].label}: 지적 ${review.findings.length} · 고칠 것 ${open.filter((finding) => finding.mark === "✗").length} · 정할 것 ${open.filter((finding) => finding.mark === "△").length}`);
    }
    else if (command === "resolve")
    {
        const [reviewer, no, ...words] = args;

        if (reviewer === undefined || !Number.isInteger(Number(no)) || words.length === 0)
        {
            throw new Error(USAGE);
        }

        const review = readReviews()[reviewer];

        if (!Array.isArray(review?.findings))
        {
            throw new Error(`${reviewer} 의 기록이 없어요. ${USAGE}`);
        }

        writeReview(resolveFinding(review, Number(no), words.join(" ")));
    }
    else if (command === "clear")
    {
        rmSync(REVIEWS_DIR, { recursive: true, force: true });
    }
    else if (command !== "report")
    {
        throw new Error(USAGE);
    }

    const written = writeReport(fingerprint);

    console.log(written === null ? "기계 점검의 결과(.pr-check/result.json)가 없어 보고서를 그리지 않았어요. npm run pr:check를 먼저 돌려 주세요." : `보고서: ${written}`);
};

try
{
    main();
}
catch (error)
{
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
}
