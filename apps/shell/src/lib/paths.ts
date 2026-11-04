import { Terminal } from "@os-playground/ui/icons";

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
};

/**
 * 사이드바의 메뉴. 서버와 클라이언트가 함께 읽는 순수 데이터다.
 *
 * ⚠ 요소(`<Link>`)로 빚는 일은 클라이언트 모듈(`(app)/_components/navGroups.tsx`)이 한다. 아이콘은
 *    컴포넌트 참조라 서버에서 요소로 만들어 넘기면 직렬화되지 않는다.
 */
export const navigation = [
    { label: "세션", href: paths.sessions(), match: "/sessions", icon: Terminal },
] as const;
