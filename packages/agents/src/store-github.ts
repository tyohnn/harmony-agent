import type { GithubInstallation } from "./github-installation";

/**
 * Store 포트 가운데 조직의 깃허브 앱 설치(2026-11-08). 조직마다 한 줄이고, 설치 번호는 조직 사이에 유일하다. `Store` 가 이 포트를 함께 든다.
 */
export interface GithubInstallationStore
{
    getGithubInstallation(tenantId: string): Promise<GithubInstallation | undefined>;
    /**
     * 조직의 설치를 적는다. 이미 있으면 바꾼다. 같은 설치 번호가 다른 조직에 붙어 있으면 적지 않고 `taken` 이다
     */
    saveGithubInstallation(installation: GithubInstallation): Promise<GithubInstallation | "taken">;
    /** 조직의 설치를 삭제한다. 삭제했으면 `true` 다 */
    clearGithubInstallation(tenantId: string): Promise<boolean>;
    /** 설치 번호가 붙은 조직. 사람 없는 길(깃허브의 웹훅)이 번호로 조직을 찾는다 */
    tenantOfGithubInstallation(installationId: number): Promise<string | undefined>;
}
