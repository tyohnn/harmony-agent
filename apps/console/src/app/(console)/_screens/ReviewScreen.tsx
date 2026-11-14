"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Card } from "@os-playground/ui/components/card";
import { ShieldCheck } from "@os-playground/ui/icons";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { send } from "@/lib/request";
import { SUBMISSION_STATUS, SubmissionScreenView } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 앱 › 심사(7c-3). 심사자만 본다. 사람이 볼 버전(첫 버전 · 권한이 는 버전 · 서버 주소가 바뀐 버전) 가운데 낸 것과 심사 중인 것이고 오래된 것이 앞이다.
 * 누르면 제출 화면에서 1차 검토를 읽고 승인 · 거절한다.
 */
export function ReviewScreen()
{
    const [rows, setRows] = useState<ReadonlyArray<SubmissionScreenView> | undefined | null>(null);
    const [forbidden, setForbidden] = useState(false);

    useEffect(() =>
    {
        void send(Schema.Array(SubmissionScreenView), paths.reviewApi()).then((sent) =>
        {
            setForbidden(!sent.ok && sent.status === 403);
            setRows(sent.ok ? sent.value : undefined);
        });
    }, []);

    if (rows === null)
    {
        return <ScreenFrame title="심사"><div aria-busy /></ScreenFrame>;
    }

    return (
        <ScreenFrame title="심사">
            {forbidden
                ? <p role="alert" className="text-muted-foreground">심사자만 볼 수 있어요.</p>
                : rows === undefined
                    ? <ErrorText>심사 대기열을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                    : rows.length === 0
                        ? <EmptyState media={<ShieldCheck className="size-6" aria-hidden />} title="심사할 앱이 없어요" />
                        : (
                            <ul aria-label="심사 대기열" className="flex flex-col gap-2">
                                {rows.map((row) => (
                                    <li key={row.submission.id} data-review={row.version.read.appId}>
                                        <Link href={paths.submission(row.submission.id)} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
                                            <Card className="flex-row items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                                                <span className="font-medium">{row.version.read.displayName}</span>
                                                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">버전 {row.version.read.version} · {row.publisherName ?? "개발자"}</span>
                                                <StatusBadge className="ml-auto" tone={SUBMISSION_STATUS[row.submission.status].tone} label={SUBMISSION_STATUS[row.submission.status].label} />
                                            </Card>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
        </ScreenFrame>
    );
}
