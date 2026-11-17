import { navListsOf, type NavLists } from "./navLists";
import { waitingCount } from "./nav";

/**
 * 셸 둘레(아이콘 줄 · 사이드바 · 검색 다이얼로그)가 그리는 값. 사이드바 목록 넷과 「내 활동」 배지의 두 수(승인을 기다리는 세션 · 읽지 않은 알림)다.
 * 서버가 창구 여섯의 답을 한 번에 읽어 이 모양으로 접고(`loadShell`), 「바뀌었다」 신호(`/api/changes`)가 같은 답으로 지문을 짓는다.
 *
 * ⚠ 한 창구가 실패해도(401 · 5xx · 깨진 몸) 그 몫만 비고 나머지는 선다. 목록 하나가 안 와서 셸 전체가 빈 화면이 되지 않게 한다.
 */
export interface ShellBody
{
    readonly status: number;
    readonly text: string;
}

export interface ShellBodies
{
    readonly sessions: ShellBody;
    readonly projects: ShellBody;
    readonly teams: ShellBody;
    readonly instances: ShellBody;
    /** 받은편지함(받은편지함 화면이 그린다). 배지는 `unread` 로 센다 */
    readonly inbox: ShellBody;
    /** `?unread=1` 의 답. 읽지 않은 알림이다 */
    readonly unread: ShellBody;
}

export interface ShellView
{
    readonly lists: NavLists;
    /** 지금 조직에서 승인을 기다리는 세션의 수(채널의 스레드도 센다) */
    readonly waiting: number;
    /** 호출한 사람이 읽지 않은 알림의 수 */
    readonly unread: number;
}

/** 성공한 답의 몸을 읽는다. 실패했거나 깨진 몸이면 `undefined` 다 */
const parsed = (body: ShellBody): unknown =>
{
    if (body.status < 200 || body.status >= 300)
    {
        return undefined;
    }

    try
    {
        const value: unknown = JSON.parse(body.text);

        return value;
    }
    catch
    {
        return undefined;
    }
};

export const shellViewOf = (bodies: ShellBodies): ShellView =>
{
    const lists = navListsOf({ sessions: parsed(bodies.sessions), projects: parsed(bodies.projects), teams: parsed(bodies.teams), deployments: parsed(bodies.instances) });
    const unread = parsed(bodies.unread);

    return { lists, waiting: waitingCount(lists.sessions), unread: Array.isArray(unread) ? unread.length : 0 };
};

/** 셸이 처음 그릴 때 담겨 가는 값. `digest` 는 이 값을 지은 창구 답들의 지문이고, 신호 창구가 이 지문과 비교한다 */
export interface ShellSnapshot extends ShellView
{
    readonly digest: string;
}

/** 읽지 못했을 때의 빈 셸. 지문이 비어 있어 신호 창구가 붙으면 곧 다시 그리게 한다 */
export const EMPTY_SHELL: ShellSnapshot = { lists: { sessions: [], projects: [], teams: [], deployments: [] }, waiting: 0, unread: 0, digest: "" };
