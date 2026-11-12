"use client";

import { startTransition, useOptimistic } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Hash, MoreVertical, Users } from "@os-playground/ui/icons";

import { ChannelConnectionsDialog, CONNECTIONS_PARAM } from "@/components/apps/ChannelConnectionsDialog";
import { ChannelMark } from "@/components/channel/ChannelMark";
import { ChannelScreen } from "@/components/channel/ChannelScreen";
import { useRefresh } from "@/components/channel/useRefresh";
import { useUrlParams } from "@/components/screen/useUrlParams";
import type { ChannelItem } from "@/components/channel/MessageList";
import { paths } from "@/lib/paths";
import type { Staffing } from "@/lib/teamsApi";

import { pinProjectAction } from "../../_lib/channelActions";
import type { ChannelView, ProjectHeader } from "../../_lib/loadChannel";
import type { ProjectDialogs } from "../../_lib/loadChannelDialogs";

import { participantCount, ProjectPeopleDialog } from "./ProjectPeople";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";

/**
 * 프로젝트 채널. 공개면 #, 비공개면 🔒 다(12b). 아무도 부르지 않은 말은 프로젝트의 코디네이터 에이전트가 스레드로 받는다.
 * 프로젝트는 늘 코디네이터 에이전트를 둔다(`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 *
 * ⚠ ☆ 는 프로젝트의 고정이다. 고정한 채널은 사이드바의 「채널」 맨 앞에 선다.
 * ⚠ 함께하는 팀 · 코디네이터 · 초대한 이는 머리의 사람 수를 눌러 연 창에서 본다.
 * ⚠ 9단계에 코디네이터에게 한 말은 스레드 하나짜리 옛 메시지로 함께 선다.
 * ⚠ 프로젝트에는 설정 화면이 없어 앱의 연결은 ⋮ 메뉴의 「연결」 창에서 맺는다. `?connections=1` 이면 그 창을 연 채로 연다.
 * ⚠ 채널의 목적은 ⋮ 메뉴의 「프로젝트 설정」 창에서 고친다(걷은 캔버스의 자리, 2026-11-06).
 * ⚠ 세 창은 주소(`?people=1` · `?settings=1` · `?connections=1`)에 둔다. 누르면 창이 곧바로 열리고(`useOptimistic`), 창의 값은 서버가 읽어 온다(`dialogs`).
 *   연결 창을 닫으면 인가 서버가 붙여 보낸 결과(`app-connect`)도 걷는다.
 */
type Dialog = "people" | "settings" | typeof CONNECTIONS_PARAM;

/** 서버가 값을 읽은 창. 주소에 그 창이 있었다는 뜻이다 */
const openedIn = (dialogs: ProjectDialogs): ReadonlySet<Dialog> =>
{
    const opened = new Set<Dialog>();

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

export function ProjectScreen({ id, view, header, staffing, dialogs }: {
    readonly id: string;
    readonly view: ChannelView;
    readonly header: ProjectHeader | undefined;
    readonly staffing: Staffing | undefined;
    readonly dialogs: ProjectDialogs;
})
{
    const refresh = useRefresh();
    const setParams = useUrlParams();
    const [open, setOpen] = useOptimistic<ReadonlySet<Dialog>, { readonly dialog: Dialog; readonly open: boolean }>(
        openedIn(dialogs),
        (current, change) => new Set<Dialog>([...current].filter((dialog) => dialog !== change.dialog).concat(change.open ? [change.dialog] : [])),
    );

    const show = (dialog: Dialog) => (next: boolean): void => startTransition(() =>
    {
        setOpen({ dialog, open: next });
        setParams({ [dialog]: next ? "1" : undefined, ...(dialog === CONNECTIONS_PARAM && !next ? { "app-connect": undefined } : {}) });
    });

    const star = (pinned: boolean): void => startTransition(async () =>
    {
        await pinProjectAction(id, pinned);
    });

    const count = staffing === undefined ? 0 : participantCount(staffing);
    const system: ReadonlyArray<ChannelItem> = header === undefined
        ? []
        : [{
            kind: "system",
            id: "opened",
            at: header.createdAt,
            icon: Hash,
            body: staffing === undefined || staffing.teams.length === 0 ? "프로젝트를 열었어요." : `${staffing.teams.map((team) => team.name).join(", ")} 팀과 프로젝트를 열었어요.`,
        }];

    return (
        <>
            <ChannelScreen
                kind="project"
                id={id}
                view={view}
                {...(header === undefined ? {} : { starred: header.pinned, onStar: () => star(!header.pinned) })}
                members={
                    <Button variant="ghost" size="sm" aria-label={`참여자 ${count}명`} disabled={staffing === undefined} onClick={() => show("people")(true)}>
                        <Users data-icon="inline-start" aria-hidden />{staffing === undefined ? <PendingText length={1} /> : count}
                    </Button>
                }
                menu={
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="채널 메뉴" />}><MoreVertical aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => show("people")(true)}>참여자 보기</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => show("settings")(true)}>프로젝트 설정</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => show(CONNECTIONS_PARAM)(true)}>연결</DropdownMenuItem>
                            <DropdownMenuItem render={<Link href={paths.driveSpace({ kind: "project", projectId: id })} />}>드라이브에서 보기</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
                intro={(feed) =>
                {
                    return (
                        <section aria-label="채널의 시작" className="flex flex-col gap-2 px-5 pt-8 pb-2">
                            <h2 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold">
                                <ChannelMark visibility={feed.visibility} className="size-6 text-muted-foreground" />{feed.name}
                            </h2>
                            <p className="text-muted-foreground">
                                {feed.coordinator === undefined ? "에이전트는 @로 불러요." : `아무도 부르지 않은 말은 코디네이터(${feed.coordinator.name})에게 가요. 다른 에이전트는 @로 불러요.`}
                            </p>
                        </section>
                    );
                }}
                system={system}
                onMissing={<EmptyState className="h-full" title="프로젝트가 없어요" description="지워졌거나 볼 수 없는 프로젝트예요." action={<Button nativeButton={false} render={<Link href={paths.projects()} />}>프로젝트 목록 보기</Button>} />}
            />
            <ChannelConnectionsDialog kind="project" id={id} values={dialogs.connections} open={open.has(CONNECTIONS_PARAM)} onOpenChange={show(CONNECTIONS_PARAM)} />
            <ProjectSettingsDialog projectId={id} values={dialogs.settings} open={open.has("settings")} onOpenChange={show("settings")} />
            {staffing === undefined
                ? null
                : <ProjectPeopleDialog projectId={id} staffing={staffing} deployments={dialogs.people ?? []} open={open.has("people")} onOpenChange={show("people")} onChanged={refresh} />}
        </>
    );
}
