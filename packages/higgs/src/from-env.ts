import type { HiggsSpaces } from "@os-playground/agents";

import { postgresHiggsStore } from "./postgres-store";
import { higgsSpaces } from "./spaces";

/**
 * 앱이 커널에 넣을 Higgs(`installHiggs`). 저장의 `chooseLedger` 와 같은 자리다.
 *
 * `DATABASE_URL` 이 있으면 그 DB 의 `higgs` 스키마에 두고, 없으면 넣지 않는다. 파일 DB 로 띄운 창에서 메모리에 두면 서버를 다시 띄울 때
 * 프로젝트 공간이 사라지므로 그때는 native 로 남는다. 드라이브 이름의 머리는 `HIGGS_DRIVE_PREFIX` 이고 없으면 비운다. DB 가 배포마다 따로라
 * 머리로 가를 일이 없다.
 */
export const higgsFromEnv = (env: Readonly<Record<string, string | undefined>>): { readonly spaces: HiggsSpaces; readonly prefix: string } | undefined =>
{
    const url = env.DATABASE_URL;

    if (url === undefined || url === "")
    {
        return undefined;
    }

    return { spaces: higgsSpaces({ store: postgresHiggsStore(url) }), prefix: env.HIGGS_DRIVE_PREFIX ?? "" };
};
