import type { SessionLine, ThreadStatus } from "./channelApi";

/**
 * 프로젝트 화면 오른쪽 「세션」 탭의 묶음(2026-11-17). 프로젝트의 일하는 세션을 답을 기다리는 것 · 실행 중인 것 · 쉬는 것 · 끝낸 것으로 나눈다.
 *
 * ⚠ 2026-12-09 부터 뿌리 메시지(채널 본문)가 아니라 프로젝트의 세션 줄(`ChannelFeed.sessions`)에서 짓는다. 코디네이터의 채널 세션은 서버가 빼고 보낸다.
 * ⚠ 턴이 끝났거나 실패한 세션은 「유휴」다. 이어 말할 수 있다. 끝낸 세션(`closed`)만 상태와 상관없이 「해결됨」이고, 다시 열리면 실행 상태대로 돌아간다.
 * ⚠ 묶음 안은 최근에 움직인 차례다. 값은 채널 본문과 함께 읽어 새로 창구를 부르지 않는다.
 */
export type SessionState = "waiting" | "running" | "idle" | "done";

export interface ProjectSessionRow
{
    readonly sessionId: string;
    /** 그 세션이 선 스레드(뿌리 메시지의 번호). 오른쪽 칸의 답하기가 아직 이 번호로 간다. 뿌리 없는 세션이면 없다 */
    readonly threadId?: string;
    /** 작업의 세션이면 그 작업. 오른쪽 칸에 작업 머리를 세운다 */
    readonly taskId?: string;
    /** 세션의 제목. 제목이 없으면 첫 메시지의 첫 줄이다 */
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

export const projectSessionGroups = (sessions: ReadonlyArray<SessionLine>): ProjectSessionGroups =>
{
    const rows: ReadonlyArray<ProjectSessionRow> = sessions.map((session) => ({
        sessionId: session.sessionId,
        ...(session.threadId === undefined ? {} : { threadId: session.threadId }),
        ...(session.task === undefined ? {} : { taskId: session.task.id }),
        title: firstLine(session.title),
        agent: session.agent,
        summary: session.summary,
        said: session.said,
        updatedAt: session.updatedAt,
        state: sessionStateOf(session.status, session.closed !== undefined),
    }));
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
