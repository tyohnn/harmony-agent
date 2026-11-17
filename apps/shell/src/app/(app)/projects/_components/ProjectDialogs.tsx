"use client";

import { useState } from "react";

import { ChannelConnectionsDialog, CONNECTIONS_PARAM } from "@/components/apps/ChannelConnectionsDialog";
import { useUrlParams } from "@/components/screen/useUrlParams";
import type { Staffing } from "@/lib/teamsApi";

import type { ProjectDialogs as DialogValues } from "../../_lib/loadChannelDialogs";

import { ProjectPeopleDialog } from "./ProjectPeople";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";

/**
 * 프로젝트의 세 창(참여자 · 프로젝트 설정 · 연결). 채널 화면과 코디네이터 화면이 함께 쓴다.
 *
 * ⚠ 세 창은 주소(`?people=1` · `?settings=1` · `?connections=1`)에도 둔다. 새로고침 · 인가 서버에서 돌아올 때 주소로 연 채 서고, 창의 값은 서버가 그 주소로 읽어 온다.
 *   열고 닫힘은 화면의 상태가 정하고 주소는 따라 바꾼다. 늦게 끝난 이동이 사람이 닫은 창을 다시 열지 않게 한다.
 *   연결 창을 닫으면 인가 서버가 붙여 보낸 결과(`app-connect`)도 걷는다.
 */
export type ProjectDialog = "people" | "settings" | typeof CONNECTIONS_PARAM;

/** 서버가 값을 읽은 창. 주소에 그 창이 있었다는 뜻이다 */
const openedIn = (dialogs: DialogValues): ReadonlySet<ProjectDialog> =>
{
    const opened = new Set<ProjectDialog>();

    if (dialogs.people !== undefined)
    {
        opened.add("people");
    }

    if (dialogs.settings !== undefined)
    {
        opened.add("settings");
    }

    if (dialogs.connections !== undefined)
    {
        opened.add(CONNECTIONS_PARAM);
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
        setOpen((current) => new Set<ProjectDialog>([...current].filter((item) => item !== dialog).concat(next ? [dialog] : [])));
        setParams({ [dialog]: next ? "1" : undefined, ...(dialog === CONNECTIONS_PARAM && !next ? { "app-connect": undefined } : {}) }, { load: next });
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
            <ChannelConnectionsDialog kind="project" id={id} values={dialogs.connections} open={open.has(CONNECTIONS_PARAM)} onOpenChange={show(CONNECTIONS_PARAM)} />
            <ProjectSettingsDialog projectId={id} values={dialogs.settings} open={open.has("settings")} onOpenChange={show("settings")} />
            {staffing === undefined
                ? null
                : <ProjectPeopleDialog projectId={id} staffing={staffing} deployments={dialogs.people ?? []} open={open.has("people")} onOpenChange={show("people")} />}
        </>
    );
}

export { CONNECTIONS_PARAM };
