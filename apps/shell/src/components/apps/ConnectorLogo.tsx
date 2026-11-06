import Image from "next/image";

import type { ConnectorView } from "@/lib/store";

/**
 * 커넥터의 로고 타일(스토어의 커넥터 · 설치한 앱의 목록). 운영 카탈로그는 svgl 에서 받은 로고(`public/connector-logos/`)를 흰 타일에 올린다. svgl 에 어두운 색 한 판만 있는
 * 로고(센트리)도 어두운 화면에서 보이게 하려고 타일은 테마를 따르지 않는다. 로고가 없는 커넥터(개발자가 등록한 것)는 이름의 첫 글자로 선다.
 *
 * ⚠ 로고는 꾸밈이다. 이름이 바로 옆에 서므로 대체 글을 비워 화면 읽기가 이름을 두 번 읽지 않게 한다.
 */
export function ConnectorLogo({ connector }: { readonly connector: Pick<ConnectorView, "name" | "logo"> })
{
    return connector.logo === undefined
        ? <span aria-hidden data-slot="connector-logo" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-semibold">{connector.name.slice(0, 1)}</span>
        : (
            <span aria-hidden data-slot="connector-logo" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-black/5">
                <Image src={connector.logo} alt="" width={20} height={20} unoptimized className="size-5" />
            </span>
        );
}
