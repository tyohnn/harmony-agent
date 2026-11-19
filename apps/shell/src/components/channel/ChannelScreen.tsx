"use client";

import { startTransition, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

import { CHANNEL_DIR, MEMORY_FOLDER } from "@os-playground/agents";
import { ChatSplit } from "@os-playground/blocks/chat-shell";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { FileText, Folder, MessageCircle, MoreVertical, SquareCheck, Users } from "@os-playground/ui/icons";

import { DriveBrowser } from "@/components/drive/DriveBrowser";
import { useOpenFile } from "@/components/drive/useOpenFile";
import { isMemoryEntryPath } from "@/lib/memoryShown";
import { RightPanels } from "@/components/panels/RightPanels";
import { storedOptions } from "@/components/session/turnOptions";
import { addTeamMemberAction, completeThreadAction, joinChannelAction, postToChannelAction, replyInThreadAction } from "@/app/(app)/_lib/channelActions";
import type { ChannelView } from "@/app/(app)/_lib/loadChannel";
import { channelSpace } from "@/lib/channel";
import type { ChannelCandidate, ChannelFeed, ChannelKind } from "@/lib/channelApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";

import { ChannelComposer, type ChannelComposerMentions } from "./ChannelComposer";
import { ChannelFrame } from "./ChannelFrame";
import { ChannelSessionLink } from "./ChannelSessionLink";
import { JoinBar } from "./JoinBar";
import { ChannelFeedPending, MessageList, type ChannelItem } from "./MessageList";
import { MemoryTab } from "./MemoryTab";
import { PlanTab } from "./PlanTab";
import { ThreadPane } from "./ThreadPane";
import { ViewOnlyNote } from "./ViewOnlyNote";
import { useChannelLive } from "./useChannelLive";
import { useRefresh } from "./useRefresh";

/**
 * 채널 화면 하나(팀 채널 · 프로젝트 채널이 함께 쓴다). 머리와 탭(메시지 · 계획 · 메모리 · 파일 및 링크), 본문의 메시지와 입력칸, 오른쪽의 스레드 칸.
 *
 * ⚠ **본문에 말을 남기면 받는 이는 서버가 선택한다.** 호출한 에이전트는 그 메시지 아래 스레드의 세션으로, 아무도 호출하지 않으면 코디네이터(팀 코디네이터 ·
 *    코디네이터)가 채널 세션으로 받는다(10c-5). 받는 이의 답은 본문이 아니라 그 메시지의 스레드에 선다.
 * ⚠ **값은 서버가 읽어 넘긴다(`view`, `(app)/_lib/loadChannel.ts`).** 바꾸기는 Server Action(`channelActions.ts`)이고 끝나면 서버가 다시 그린다.
 *    스레드의 상태(반응 · 답글 수)와 그 채널 공간의 파일 카드는 「바뀌었다」 신호(`useChannelLive`)가 오면 서버가 다시 그려 따라온다.
 * ⚠ 본문에 남긴 말이 스레드를 열었으면 그 스레드 칸을 바로 연다. 주소에 `?thread=<메시지 번호>` 가 있으면 그 스레드 칸을 연 채로 연다
 *    (받은편지함의 「스레드 보기」, `paths.channel`). `useSearchParams` 를 읽으므로 이 화면은 `<Suspense>` 안에 선다.
 * ⚠ 「파일 및 링크」는 그 채널의 드라이브 공간(팀 공간 · 프로젝트 공간)이고 그 공간이 공유받은 파일도 함께 선다. 「메모리」는 그 공간의 `memory/` 폴더다
 *   (2026-11-06, 걷은 「요약」 탭의 자리).
 * ⚠ 메모리(`memory/`)와 지난 채널 요약의 층(`.channel/`)은 본문에 파일 카드로 세우지 않는다. 에이전트가 고칠 때마다 버전이 올라 본문이 그 카드로
 *    덮인다. 「메모리」 탭과 「파일 및 링크」에서 본다.
 * ⚠ 코디네이터의 채널 세션(10c-5, 채널마다 하나)이 서 있으면 머리에 그 세션으로 가는 「팀 코디네이터」 · 「코디네이터」가 선다(`ChannelSessionLink`).
 * ⚠ **채널은 공개이거나 비공개다(12b).** 머리의 #/🔒 는 서버가 준 공개 여부를 따른다. 들어온 사람이 구성원이 아니면 본문과 스레드의 입력칸
 *    대신 「채널에 참여」 막대가 선다(`JoinBar`). 에이전트를 멘션하려면 구성원이어야 해서다.
 */
/** ☆ 를 세우는 채널. 프로젝트 채널만 고정한다. 로딩 얼굴(`ChannelScreenPending`)과 채운 얼굴이 함께 읽어 ☆ 의 유무가 어긋나지 않는다 */
const pinnable = (kind: ChannelKind): boolean => kind === "project";

interface ChannelScreenProps
{
    readonly kind: ChannelKind;
    readonly id: string;
    /** 서버가 읽은 본문 · 파일과 그 지문 */
    readonly view: ChannelView;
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
}

/**
 * 채널 화면. 없거나 볼 수 없는 채널이면 `onMissing` 을, 읽지 못했으면 다시 불러오기를 세운다. 바뀌었다는 신호는 어느 경우에나 구독해,
 * 다시 볼 수 있게 되거나 DB 가 돌아오면 저절로 다시 그린다.
 */
export function ChannelScreen(props: ChannelScreenProps)
{
    const { kind, id, view, onMissing } = props;
    const refresh = useRefresh();

    useChannelLive(kind, id, view.digest);

    if (!view.feed.ok)
    {
        return view.feed.status === 404
            ? onMissing
            : <EmptyState className="h-full" title="채널을 불러오지 못했어요" action={<Button onClick={refresh}>다시 불러오기</Button>} />;
    }

    return <ChannelContent {...props} feed={view.feed.value} />;
}

/** 연 파일이 서는 탭. 메모리 파일이면 「메모리」, 다른 파일이면 「파일 및 링크」, 연 파일이 없으면 「메시지」다 */
const tabFor = (opened: { readonly path: string; readonly from?: string } | undefined): string =>
    opened === undefined ? "messages" : isMemoryEntryPath(opened.path) && opened.from === undefined ? "memory" : "files";

/** 액션을 transition 안에서 호출하고 실패의 이유를 넘긴다 */
const inTransition = <A,>(run: () => Promise<Sent<A>>, report: (error: string | null) => void): Promise<Sent<A>> =>
    new Promise((resolve) =>
    {
        startTransition(async () =>
        {
            const sent = await run();

            report(sent.ok ? null : sent.error);
            resolve(sent);
        });
    });

function ChannelContent({ kind, id, view, onTitle, starred, onStar, members, menu, intro, system, feed }: ChannelScreenProps & { readonly feed: ChannelFeed })
{
    // ⚠ 주소가 파일을 가리키면(`?file=`) 그 파일이 선 탭으로 연다. 메모리 파일이면 「메모리」, 아니면 「파일 및 링크」다.
    //    뒤로 가기로 주소의 파일이 바뀌면 탭도 따라간다(그릴 때 지난 주소와 견줘 맞춘다)
    const openedKey = view.opened === undefined ? "" : `${view.opened.from ?? ""}:${view.opened.path}`;
    const [tab, setTab] = useState(tabFor(view.opened));
    const [seenOpened, setSeenOpened] = useState(openedKey);

    if (seenOpened !== openedKey)
    {
        setSeenOpened(openedKey);

        if (view.opened !== undefined)
        {
            setTab(tabFor(view.opened));
        }
    }

    const openFile = useOpenFile();
    const [thread, setThread] = useState<string | null>(useSearchParams().get("thread"));
    const [error, setError] = useState<string | null>(null);
    const space = useMemo(() => channelSpace(kind, id), [kind, id]);
    const act = <A,>(run: () => Promise<Sent<A>>): Promise<Sent<A>> => inTransition(run, setError);

    const candidates = feed.mentionable;
    // ⚠ 본문에서 강조하는 이름은 구성원(에이전트 · 사람)이다. 채널에 없는 에이전트를 멘션한 글은 강조하지 않는다
    const names = [...new Set([...feed.roster.map((member) => member.name), ...candidates.filter((candidate) => candidate.inChannel).map((candidate) => candidate.name)])];
    const agentNames = new Map(feed.roster.map((member) => [member.instanceId, member.name]));
    const items: ReadonlyArray<ChannelItem> = [
        ...system,
        ...feed.posts.map((post): ChannelItem => ({ kind: "post", id: post.id, at: post.at, author: post.author.name, agent: post.author.type === "instance", text: post.text, threads: post.threads })),
        // ⚠ 공유받은 파일은 이 채널에서 쓴 것이 아니라 본문의 카드로 세우지 않는다. 「파일 및 링크」에서 따로 선다
        ...view.files.filter((file) => file.shared === undefined && !file.path.startsWith(`${CHANNEL_DIR}/`) && !file.path.startsWith(`${MEMORY_FOLDER}/`)).map((file): ChannelItem => ({ kind: "file", id: `file-${file.path}`, at: file.updatedAt, author: file.by, agent: false, path: file.path, version: file.version })),
    ].sort((left, right) => left.at.localeCompare(right.at));
    const open = feed.posts.find((post) => post.id === thread);
    const name = feed.name;
    const join = async (): Promise<boolean> => (await act(() => joinChannelAction(kind, id))).ok;
    // ⚠ 채널에 없는 에이전트는 팀 채널에서만 후보로 서므로(`mentionCandidatesOf`) 더하는 길도 팀원 더하기 하나다
    const addAgent = async (candidate: ChannelCandidate): Promise<boolean> => (await act(() => addTeamMemberAction(id, { type: "instance", instanceId: candidate.id }))).ok;
    const composer: ChannelComposerMentions = { candidates, channelName: name, addHref: paths.newAgent(), ...(kind === "team" ? { onAddAgent: addAgent } : {}) };
    // ⚠ 다른 사람이 만든 프로젝트는 들어와도 보기만 한다(2026-11-18). 들어오는 막대 대신 「보기만 할 수 있어요」가 선다
    const viewOnly = kind === "project" && !feed.member;
    const blocked = viewOnly ? <ViewOnlyNote /> : feed.member ? undefined : <JoinBar canJoin={feed.canJoin} onJoin={join} />;

    const pane = (
        <ChannelFrame
            closed={feed.visibility === "private"}
            name={name}
            {...(onTitle === undefined ? {} : { onTitle })}
            {...(pinnable(kind) ? { pin: { ...(starred === undefined ? {} : { starred }), ...(onStar === undefined ? {} : { onStar }) } } : {})}
            lead={<ChannelSessionLink kind={kind} {...(feed.channelSession === undefined ? {} : { sessionId: feed.channelSession.sessionId })} />}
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
                                {intro(feed)}
                                <MessageList
                                    items={items}
                                    names={names}
                                    {...(thread === null ? {} : { activeThread: thread })}
                                    onOpenThread={setThread}
                                    onOpenFile={(path) =>
                                    {
                                        openFile({ path });
                                        setTab("files");
                                    }}
                                />
                            </div>
                            <div className="flex flex-col gap-1 px-5 pb-4">
                                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                                {blocked ?? <ChannelComposer
                                    placeholder={`#${name}에 메시지 보내기`}
                                    {...composer}
                                    onSubmit={async (text) =>
                                    {
                                        const sent = await act(() => postToChannelAction(kind, id, text, storedOptions()));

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
                { value: "plan", label: "계획", icon: <SquareCheck aria-hidden />, content: <PlanTab kind={kind} id={id} plan={view.plan} names={agentNames} /> },
                { value: "memory", label: "메모리", icon: <FileText aria-hidden />, content: <MemoryTab space={space} entries={view.files} {...(view.memoryIndex === undefined ? {} : { index: view.memoryIndex })} {...(view.memory === undefined ? {} : { shown: view.memory })} /> },
                {
                    value: "files",
                    label: "파일 및 링크",
                    icon: <Folder aria-hidden />,
                    content: <DriveBrowser space={space} listing={view.listing} {...(view.opened === undefined ? {} : { opened: view.opened })} className="min-h-0 flex-1" />,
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
                                        viewOnly={viewOnly}
                                        onReply={async (text) =>
                                        {
                                            return (await act(() => replyInThreadAction(open.id, text, storedOptions()))).ok;
                                        }}
                                        onComplete={async () =>
                                        {
                                            await act(() => completeThreadAction(open.id));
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
                                    <div className="min-h-0 flex-1 overflow-y-auto"><ChannelFeedPending {...(kind === "team" ? { actions: TEAM_INTRO_ACTIONS } : {})} /></div>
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

/** 팀 채널의 시작 칸에 서는 단추(「팀원 추가」 · 「프로젝트 만들기」)의 자리. `TeamScreen` 의 시작 칸과 짝이다 */
const TEAM_INTRO_ACTIONS = [6, 8];

const ignore = (): void => undefined;

const refuse = async (): Promise<boolean> => false;
