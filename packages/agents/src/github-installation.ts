/**
 * 조직의 깃허브 앱 설치(2026-11-08). 조직이 깃허브에 우리 GitHub App 을 설치하며 「이 조직의 에이전트가 쓸 저장소」를 선택하고, DB 는 그 설치 번호를
 * 조직마다 한 줄 적는다. 환경의 저장소 칸(`environment-repository.ts`)은 이 설치가 닿는 저장소에서만 선택한다.
 *
 * ⚠ **설치 번호는 조직 하나에만 붙는다.** 남의 조직이 설치한 번호를 콜백 주소에 넣어 우리 조직에 붙이지 못하게, 커널이 붙이기 전에 설치한
 *    사람의 깃허브 토큰으로 그 설치에 닿는지 되묻고, DB 도 번호를 조직 사이에 유일하게 지킨다.
 * ⚠ 설치 토큰은 DB 에 두지 않는다. 앱의 비밀 키로 그때그때 받는다(한 시간짜리).
 * ⚠ 깃허브에서 설치를 풀면 웹훅(`installation.deleted`)이 오고, 커널이 설치 번호로 조직을 찾아 줄을 삭제한다(사람 없는 길이라 번호가 조직을 정한다).
 */
export type GithubAccountType = "User" | "Organization";

export interface GithubInstallation
{
    readonly tenantId: string;
    /** 깃허브가 준 설치 번호 */
    readonly installationId: number;
    /** 설치한 깃허브 계정(사람 또는 깃허브 조직)의 이름 */
    readonly account: string;
    readonly accountType: GithubAccountType;
    /** 설치를 붙인 사람(우리 쪽 사람 번호) */
    readonly installedBy?: string;
    readonly installedAt: string;
}

/** 깃허브 설치 번호는 양의 정수다 */
export const validInstallationId = (value: number): boolean => Number.isSafeInteger(value) && value > 0;

/** 설치 화면으로 가는 경로에 서명해 담는 것. 어느 조직의 어느 사람이 언제까지 붙일 수 있는지다 */
export interface GithubInstallState
{
    readonly tenantId: string;
    readonly userId: string;
    readonly expiresAt: number;
}

/** 돌아온 `state` 가 지금 호출한 조직 · 사람의 것이고 끝나지 않았는가 */
export const installStateHolds = (state: GithubInstallState | undefined, caller: { readonly tenantId: string; readonly userId: string }, now: number): boolean =>
    state !== undefined && state.tenantId === caller.tenantId && state.userId === caller.userId && state.expiresAt > now;

/** 깃허브가 준 계정 종류. 조직이 아니면 사람이다 */
export const githubAccountType = (type: string): GithubAccountType => (type === "Organization" ? "Organization" : "User");

/** 설치한 사람이 설치 계정을 관리하는지 가를 깃허브의 답. 조직이면 그 조직의 소속(없으면 `none`), 사람이면 설치한 사람의 이름이다 */
export type GithubAccountEvidence =
    | { readonly kind: "membership"; readonly state: string; readonly role: string }
    | { readonly kind: "none" }
    | { readonly kind: "user"; readonly login: string };

/**
 * 설치한 사람이 설치 계정을 관리하는가. 조직이면 그 조직의 활성 관리자이고, 사람이면 그 계정 자신이다.
 *
 * ⚠ 깃허브는 저장소 하나만 읽어도 그 설치를 보여 준다. 붙이면 조직의 누구든 설치가 닿는 모든 저장소를 받으므로, 닿는 것만으로는 붙이지 않는다.
 */
export const managesGithubAccount = (account: { readonly login: string; readonly type: GithubAccountType }, evidence: GithubAccountEvidence): boolean =>
{
    switch (evidence.kind)
    {
        case "membership":
            return account.type === "Organization" && evidence.state === "active" && evidence.role === "admin";
        case "user":
            return account.type === "User" && evidence.login.toLowerCase() === account.login.toLowerCase();
        case "none":
            return false;
    }
};
