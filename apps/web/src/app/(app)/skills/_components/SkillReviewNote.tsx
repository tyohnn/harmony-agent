"use client";

import { Alert, AlertDescription, AlertTitle } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";
import { ShieldCheck, TriangleAlert } from "@os-playground/ui/icons";

import type { SkillReviewRow, SkillVersionRow } from "@/lib/skillsApi";

/**
 * 버전 하나의 점검 결과(2026-11-07). 리뷰어가 버전을 먼저 읽고 안전을 본다.
 *
 * ⚠ 걸리거나 다 읽지 못한 버전은 이유를 펼쳐 보인다. 제안이면 사람이 정해야 서고, 사람이 업로드한 버전이면 이미 섰지만 경고로 보인다.
 * ⚠ 점검하지 않은 버전(녹화 재생 · 키 없음 · 아직 턴이 오지 않음)에는 아무것도 달지 않는다.
 */
const BADGE: Record<SkillReviewRow["status"], string> = { passed: "점검 통과", flagged: "점검 걸림", unreadable: "다 읽지 못함" };

const SEVERITY: Record<SkillReviewRow["findings"][number]["severity"], string> = { high: "위험 높음", medium: "확인 필요", low: "참고" };

export function SkillReviewBadge({ review }: { readonly review: SkillReviewRow | undefined })
{
    if (review === undefined)
    {
        return null;
    }

    const Icon = review.status === "passed" ? ShieldCheck : TriangleAlert;

    return <Badge variant={review.status === "passed" ? "outline" : "destructive"} data-review={review.status}><Icon data-icon="inline-start" aria-hidden />{BADGE[review.status]}</Badge>;
}

export function SkillReviewNote({ version }: { readonly version: SkillVersionRow })
{
    const review = version.review;

    if (review === undefined || (review.status === "passed" && review.findings.length === 0))
    {
        return null;
    }

    const next = review.status === "passed"
        ? null
        : version.status === "proposed"
            ? "내용을 확인하고 승인하거나 거절해 주세요."
            : version.status === "approved"
                ? "문제가 있으면 고친 버전을 업로드해 주세요."
                : null;

    return (
        <Alert variant={review.status === "passed" ? "default" : "destructive"} role="note" aria-label={`버전 ${version.version} 점검 결과`}>
            {review.status === "passed" ? <ShieldCheck aria-hidden /> : <TriangleAlert aria-hidden />}
            <AlertTitle>{review.summary}</AlertTitle>
            <AlertDescription>
                <ul className="flex flex-col gap-1">
                    {review.findings.map((finding, index) => (
                        <li key={`${finding.path ?? ""}-${index}`}>
                            <span className="font-medium">{`[${SEVERITY[finding.severity]}] `}</span>
                            {finding.path === undefined ? null : <code className="font-mono">{`${finding.path} `}</code>}
                            {finding.reason}
                        </li>
                    ))}
                </ul>
                {next === null ? null : <p>{next}</p>}
            </AlertDescription>
        </Alert>
    );
}
