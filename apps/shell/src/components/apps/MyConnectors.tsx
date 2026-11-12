"use client";

import { useCallback, useState } from "react";

import { ConnectionList } from "./ConnectionList";
import { ConnectorsTable } from "./ConnectorsTable";

/**
 * 사용자 지정 › 커넥터의 「내 항목」. 위는 설치한 커넥터의 표이고, 아래는 「앱 연결」 목록이다.
 *
 * ⚠ 표는 스토어의 커넥터로 설치한 앱만 세운다. 매니페스트로 설치한 지켜지는 앱의 내 연결과, 조직 소유자에게 보이는 배포의 에이전트 계정은
 *    아래 목록이 세운다(옛 「앱 › 내 연결」). 표에 선 앱은 목록에서 연결 단추를 빼 같은 단추가 두 번 서지 않는다(`ConnectionList` 의 `inTable`).
 * ⚠ 목록은 표가 줄을 읽은 뒤에 선다. 어느 앱이 표에 섰는지 알아야 겹치는 단추를 뺄 수 있다.
 */
export function MyConnectors({ query = "" }: { readonly query?: string })
{
    const [inTable, setInTable] = useState<ReadonlyArray<string> | null>(null);
    const onRows = useCallback((appIds: ReadonlyArray<string>) => setInTable(appIds), []);

    return (
        <div className="flex flex-col gap-8">
            <ConnectorsTable onRows={onRows} query={query} />
            {inTable === null ? null : <ConnectionList target="me" inTable={inTable} note="내 연결은 나와 에이전트의 대화에서만 써요. 채널에서는 쓰지 않아요." />}
        </div>
    );
}
