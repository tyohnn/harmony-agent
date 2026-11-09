"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

import { CHANNEL_DIR, MEMORY_FOLDER, type SpaceScope } from "@os-playground/agents";
import { ChatSplit } from "@os-playground/blocks/chat-shell";
import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { FileText, Folder, MessageCircle, MoreVertical, SquareCheck, Users } from "@os-playground/ui/icons";

import { DriveBrowser } from "@/components/drive/DriveBrowser";
import { RightPanels } from "@/components/panels/RightPanels";
import { storedOptions } from "@/components/session/useCapabilities";
import { channelFeed, completeThread, joinChannel, postToChannel, replyInThread, type ChannelCandidate, type ChannelFeed, type ChannelKind } from "@/lib/channelApi";
import { listSpace, type DriveEntry } from "@/lib/driveApi";
import { paths } from "@/lib/paths";
import { addMember } from "@/lib/teamsApi";
import { ErrorText } from "@/components/screen/ErrorText";

import { ChannelComposer, type ChannelComposerMentions } from "./ChannelComposer";
import { ChannelFrame } from "./ChannelFrame";
import { ChannelSessionLink } from "./ChannelSessionLink";
import { JoinBar } from "./JoinBar";
import { ChannelFeedPending, MessageList, type ChannelItem } from "./MessageList";
import { MemoryTab } from "./MemoryTab";
import { PlanTab } from "./PlanTab";
import { ThreadPane } from "./ThreadPane";

/**
 * 채널 화면 하나(팀 채널 · 프로젝트 채널이 함께 쓴다). 머리와 탭(메시지 · 계획 · 메모리 · 파일 및 링크), 본문의 메시지와 입력칸, 오른쪽의 스레드 칸.
 *
 * ⚠ **본문에 말을 남기면 받는 이는 서버가 고른다.** 부른 에이전트는 그 메시지 아래 스레드의 세션으로, 아무도 부르지 않으면 코디네이터(팀 코디네이터 ·
 *    코디네이터)가 채널 세션으로 받는다(10c-5). 받는 이의 답은 본문이 아니라 그 메시지의 스레드에 선다.
 * ⚠ 2초마다 본문을 다시 읽는다. 스레드의 상태(반응 · 답글 수)와 그 채널 공간의 파일 카드가 따라온다.
 * ⚠ 본문에 남긴 말이 스레드를 열었으면 그 스레드 칸을 바로 연다. 주소에 `?thread=<메시지 번호>` 가 있으면 그 스레드 칸을 연 채로 연다
 *    (받은편지함의 「스레드 보기」, `paths.channel`). `useSearchParams` 를 읽으므로 이 화면은 `<Suspense>` 안에 선다.
 * ⚠ 「파일 및 링크」는 그 채널의 드라이브 공간(팀 공간 · 프로젝트 공간)이고 그 공간이 공유받은 파일도 함께 선다. 「메모리」는 그 공간의 `memory/` 폴더다
 *   (2026-11-06, 걷은 「요약」 탭의 자리).
 * ⚠ 메모리(`memory/`)와 지난 채널 요약의 층(`.channel/`)은 본문에 파일 카드로 세우지 않는다. 에이전트가 고칠 때마다 판이 올라 본문이 그 카드로
 *    덮인다. 「메모리」 탭과 「파일 및 링크」에서 본다.
 * ⚠ 코디네이터의 채널 세션(10c-5, 채널마다 하나)이 서 있으면 머리에 그 세션으로 가는 「팀 코디네이터」 · 「코디네이터」가 선다(`ChannelSessionLink`).
 * ⚠ **채널은 공개이거나 비공개다(12b).** 머리의 #/🔒 는 서버가 준 공개 여부를 따른다. 들어온 사람이 구성원이 아니면 본문과 스레드의 입력칸
 *    대신 「채널에 참여」 막대가 선다(`JoinBar`). 에이전트를 부르려면 구성원이어야 해서다.
 */
const POLL_MS = 2000;

/** ☆ 를 세우는 채널. 프로젝트 채널만 고정한다. 로딩 얼굴(`ChannelScreenPending`)과 채운 얼굴이 함께 읽어 ☆ 의 유무가 어긋나지 않는다 */
const pinnable = (kind: ChannelKind): boolean => kind === "project";

export function ChannelScreen({ kind, id, onTitle, starred, onStar, members, menu, intro, system, onMissing, onJoined }: {
    readonly kind: ChannelKind;
    readonly id: string;
    /** 머리의 채널 이름을 누르면 하는 일(채널 정보 창 열기) */
    readonly onTitle?: () => void;
    readonly starred?: boolean;
    readonly onStar?: () => void;
    readonly members: ReactNode;
    readonly menu: ReactNode;
    /** 메시지 위의 채널의 시작(이름 · 코디네이터 · 다음 걸음) */
    readonly intro: (feed: ChannelFeed) => ReactNode;
    /** 본문 사이에 서는 시스템 줄(팀원이 들어온 때 · 프로젝트를 연 때) */
    readonly system: ReadonlyArray<ChannelItem>;
    /** 채널이 없을 때 그리는 것 */
    readonly onMissing: ReactNode;
    /** 들어온 사람이 채널에 참여했다. 구성원 수 같은 머리의 것을 다시 읽는다 */
    readonly onJoined?: () => void;
})
{
    const [feed, setFeed] = useState<ChannelFeed | undefined | null>(null);
    const [files, setFiles] = useState<ReadonlyArray<DriveEntry>>([]);
    const [tab, setTab] = useState("messages");
    const [thread, setThread] = useState<string | null>(useSearchParams().get("thread"));
    const [openPath, setOpenPath] = useState<string | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const space = useMemo((): SpaceScope => (kind === "team" ? { kind, teamId: id } : { kind, projectId: id }), [kind, id]);

    const load = useCallback((): void =>
    {
        void channelFeed(kind, id).then((sent) => setFeed(sent.ok ? sent.value : sent.status === 404 ? undefined : null));
        void listSpace(space).then((sent) => setFiles(sent.ok ? sent.value : []));
    }, [kind, id, space]);

    useEffect(() =>
    {
        load();

        const timer = setInterval(load, POLL_MS);

        return () => clearInterval(timer);
    }, [load]);

    if (feed === undefined)
    {
        return onMissing;
    }

    const candidates = feed?.mentionable ?? [];
    // ⚠ 본문에서 강조하는 이름은 구성원(에이전트 · 사람)이다. 채널에 없는 에이전트를 부른 글은 강조하지 않는다
    const names = [...new Set([...(feed?.roster ?? []).map((member) => member.name), ...candidates.filter((candidate) => candidate.inChannel).map((candidate) => candidate.name)])];
    const agentNames = new Map((feed?.roster ?? []).map((member) => [member.instanceId, member.name]));
    const items: ReadonlyArray<ChannelItem> = [
        ...system,
        ...(feed?.posts ?? []).map((post): ChannelItem => ({ kind: "post", id: post.id, at: post.at, author: post.author.name, agent: post.author.type === "instance", text: post.text, threads: post.threads })),
        // ⚠ 공유받은 파일은 이 채널에서 쓴 것이 아니라 본문의 카드로 세우지 않는다. 「파일 및 링크」에서 따로 선다
        ...files.filter((file) => file.shared === undefined && !file.path.startsWith(`${CHANNEL_DIR}/`) && !file.path.startsWith(`${MEMORY_FOLDER}/`)).map((file): ChannelItem => ({ kind: "file", id: `file-${file.path}`, at: file.updatedAt, author: file.by, agent: false, path: file.path, version: file.version })),
    ].sort((left, right) => left.at.localeCompare(right.at));
    const open = feed?.posts.find((post) => post.id === thread);
    const name = feed?.name ?? "";
    const join = async (): Promise<boolean> =>
    {
        const sent = await joinChannel(kind, id);

        setError(sent.ok ? null : sent.error);
        load();
        onJoined?.();

        return sent.ok;
    };
    // ⚠ 채널에 없는 에이전트는 팀 채널에서만 후보로 서므로(`mentionCandidatesOf`) 더하는 길도 팀원 더하기 하나다
    const addAgent = async (candidate: ChannelCandidate): Promise<boolean> =>
    {
        const sent = await addMember(id, { type: "instance", instanceId: candidate.id });

        setError(sent.ok ? null : sent.error);
        load();

        return sent.ok;
    };
    const composer: ChannelComposerMentions = { candidates, channelName: name, addHref: paths.newAgent(), ...(kind === "team" ? { onAddAgent: addAgent } : {}) };
    const blocked = feed === null || feed.member ? undefined : <JoinBar canJoin={feed.canJoin} onJoin={join} />;

    const pane = (
        <ChannelFrame
            closed={feed?.visibility === "private"}
            name={feed === null ? <PendingText length={8} /> : name}
            {...(onTitle === undefined || feed === null ? {} : { onTitle })}
            {...(pinnable(kind) ? { pin: { ...(starred === undefined ? {} : { starred }), ...(onStar === undefined ? {} : { onStar }) } } : {})}
            lead={<ChannelSessionLink kind={kind} {...(feed?.channelSession === undefined ? {} : { sessionId: feed.channelSession.sessionId })} />}
            members={members}
            menu={menu}
            value={tab}
            onValueChange={setTab}
            tabs={[
                {
                    value: "messages",
                    label: "메시지",
                    icon: <MessageCircle aria-hidden />,
                    content: (
                        <>
                            <div className="min-h-0 flex-1 overflow-y-auto">
                                {feed === null ? <ChannelFeedPending /> : intro(feed)}
                                {feed === null ? null : <MessageList
                                    items={items}
                                    names={names}
                                    {...(thread === null ? {} : { activeThread: thread })}
                                    onOpenThread={setThread}
                                    onOpenFile={(path) =>
                                    {
                                        setOpenPath(path);
                                        setTab("files");
                                    }}
                                />}
                            </div>
                            <div className="flex flex-col gap-1 px-5 pb-4">
                                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                                {blocked ?? <ChannelComposer
                                    placeholder={`#${name}에 메시지 보내기`}
                                    {...composer}
                                    onSubmit={async (text) =>
                                    {
                                        const sent = await postToChannel(kind, id, text, storedOptions());

                                        setError(sent.ok ? null : sent.error);
                                        load();

                                        if (sent.ok && sent.value.sessionId !== undefined)
                                        {
                                            setThread(sent.value.id);
                                        }

                                        return sent.ok;
                                    }}
                                />}
                            </div>
                        </>
                    ),
                },
                { value: "plan", label: "계획", icon: <SquareCheck aria-hidden />, content: <PlanTab kind={kind} id={id} names={agentNames} /> },
                { value: "memory", label: "메모리", icon: <FileText aria-hidden />, content: <MemoryTab space={space} /> },
                {
                    value: "files",
                    label: "파일 및 링크",
                    icon: <Folder aria-hidden />,
                    content: <DriveBrowser space={space} {...(openPath === undefined ? {} : { openPath })} className="min-h-0 flex-1" />,
                },
            ]}
        />
    );

    return (
        <ChatSplit
            pane={pane}
            {...(open === undefined
                ? {}
                : {
                    defaultWidth: 460,
                    side: (
                        <RightPanels
                            panels={[{
                                key: "thread",
                                title: <span>스레드 <span className="font-normal text-muted-foreground">#{name}</span></span>,
                                label: "스레드",
                                body: (
                                    <ThreadPane
                                        key={open.id}
                                        post={open}
                                        names={names}
                                        composer={composer}
                                        {...(blocked === undefined ? {} : { blocked })}
                                        onReply={async (text) =>
                                        {
                                            const sent = await replyInThread(open.id, text, storedOptions());

                                            setError(sent.ok ? null : sent.error);
                                            load();

                                            return sent.ok;
                                        }}
                                        onComplete={async () =>
                                        {
                                            const sent = await completeThread(open.id);

                                            setError(sent.ok ? null : sent.error);
                                            load();
                                        }}
                                    />
                                ),
                            }]}
                            onClose={() => setThread(null)}
                        />
                    ),
                })}
        />
    );
}

/**
 * 주소의 번호를 기다리는 동안의 채널(팀 · 프로젝트). 같은 머리 · 탭 · 입력칸이 서고, 이름과 본문 자리만 막대로 선다.
 *
 * ⚠ 입력칸은 서 있되 쓸 수 없다(`fieldset disabled`). 채널을 아직 몰라 보낼 곳이 없고, 쓴 말이 채운 화면으로 넘어가지 않는다.
 */
const PENDING_TAB = { icon: null, content: null, disabled: true } as const;

export function ChannelScreenPending({ kind }: { readonly kind: ChannelKind })
{
    return (
        <ChatSplit
            pane={(
                <ChannelFrame
                    closed={false}
                    name={<PendingText length={8} />}
                    {...(pinnable(kind) ? { pin: {} } : {})}
                    members={<Button variant="ghost" size="sm" disabled><Users data-icon="inline-start" aria-hidden /><PendingText length={1} /></Button>}
                    menu={<Button variant="ghost" size="icon-sm" disabled aria-label="채널 메뉴"><MoreVertical aria-hidden /></Button>}
                    value="messages"
                    onValueChange={ignore}
                    tabs={[
                        {
                            value: "messages",
                            label: "메시지",
                            icon: <MessageCircle aria-hidden />,
                            content: (
                                <>
                                    <div className="min-h-0 flex-1 overflow-y-auto"><ChannelFeedPending /></div>
                                    <fieldset disabled className="flex flex-col gap-1 px-5 pb-4">
                                        <ChannelComposer placeholder="" candidates={[]} onSubmit={refuse} />
                                    </fieldset>
                                </>
                            ),
                        },
                        { ...PENDING_TAB, value: "plan", label: "계획", icon: <SquareCheck aria-hidden /> },
                        { ...PENDING_TAB, value: "memory", label: "메모리", icon: <FileText aria-hidden /> },
                        { ...PENDING_TAB, value: "files", label: "파일 및 링크", icon: <Folder aria-hidden /> },
                    ]}
                />
            )}
        />
    );
}

const ignore = (): void => undefined;

const refuse = async (): Promise<boolean> => false;
