"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@os-playground/ui/components/sheet";

import { ToolPermissions } from "@/components/apps/ToolPermissions";
import { issueText } from "@/lib/store";

import type { ConnectorPage } from "../../_lib/loadConnectors";
import { visibleTools } from "./connector-detail";

/** 스캔이 없을 때의 한 줄 안내 */
const emptyText = (page: ConnectorPage): string =>
{
    const { row } = page;

    return row.scan?.auth === "oauth" ? "로그인한 뒤에 도구를 볼 수 있어요." : row.installed ? "아직 볼 수 있는 도구가 없어요." : "연결하면 도구를 볼 수 있어요.";
};

/** 도구 권한은 연결마다 앱 번호가 달라 정책도 연결마다 선다. 연결이 여럿이면 연결 이름을 앞에 단다 */
function PermissionSections({ page }: { readonly page: ConnectorPage })
{
    const { row } = page;
    const tools = row.scan?.tools ?? [];

    return (
        <div className="flex flex-col gap-6">
            {row.connections.map(({ appId, label }) => (
                <div key={appId} className="flex flex-col gap-2">
                    {row.connections.length > 1 ? <h3 className="text-[length:var(--ui-text-sm)] text-muted-foreground">{label ?? appId}</h3> : null}
                    <ToolPermissions appId={appId} tools={tools} initial={page.permissions[appId]} />
                </div>
            ))}
        </div>
    );
}

/**
 * 본문의 「도구」: 같은 줄 오른쪽에 「내 도구 권한」(설치한 커넥터에서만), 밑에 3열 알약 칩. 칩은 읽기 전용이고 처음 열여덟 개(여섯 줄)만 보이며 「모두 보기」로 펼친다.
 * 도구 권한의 편집은 시트(`ToolPermissions`)에서만 한다. 주인에게만 스캔의 「확인할 것」이 아래에 선다.
 */
export function ConnectorTools({ page }: { readonly page: ConnectorPage })
{
    const { row } = page;
    const [expanded, setExpanded] = useState(false);
    const [managing, setManaging] = useState(false);
    const scan = row.scan;
    const listed = scan !== undefined && scan.listed;
    const { shown, hidden } = visibleTools(listed ? scan.tools : [], expanded);

    return (
        <section aria-labelledby="connector-tools" className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
                <h2 id="connector-tools" className="font-[family-name:var(--font-heading)] text-[length:var(--heading-font-size-md)]" style={{ fontWeight: "var(--ui-font-weight)" }}>도구</h2>
                {row.installed && listed ? <Button variant="secondary" onClick={() => setManaging(true)}>내 도구 권한</Button> : null}
            </div>
            {listed
                ? (
                    <>
                        <ul aria-label="도구 목록" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {shown.map((tool) => (
                                <li key={tool.name} title={tool.title ?? tool.name} className="truncate rounded-full bg-muted px-4 py-2 text-[length:var(--ui-text-sm)]">{tool.title ?? tool.name}</li>
                            ))}
                        </ul>
                        {hidden > 0 ? <div><Button variant="ghost" size="sm" onClick={() => setExpanded(true)}>모두 보기</Button></div> : null}
                    </>
                )
                : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{emptyText(page)}</p>}
            {row.mine && (scan?.issues.length ?? 0) > 0
                ? <ul aria-label="확인할 것" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)] text-muted-foreground">{scan?.issues.map((issue, index) => <li key={index}>{issueText(issue)}</li>)}</ul>
                : null}
            <Sheet open={managing} onOpenChange={setManaging}>
                <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
                    <SheetHeader>
                        <SheetTitle>내 도구 권한</SheetTitle>
                        <SheetDescription>{row.connector.name}의 도구마다 에이전트가 쓰는 방식을 정해요.</SheetDescription>
                    </SheetHeader>
                    <div className="px-[var(--surface-padding-md)] pb-6"><PermissionSections page={page} /></div>
                </SheetContent>
            </Sheet>
        </section>
    );
}
