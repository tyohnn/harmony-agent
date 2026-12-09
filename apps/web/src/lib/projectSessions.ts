import type { Post, ThreadStatus } from "./channelApi";

/**
 * 프로젝트 화면 오른쪽 「세션」 탭의 묶음(2026-11-17). 프로젝트의 스레드 세션을 답을 기다리는 것 · 실행 중인 것 · 쉬는 것 · 끝낸 것으로 나눈다.
 *
 * ⚠ 코디네이터의 채널 세션(스레드에 코디네이터의 줄 `lines` 가 있는 것)은 가운데에 서므로 묶음에 넣지 않는다.
 * ⚠ 턴이 끝났거나 실패한 세션은 「유휴」다. 이어 말할 수 있다. 사람이 「완료하기」로 끝낸 스레드(`post.done`)의 세션만 상태와 상관없이 「해결됨」이다.
 * ⚠ 묶음 안은 최근에 움직인 차례다. 값은 채널 본문(`ChannelFeed.posts`)에서 읽어 새로 창구를 부르지 않는다.
 */
export type SessionState = "waiting" | "running" | "idle" | "done";

export interface ProjectSessionRow
{
    readonly sessionId: string;
    /** 그 세션이 선 스레드(뿌리 메시지의 번호). 오른쪽 칸의 답하기 · 「완료하기」가 이 번호로 간다 */
    readonly threadId: string;
    /** 뿌리 메시지의 첫 줄 */
    readonly title: string;
    /** 맡은 에이전트의 이름 */
    readonly agent: string;
    /** 마지막 말 */
    readonly summary: string;
    readonly said: number;
    readonly updatedAt: string;
    readonly state: SessionState;
}

export interface ProjectSessionGroups
{
    readonly waiting: ReadonlyArray<ProjectSessionRow>;
    readonly running: ReadonlyArray<ProjectSessionRow>;
    readonly idle: ReadonlyArray<ProjectSessionRow>;
    readonly done: ReadonlyArray<ProjectSessionRow>;
}

export const sessionStateOf = (status: ThreadStatus, closed: boolean): SessionState =>
{
    if (closed)
    {
        return "done";
    }

    if (status === "finished" || status === "failed")
    {
        return "idle";
    }

    return status === "waiting" ? "waiting" : "running";
};

const firstLine = (text: string): string => text.split("\n").find((line) => line.trim() !== "")?.trim() ?? text.trim();

const recentFirst = (left: ProjectSessionRow, right: ProjectSessionRow): number => right.updatedAt.localeCompare(left.updatedAt);

export const projectSessionGroups = (posts: ReadonlyArray<Pick<Post, "id" | "text" | "threads" | "done">>): ProjectSessionGroups =>
{
    const rows: ReadonlyArray<ProjectSessionRow> = posts.flatMap((post) =>
        post.threads
            .filter((thread) => thread.lines === undefined)
            .map((thread) => ({
                sessionId: thread.sessionId,
                threadId: post.id,
                title: firstLine(post.text),
                agent: thread.name,
                summary: thread.summary,
                said: thread.said,
                updatedAt: thread.updatedAt,
                state: sessionStateOf(thread.status, post.done !== undefined),
            })));
    const of = (state: SessionState): ReadonlyArray<ProjectSessionRow> => rows.filter((row) => row.state === state).sort(recentFirst);

    return { waiting: of("waiting"), running: of("running"), idle: of("idle"), done: of("done") };
};

/**
 * 주소의 스레드(`?thread=<뿌리 메시지 번호>`)가 가리키는 세션. 받은편지함의 「스레드 보기」가 이 주소로 보낸다.
 * 그 스레드에 코디네이터가 아닌 세션이 여럿이면 최근에 움직인 것이다. 없으면(코디네이터의 스레드 · 지운 메시지) 열지 않는다.
 */
export const sessionOfThread = (groups: ProjectSessionGroups, threadId: string | undefined): string | undefined =>
    threadId === undefined
        ? undefined
        : [...groups.waiting, ...groups.running, ...groups.idle, ...groups.done].filter((row) => row.threadId === threadId).sort(recentFirst)[0]?.sessionId;

/**
 * 「세션 검색」 칸의 거르기(2026-12-09). 제목 · 마지막 말 · 맡은 에이전트 가운데 하나에 검색어가 들면 남긴다. 대소문자는 가리지 않고, 앞뒤 빈칸만 있는 검색어는 거르지 않는다.
 */
export const searchSessionGroups = (groups: ProjectSessionGroups, query: string): ProjectSessionGroups =>
{
    const needle = query.trim().toLocaleLowerCase();

    if (needle === "")
    {
        return groups;
    }

    const hits = (row: ProjectSessionRow): boolean => [row.title, row.summary, row.agent].some((text) => text.toLocaleLowerCase().includes(needle));

    return { waiting: groups.waiting.filter(hits), running: groups.running.filter(hits), idle: groups.idle.filter(hits), done: groups.done.filter(hits) };
};
