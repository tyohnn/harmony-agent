"use client";

import { useState, useTransition } from "react";

import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import type { DeploymentRow } from "@/lib/agentsApi";
import { ErrorText } from "@/components/screen/ErrorText";

import { setHookTargetAction } from "../../_lib/deploymentActions";

/**
 * 배포 상세 › 앱 이벤트의 「이벤트가 오면」. 앱 이벤트가 이 배포를 실행할 때 새 세션을 열지, 마지막 세션에 이어 말할지 고른다.
 *
 * ⚠ 배포의 들어오는 웹훅 주소와 비밀은 걷었다(2026-11-18). 웹훅과 일정은 프로젝트의 트리거이고 프로젝트 설정에서 고친다.
 * ⚠ 바꾸기는 Server Action 이고 끝나면 서버가 다시 그린다.
 */
export function EventTargetSelect({ deployment }: { readonly deployment: DeploymentRow })
{
    const [error, setError] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();

    const choose = (hookTarget: DeploymentRow["hookTarget"]): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await setHookTargetAction(deployment.id, hookTarget);

            if (!sent.ok)
            {
                setError("바꾸지 못했어요. 다시 해 주세요.");
            }
        });
    };

    return (
        <div className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]">
            <div className="flex items-center gap-2">
                <span className="text-muted-foreground">이벤트가 오면</span>
                <NativeSelect
                    aria-label="이벤트가 오면"
                    value={deployment.hookTarget}
                    disabled={deployment.status === "archived" || busy}
                    onChange={(event) => choose(event.target.value === "latest_session" ? "latest_session" : "new_session")}
                >
                    <NativeSelectOption value="new_session">새 세션 열기</NativeSelectOption>
                    <NativeSelectOption value="latest_session">마지막 세션에 이어 말하기</NativeSelectOption>
                </NativeSelect>
            </div>
            {error === null ? null : <ErrorText>{error}</ErrorText>}
        </div>
    );
}
