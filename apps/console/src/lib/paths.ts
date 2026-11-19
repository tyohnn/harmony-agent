/**
 * 콘솔의 주소. 화면과 창구의 주소는 이 파일 한 곳에서 만든다.
 *
 * ⚠ 스토어의 화면(앱 상세 · 커넥터 상세)은 창(`apps/shell`)에 있다. 창의 주소는 `NEXT_PUBLIC_SHELL_URL`(기본 `http://localhost:3800`)이고
 *    빌드할 때 읽힌다.
 */
const enc = encodeURIComponent;

const SHELL = (process.env.NEXT_PUBLIC_SHELL_URL ?? "") === "" ? "http://localhost:3800" : (process.env.NEXT_PUBLIC_SHELL_URL ?? "");

/** 로그인 뒤 돌아갈 곳. 이 콘솔 안의 경로만 받는다 */
export const safeNext = (given: string | null | undefined): string =>
    given !== null && given !== undefined && given.startsWith("/") && !given.startsWith("//") && !given.includes("\\") && !given.startsWith("/login") ? given : "/apps";

export const paths = {
    home: (): string => "/apps",
    login: (next?: string): string => (next === undefined ? "/login" : `/login?next=${enc(next)}`),
    noAccess: (): string => "/no-access",
    authApi: (): string => "/api/auth",
    loginApi: (): string => "/api/auth/login",
    logoutApi: (): string => "/api/auth/logout",
    meApi: (): string => "/api/me",

    /** 내 앱(묶음 업로드와 버전) */
    apps: (): string => "/apps",
    /** 앱 하나의 대시보드(7d-2)와 그 아래 화면들 */
    app: (appId: string): string => `/apps/${enc(appId)}`,
    appMessages: (appId: string): string => `/apps/${enc(appId)}/messages`,
    appEvals: (appId: string): string => `/apps/${enc(appId)}/evals`,
    appPlayground: (appId: string): string => `/apps/${enc(appId)}/playground`,
    connectors: (): string => "/connectors",
    profile: (): string => "/profile",
    review: (): string => "/review",
    submission: (id: string): string => `/submissions/${enc(id)}`,
    submitVersion: (versionId: string): string => `/versions/${enc(versionId)}/submit`,

    /** 창의 앱 상세. 스토어 앱과 커넥터가 같은 `/apps/<번호>` 다(2026-11-17) */
    storeApp: (slug: string): string => `${SHELL}/apps/${enc(slug)}`,
    storeConnector: (slug: string): string => `${SHELL}/apps/${enc(slug)}`,
    /** 창의 「앱 열기」(설치한 앱이면 첫 메시지를 채운 새 세션 열기 화면) */
    shellOpenApp: (appId: string, prompt: string): string => `${SHELL}/apps/open/${enc(appId)}?prompt=${enc(prompt)}`,
    shell: (): string => SHELL,

    publisherApi: (): string => "/api/dev/publisher",
    devConnectorsApi: (): string => "/api/dev/connectors",
    devConnectorVerifyApi: (id: string): string => `/api/dev/connectors/${enc(id)}/verify`,
    devConnectorScanApi: (id: string): string => `/api/dev/connectors/${enc(id)}/scan`,
    devConnectorConnectApi: (id: string): string => `/api/dev/connectors/${enc(id)}/connect`,
    devAppsApi: (): string => "/api/dev/apps",
    devVersionInstallApi: (id: string): string => `/api/dev/versions/${enc(id)}/install`,
    devVersionChecksApi: (id: string): string => `/api/dev/versions/${enc(id)}/checks`,
    devVersionSubmitApi: (id: string): string => `/api/dev/versions/${enc(id)}/submit`,
    devVersionApi: (id: string): string => `/api/dev/versions/${enc(id)}`,
    devVersionReviewDraftApi: (id: string): string => `/api/dev/versions/${enc(id)}/review-draft`,
    submissionApi: (id: string): string => `/api/submissions/${enc(id)}`,
    submissionActionApi: (id: string, action: "withdraw" | "start" | "approve" | "reject" | "publish"): string => `/api/submissions/${enc(id)}/${action}`,
    reviewApi: (): string => "/api/review",
    appAnalyticsApi: (appId: string, days: number): string => `/api/apps/${enc(appId)}/analytics?days=${days}`,
    appEvalsApi: (appId: string): string => `/api/apps/${enc(appId)}/evals`,
    appEvalCasesApi: (appId: string): string => `/api/apps/${enc(appId)}/evals/cases`,
    appEvalCaseApi: (appId: string, caseId: string): string => `/api/apps/${enc(appId)}/evals/cases/${enc(caseId)}`,
    appEvalImportApi: (appId: string): string => `/api/apps/${enc(appId)}/evals/import`,
    appEvalRunsApi: (appId: string): string => `/api/apps/${enc(appId)}/evals/runs`,
    appConversationsApi: (appId: string, filter: { readonly tool?: string; readonly failedOnly?: boolean; readonly query?: string }): string =>
    {
        const search = new URLSearchParams();

        if (filter.tool !== undefined && filter.tool !== "")
        {
            search.set("tool", filter.tool);
        }

        if (filter.failedOnly === true)
        {
            search.set("failed", "1");
        }

        if (filter.query !== undefined && filter.query.trim() !== "")
        {
            search.set("q", filter.query.trim());
        }

        const query = search.toString();

        return `/api/apps/${enc(appId)}/conversations${query === "" ? "" : `?${query}`}`;
    },
};
