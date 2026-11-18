"use client";

import { chosenApps, withAppChosen, type AgentConfig } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Plus, X } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import type { AppCatalogRow } from "@/lib/appCatalog";
import { logoSrc } from "@/lib/store";

/**
 * 구성 › 앱(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`). 에이전트가 쓰는 조직의 설치한 앱이다.
 * 옛 「MCP 서버 추가」 · 「커스텀 도구 추가」 · 「Skill 선택」을 이 칸 하나로 합쳤다. 스킬 · 커넥터 · 플러그인은 모두 앱이다.
 *
 * ⚠ **앱 카드는 이름 · 아이콘 · 그 앱이 내놓는 도구와 스킬의 이름만 보인다.** 주소 · 버전 · 자격 증명 · 도구 권한은 에이전트 정의에 적지 않는다.
 *    도구 권한은 배포된 에이전트의 「도구 권한」 탭이, 연결은 앱 화면이 맡는다.
 * ⚠ 앱 칸이 없는 옛 에이전트 정의는 설치한 앱을 모두 싣는다. 그래서 처음에는 설치한 앱이 모두 카드로 서고, 하나를 빼면 나머지를 적은 앱 칸이 선다(`withAppChosen`).
 * ⚠ 에이전트 정의에 적혔지만 조직이 설치하지 않은 앱은 「설치하지 않은 앱」 카드로 서고 세션에는 실리지 않는다.
 */
type Change = (next: AgentConfig) => void;

const SMALL = "text-[length:var(--ui-text-sm)]";

function Names({ label, names }: { readonly label: string; readonly names: ReadonlyArray<string> })
{
    return (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className={`${SMALL} text-muted-foreground`}>{label}</span>
            {names.map((name) => <span key={name} className="font-mono text-[length:var(--ui-text-xs)]">{name}</span>)}
        </div>
    );
}

export function AppsSection({ config, installed, readOnly, onChange }: { readonly config: AgentConfig; readonly installed: ReadonlyArray<AppCatalogRow>; readonly readOnly: boolean; readonly onChange: Change })
{
    const ids = installed.map((app) => app.appId);
    const chosen = chosenApps(config, ids);
    const addable = installed.filter((app) => !chosen.includes(app.appId));

    return (
        <div className="flex flex-col gap-3">
            {chosen.length === 0 ? <p className={`${SMALL} text-muted-foreground`}>아직 앱이 없어요.</p> : null}
            <ul aria-label="앱" className="flex flex-col gap-2">
                {chosen.map((appId) =>
                {
                    const app = installed.find((row) => row.appId === appId);

                    return (
                        <li key={appId}>
                            <Card data-slot="app-card" aria-label={app?.name ?? appId} className="flex-row items-start gap-3 px-4 py-3">
                                <LogoTile name={app?.name ?? appId} src={logoSrc(app?.logo)} />
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <span className="font-medium">{app?.name ?? appId}</span>
                                    {app === undefined
                                        ? <span className={`${SMALL} text-muted-foreground`}>조직에 설치하지 않은 앱이에요. 대화에 실리지 않아요.</span>
                                        : (
                                            <>
                                                {app.toolsRead
                                                    ? (app.tools.length === 0 ? null : <Names label="도구" names={app.tools.map((tool) => tool.name)} />)
                                                    : <span className={`${SMALL} text-muted-foreground`}>도구 목록을 읽지 못했어요.</span>}
                                                {app.skills.length === 0 ? null : <Names label="스킬" names={app.skills} />}
                                            </>
                                        )}
                                </div>
                                <Button type="button" variant="ghost" size="icon-sm" aria-label={`${app?.name ?? appId} 빼기`} disabled={readOnly} onClick={() => onChange(withAppChosen(config, appId, false, ids))}><X aria-hidden /></Button>
                            </Card>
                        </li>
                    );
                })}
            </ul>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button type="button" variant="ghost" className="w-fit" disabled={readOnly || addable.length === 0} />}>
                    <Plus data-icon="inline-start" aria-hidden />
                    앱 추가
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    {addable.map((app) => <DropdownMenuItem key={app.appId} onClick={() => onChange(withAppChosen(config, app.appId, true, ids))}>{app.name}</DropdownMenuItem>)}
                </DropdownMenuContent>
            </DropdownMenu>
            {installed.length === 0 ? <p className={`${SMALL} text-muted-foreground`}>조직에 설치한 앱이 없어요. 앱 스토어에서 설치하면 여기서 더할 수 있어요.</p> : null}
        </div>
    );
}
