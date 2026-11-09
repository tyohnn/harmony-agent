import type { GithubInstallation } from "./github-installation";
import type { LedgerState } from "./ledger";
import type { GithubInstallationStore } from "./store-github";

/**
 * 메모리 장부의 깃허브 앱 설치. 열쇠는 테넌트이고, 설치 번호가 다른 테넌트에 붙어 있으면 적지 않는다(Postgres 의 유일 색인과 같은 규칙).
 */
export const memoryGithubInstallations = (state: LedgerState, save: () => void): GithubInstallationStore => ({
    getGithubInstallation: async (tenantId) =>
    {
        const row = state.githubInstallations[tenantId];

        return row === undefined ? undefined : { ...row };
    },
    saveGithubInstallation: async (installation) =>
    {
        const holder = Object.values(state.githubInstallations).find((row) => row.installationId === installation.installationId);

        if (holder !== undefined && holder.tenantId !== installation.tenantId)
        {
            return "taken";
        }

        const row: GithubInstallation = { ...installation };

        state.githubInstallations[installation.tenantId] = row;
        save();

        return { ...row };
    },
    clearGithubInstallation: async (tenantId) =>
    {
        if (state.githubInstallations[tenantId] === undefined)
        {
            return false;
        }

        delete state.githubInstallations[tenantId];
        save();

        return true;
    },
    tenantOfGithubInstallation: async (installationId) => Object.values(state.githubInstallations).find((row) => row.installationId === installationId)?.tenantId,
});
