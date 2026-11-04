/**
 * 라우트를 만드는 단 한 곳.
 *
 * ⚠ **절대 경로를 문자열로 박지 않는다.** 주소 형태가 바뀌는 날 전수 검사를 하게 되고, 하나를 빠뜨리면
 *    그 링크만 조용히 깨진다. 메뉴와 리다이렉트가 조립하는 고리가 모두 이 헬퍼를 지난다.
 */
export const paths = {
    home: (): string => "/sessions",
    sessions: (): string => "/sessions",
    session: (id: string): string => `/sessions/${encodeURIComponent(id)}`,
    /** 새 세션을 여는 창구 */
    sessionsApi: (): string => "/api/sessions",
    /** 세션의 사건이 흘러나오는 창구(SSE) */
    eventsApi: (id: string): string => `/api/sessions/${encodeURIComponent(id)}/events`,
    /** 승인의 답을 넘기는 창구 */
    permissionsApi: (id: string): string => `/api/sessions/${encodeURIComponent(id)}/permissions`,
    /** 세션에 이어 말하는 창구 */
    messagesApi: (id: string): string => `/api/sessions/${encodeURIComponent(id)}/messages`,
};

/** 세션 화면의 주소에서 세션 번호를 꺼낸다. 세션 화면이 아니면 `undefined` */
export const sessionIdOf = (pathname: string): string | undefined => /^\/sessions\/([^/]+)$/.exec(pathname)?.[1];
