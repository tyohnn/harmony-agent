"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Hash, Lock, MoreVertical, Users } from "@os-playground/ui/icons";

import { ChannelConnectionsDialog, connectionsRequested, syncConnectionsParam } from "@/components/apps/ChannelConnectionsDialog";
import { ChannelScreen } from "@/components/channel/ChannelScreen";
import type { ChannelItem } from "@/components/channel/MessageList";
import { paths } from "@/lib/paths";
import { pinProject, projectStaffing, type Staffing } from "@/lib/teamsApi";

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
 */
interface Header
{
    readonly pinned: boolean;
    readonly createdAt: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const headerOf = (body: unknown): Header | undefined =>
    isRecord(body) && isRecord(body.project) && typeof body.project.createdAt === "string" ? { pinned: body.project.pinned === true, createdAt: body.project.createdAt } : undefined;

export function ProjectScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [header, setHeader] = useState<Header | undefined>(undefined);
    const [staffing, setStaffing] = useState<Staffing | null>(null);
    const [people, setPeople] = useState(false);
    const [connections, setConnections] = useState(false);
    const [settings, setSettings] = useState(false);

    useEffect(() =>
    {
        setConnections(connectionsRequested(window.location.search));
    }, [id]);

    const openConnections = (open: boolean): void =>
    {
        syncConnectionsParam(open);
        setConnections(open);
    };

    const loadHeader = useCallback((): void =>
    {
        void fetch(paths.projectApi(id))
            .then(async (response): Promise<unknown> => (response.ok ? response.json() : null))
            .then((body) => setHeader(headerOf(body)))
            .catch(() => undefined);
    }, [id]);

    const loadStaffing = useCallback((): void =>
    {
        void projectStaffing(id).then((sent) => setStaffing(sent.ok ? sent.value : null));
    }, [id]);

    useEffect(() =>
    {
        loadHeader();
        loadStaffing();
    }, [loadHeader, loadStaffing]);

    const count = staffing === null ? 0 : participantCount(staffing);
    const system: ReadonlyArray<ChannelItem> = header === undefined
        ? []
        : [{
            kind: "system",
            id: "opened",
            at: header.createdAt,
            icon: Hash,
            body: staffing === null || staffing.teams.length === 0 ? "프로젝트를 열었어요." : `${staffing.teams.map((team) => team.name).join(", ")} 팀과 프로젝트를 열었어요.`,
        }];

    return (
        <>
            <ChannelScreen
                kind="project"
                id={id}
                onJoined={loadStaffing}
                {...(header === undefined ? {} : { starred: header.pinned, onStar: () => void pinProject(id, !header.pinned).then(loadHeader) })}
                members={
                    <Button variant="ghost" size="sm" aria-label={`참여자 ${count}명`} disabled={staffing === null} onClick={() => setPeople(true)}>
                        <Users data-icon="inline-start" aria-hidden />{staffing === null ? <PendingText length={1} /> : count}
                    </Button>
                }
                menu={
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="채널 메뉴" />}><MoreVertical aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setPeople(true)}>참여자 보기</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setSettings(true)}>프로젝트 설정</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => openConnections(true)}>연결</DropdownMenuItem>
                            <DropdownMenuItem render={<Link href={paths.driveSpace({ kind: "project", projectId: id })} />}>드라이브에서 보기</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
                intro={(feed) =>
                {
                    return (
                        <section aria-label="채널의 시작" className="flex flex-col gap-2 px-5 pt-8 pb-2">
                            <h2 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold">
                                {feed.visibility === "private" ? <Lock className="size-6 text-muted-foreground" aria-label="비공개" /> : <Hash className="size-6 text-muted-foreground" aria-hidden />}{feed.name}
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
            <ChannelConnectionsDialog channel={`project:${id}`} open={connections} onOpenChange={openConnections} />
            <ProjectSettingsDialog projectId={id} open={settings} onOpenChange={setSettings} />
            {staffing === null ? null : <ProjectPeopleDialog projectId={id} staffing={staffing} open={people} onOpenChange={setPeople} onChanged={loadStaffing} />}
        </>
    );
}
