import type { StoreConnectorRow } from "@/lib/store";

import type { ConnectorTools } from "../../_components/detail/DetailSections";

/**
 * 커넥터 줄을 펼친 자리의 「도구」(2026-11-17): 마지막 스캔이 읽은 도구의 수와 이름(제목이 있으면 제목). 도구 권한은 「권한」 탭에서 정하므로 그리로 가는 링크다.
 * 스캔했지만 도구를 읽지 못했으면 이유의 한 줄이고, 스캔한 적이 없으면 칸이 서지 않는다.
 */
export const toolsOf = (row: Pick<StoreConnectorRow, "scan" | "installed">, href: string | undefined): ConnectorTools | { readonly note: string } | undefined =>
{
    const scan = row.scan;

    if (scan === undefined)
    {
        return undefined;
    }

    if (!scan.listed)
    {
        return { note: scan.auth === "oauth" ? "로그인한 뒤에 볼 수 있어요." : row.installed ? "아직 볼 수 있는 도구가 없어요." : "추가하면 볼 수 있어요." };
    }

    const names = scan.tools.map((tool) => tool.title ?? tool.name);

    return href === undefined ? { names } : { names, href };
};
