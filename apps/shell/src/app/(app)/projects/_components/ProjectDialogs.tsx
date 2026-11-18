"use client";

import { useState } from "react";

import { useUrlParams } from "@/components/screen/useUrlParams";
import type { Staffing } from "@/lib/teamsApi";

import type { ProjectDialogs as DialogValues } from "../../_lib/loadChannelDialogs";

import { ProjectPeopleDialog } from "./ProjectPeople";

/**
 * 프로젝트의 참여자 창. 채널 화면과 코디네이터 화면이 함께 쓴다. 프로젝트 설정 · 연결은 프로젝트 화면 오른쪽 「설정」 · 「앱」 탭으로 옮겼다(2026-11-18).
 *
 * ⚠ 창은 주소(`?people=1`)에도 둔다. 새로고침할 때 주소로 연 채 서고, 창의 값은 서버가 그 주소로 읽어 온다.
 *   열고 닫힘은 화면의 상태가 정하고 주소는 따라 바꾼다. 늦게 끝난 이동이 사람이 닫은 창을 다시 열지 않게 한다.
 */
export type ProjectDialog = "people";

/** 서버가 값을 읽은 창. 주소에 그 창이 있었다는 뜻이다 */
const openedIn = (dialogs: DialogValues): ReadonlySet<ProjectDialog> =>
{
    const opened = new Set<ProjectDialog>();

    if (dialogs.people !== undefined)
    {
        opened.add("people");
    }

    return opened;
};

export interface DialogHandle
{
    readonly open: ReadonlySet<ProjectDialog>;
    readonly show: (dialog: ProjectDialog) => (next: boolean) => void;
}

export function useProjectDialogs(dialogs: DialogValues): DialogHandle
{
    const setParams = useUrlParams();
    const [open, setOpen] = useState<ReadonlySet<ProjectDialog>>(() => openedIn(dialogs));

    const show = (dialog: ProjectDialog) => (next: boolean): void =>
    {
        setOpen((current) => new Set<ProjectDialog>([...[...current].filter((item) => item !== dialog), ...(next ? [dialog] : [])]));
        setParams({ [dialog]: next ? "1" : undefined }, { load: next });
    };

    return { open, show };
}

export function ProjectDialogs({ id, dialogs, staffing, handle }: {
    readonly id: string;
    readonly dialogs: DialogValues;
    readonly staffing: Staffing | undefined;
    readonly handle: DialogHandle;
})
{
    const { open, show } = handle;

    return (
        <>
            {staffing === undefined
                ? null
                : <ProjectPeopleDialog projectId={id} staffing={staffing} deployments={dialogs.people ?? []} open={open.has("people")} onOpenChange={show("people")} />}
        </>
    );
}
