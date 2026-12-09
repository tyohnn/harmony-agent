"use client";

import { useState, useTransition } from "react";

import { Alert, AlertDescription } from "@os-playground/ui/components/alert";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";

import { ErrorText } from "@/components/screen/ErrorText";
import { removeGithubAction } from "@/app/(app)/_lib/githubActions";
import { repositoryKey, type RepositoryList, resultMessage } from "@/lib/github";
import { paths } from "@/lib/paths";

import { DetailSection } from "../../_components/detail/AppDetail";
import type { GithubView } from "../../_lib/loadGithub";

/**
 * 앱 › 깃허브 개요의 「깃허브 앱」(2026-12-09, 옛 사용자 지정 › 깃허브). 실물 Claude 의 GitHub 플러그인 상세처럼 커넥터 줄 아래에 선다.
 * 조직의 깃허브 앱 설치와 그 설치가 닿는 저장소다. 소유자는 설치하고 풀며, 구성원은 저장소만 본다. 환경 양식의 「저장소」 칸이 이 목록에서 선택한다.
 *
 * ⚠ 커넥터(사람마다의 로그인)와 다른 것이다. 깃허브 앱은 조직에 하나이고 환경이 저장소를 받는 길이다.
 * ⚠ 「설치하기」는 창구(`/api/github/install`)로 문서를 옮긴다. 깃허브의 설치 화면을 거쳐 콜백이 이 개요로 `?result=` 를 붙여 돌려준다.
 * ⚠ 여기서 푸는 것은 이 조직이 그 설치를 쓰지 않게 하는 것이다. 깃허브에 설치된 앱은 깃허브에서 삭제한다.
 * ⚠ **값은 서버가 읽어 넘기고**(`apps/_lib/loadGithub.ts`) 삭제는 Server Action 이다. 끝나면 서버가 다시 그린다.
 */
export function GithubAppSection({ view, result }: { readonly view: GithubView; readonly result?: string | undefined })
{
    const notice = resultMessage(result ?? null);
    const [error, setError] = useState<string | null>(null);
    const [, startTransition] = useTransition();
    const { status, list } = view;

    const remove = (): void =>
    {
        startTransition(async () =>
        {
            const sent = await removeGithubAction();

            setError(sent.ok ? null : sent.error);
        });
    };

    const manage = status?.canManage === true && status.enabled;

    return (
        <DetailSection title="깃허브 앱">
            {notice === undefined ? null : <Alert variant={notice.tone === "error" ? "destructive" : "default"}><AlertDescription>{notice.text}</AlertDescription></Alert>}
            {error === null ? null : <ErrorText>{error}</ErrorText>}
            <div className="flex flex-col gap-4 rounded-xl border px-4 py-4 text-[length:var(--ui-text-sm)]">
                {status === undefined
                    ? <ErrorText>불러오지 못했어요. 새로고침해 주세요.</ErrorText>
                    : !status.enabled
                        ? <p className="text-muted-foreground">지금은 깃허브를 연결할 수 없어요. 운영자에게 알려 주세요.</p>
                        : status.installation === undefined
                            ? (
                                <div className="flex items-center justify-between gap-3">
                                    <p className="text-muted-foreground">{manage ? "깃허브 앱을 설치하면 환경에서 저장소를 선택할 수 있어요." : "조직 소유자가 깃허브 앱을 설치하면 환경에서 저장소를 선택할 수 있어요."}</p>
                                    {manage ? <Button size="sm" nativeButton={false} render={<a href={paths.githubInstallApi()} />}>설치하기</Button> : null}
                                </div>
                            )
                            : (
                                <>
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-2">
                                            <span className="font-medium">{status.installation.account}</span>
                                            <Badge variant="secondary">{status.installation.accountType === "Organization" ? "조직" : "개인"}</Badge>
                                        </div>
                                        {manage
                                            ? (
                                                <div className="flex items-center gap-2">
                                                    <Button variant="outline" size="sm" nativeButton={false} render={<a href={paths.githubInstallApi()} />}>저장소 선택하기</Button>
                                                    <AlertDialog>
                                                        <AlertDialogTrigger render={<Button variant="outline" size="sm" />}>연결 끊기</AlertDialogTrigger>
                                                        <AlertDialogContent>
                                                            <AlertDialogHeader>
                                                                <AlertDialogTitle>깃허브 연결을 끊을까요?</AlertDialogTitle>
                                                                <AlertDialogDescription>저장소를 선택한 환경에서는 스레드를 시작하지 못해요. 깃허브에 설치된 앱은 깃허브에서 따로 삭제해 주세요.</AlertDialogDescription>
                                                            </AlertDialogHeader>
                                                            <AlertDialogFooter>
                                                                <AlertDialogCancel>닫기</AlertDialogCancel>
                                                                <AlertDialogAction variant="destructive" onClick={remove}>연결 끊기</AlertDialogAction>
                                                            </AlertDialogFooter>
                                                        </AlertDialogContent>
                                                    </AlertDialog>
                                                </div>
                                            )
                                            : null}
                                    </div>
                                    <RepositoryRows list={list} manage={manage} />
                                </>
                            )}
            </div>
        </DetailSection>
    );
}

function RepositoryRows({ list, manage }: { readonly list: RepositoryList | undefined; readonly manage: boolean })
{
    if (list === undefined || list.kind !== "listed")
    {
        return <ErrorText>{list?.kind === "uninstalled" ? (manage ? "깃허브에서 앱이 삭제됐어요. 다시 설치해 주세요." : "깃허브에서 앱이 삭제됐어요. 조직 소유자가 다시 설치해야 해요.") : "저장소를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요."}</ErrorText>;
    }

    return list.repositories.length === 0
        ? <p className="text-muted-foreground">선택한 저장소가 없어요.</p>
        : (
            <ul aria-label="저장소" className="flex flex-col divide-y divide-border">
                {list.repositories.map((repository) => (
                    <li key={repositoryKey(repository)} className="flex items-center gap-2 py-2">
                        <span className="font-mono">{repositoryKey(repository)}</span>
                        {repository.private ? <Badge variant="outline">비공개</Badge> : null}
                    </li>
                ))}
            </ul>
        );
}
