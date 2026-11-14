"use client";

import { useState, useTransition } from "react";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { ExternalLink } from "@os-playground/ui/icons";

import { clearLinkDefaultAction } from "@/app/(app)/_lib/appActions";
import type { LinkDefault } from "@/lib/linkApi";
import { PendingCardList } from "@/components/screen/Pending";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 드라이브에서 링크나 파일을 열 때 「항상 이 앱으로 열기」로 선택한 앱의 목록(2026-11-06). 줄마다 무엇을 열 때(사이트 · 파일 형식)의 기본인지, 어느 앱인지,
 * 지금도 쓸 수 있는지를 보이고 「삭제」로 잊게 한다. 삭제하면 다음에 열 때 다시 선택하게 한다.
 *
 * ⚠ 앱을 삭제했거나 「드라이브 링크 열기」 동의를 거둔 줄도 선다. 열 때는 그런 줄을 쓰지 않고 다시 묻지만, 사람이 보고 삭제할 수 있어야 한다.
 * ⚠ **값은 서버가 읽어 넘기고**(`apps/_lib/loadLinkDefaults.ts`, `rows` 가 `null` 이면 기다리는 얼굴) 삭제는 Server Action 이다. 끝나면 서버가 목록을 다시 그린다(2026-11-12).
 */
const subjectLabel = (row: LinkDefault): string => (row.subject.kind === "host" ? `${row.subject.host} 링크` : `${row.subject.mediaType} 파일`);

export function LinkDefaults({ rows }: { readonly rows: ReadonlyArray<LinkDefault> | null | undefined })
{
    const [error, setError] = useState<string | null>(null);
    const [working, setWorking] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    const clear = (row: LinkDefault): void =>
    {
        setWorking(row.key);
        setError(null);
        startTransition(async () =>
        {
            const sent = await clearLinkDefaultAction(row.key);

            // ⚠ 이미 삭제됐으면(404) 서버가 다시 그린 목록만 본다. 그사이 다른 창에서 삭제했을 수 있다
            if (!sent.ok && sent.status !== 404)
            {
                setError(sent.error);
            }

            setWorking(null);
        });
    };

    if (rows === null)
    {
        return <PendingCardList label="기본 앱" />;
    }

    if (rows === undefined)
    {
        return <ErrorText>기본 앱을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    if (rows.length === 0)
    {
        return (
            <EmptyState
                media={<ExternalLink className="size-6" aria-hidden />}
                title="선택한 기본 앱이 없어요"
                description="드라이브에서 링크나 파일을 열 때 「항상 이 앱으로 열기」를 켜고 앱을 선택하면 여기에 모여요."
            />
        );
    }

    return (
        <div data-slot="link-defaults" data-reveal="" className="flex flex-col gap-3">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">드라이브에서 링크나 파일을 열 때 묻지 않고 바로 여는 앱이에요. 삭제하면 다음에 열 때 다시 물어요.</p>
            {error === null ? null : <ErrorText>{error}</ErrorText>}
            <ul aria-label="기본 앱" className="flex flex-col gap-2">
                {rows.map((row) => (
                    <li key={row.key} data-key={row.key} data-usable={row.usable}>
                        <Card className="gap-1 px-4 py-3">
                            <div className="flex flex-wrap items-center gap-3">
                                <div className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate font-medium">{subjectLabel(row)}</span>
                                    <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                        여는 앱: {row.appName ?? "삭제한 앱"}
                                    </span>
                                </div>
                                {row.usable ? null : <Badge variant="outline">지금은 쓸 수 없어요</Badge>}
                                <Button variant="outline" size="sm" disabled={working === row.key} aria-label={`${subjectLabel(row)} 기본 앱 삭제`} onClick={() => clear(row)}>삭제</Button>
                            </div>
                            {row.usable ? null : (
                                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                    {row.appName === undefined ? "이 앱은 설치돼 있지 않아요." : `${row.appName}에서 「드라이브 링크 열기」를 허용하지 않았어요.`} 열 때는 다시 물어요.
                                </p>
                            )}
                        </Card>
                    </li>
                ))}
            </ul>
        </div>
    );
}
