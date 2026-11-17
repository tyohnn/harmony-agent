"use client";

import { readCategories } from "@os-playground/apps";

import { paths } from "@/lib/paths";
import { logoSrc } from "@/lib/store";

import { authMeta, dateLabel, hostOf } from "../../_components/appMeta";
import { EntryGrid } from "../../_components/AppsIndex";
import { CategoryChips, DetailSection, DeveloperValue, meta, MetaList, MoreLinks, OverviewColumns, safetyLine } from "../../_components/detail/AppDetail";
import { MyConnection } from "../../_components/detail/Connections";
import { ConnectorSection, SkillSection } from "../../_components/detail/DetailSections";
import { storeEntries } from "../../_components/storeEntries";
import { filesOf, signInLabel, skillEntryPath } from "../_lib/appDetail";
import type { AppDetail } from "../_lib/loadAppDetail";

import { ConnectorRowState } from "./ConnectorRowState";

/**
 * 스토어 앱과 스토어의 독립 스킬의 개요(7c-4 · 2026-11-10, 2026-11-17 에 앱 상세의 탭으로 옮겼다).
 *
 * - 스토어 앱: 설명 · 예시 프롬프트, 본문 칸의 「커넥터」(앱의 서버와 조직 전체 연결) · 「스킬」(누르면 「파일」 탭의 그 스킬), 오른쪽 칸의 만든 곳 · 안전과 접근 · 인증 · 분류 · 버전 ·
 *   게시일(스킬 탐색에서 왔으면 이 조직의 최근 30일 사용 현황), 맨 밑의 「관련 앱」.
 * - 독립 스킬: 설명, 빈 「커넥터」와 이 스킬 하나의 「스킬」, 오른쪽 칸의 만든 곳 · 분류 · 버전 · 게시일 · 추가한 곳.
 */
export type Usage = { readonly adopters: number; readonly runs: number } | undefined;

function UsageMeta({ value }: { readonly value: number | undefined })
{
    return <span>{value ?? "—"}<span className="ml-1 text-muted-foreground">최근 30일</span></span>;
}

export function StoreOverview({ detail, usage, fromSkills }: { readonly detail: Extract<AppDetail, { readonly kind: "store" }>; readonly usage: Usage; readonly fromSkills: boolean })
{
    const { row, connection, related, mine } = detail.page;
    const { read: app } = row;
    const host = hostOf(app.server.url);
    const categories = readCategories(app);
    const shownCategories = categories.length === 0 && app.category !== undefined ? [app.category] : categories;
    const connectable = row.installed !== undefined && !row.installed.outdated;
    const hasFiles = filesOf(detail) !== undefined;
    const others = storeEntries({ apps: related, connectors: [], logoOf: (entry) => logoSrc(entry.logo), hrefOf: paths.app }).slice(0, 4);

    return (
        <>
            {app.description === undefined && app.longDescription === undefined ? null : <p>{app.longDescription ?? app.description}</p>}
            {app.prompts.length === 0
                ? null
                : (
                    <section aria-labelledby="app-prompts" className="flex flex-col gap-2">
                        <h2 id="app-prompts" className="font-medium">예시 프롬프트</h2>
                        <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">{app.prompts.map((prompt) => <li key={prompt}>「{prompt}」</li>)}</ul>
                    </section>
                )}
            <OverviewColumns
                main={(
                    <>
                        <ConnectorSection
                            rows={[{
                                key: app.server.name,
                                name: app.server.name,
                                logo: logoSrc(row.logo),
                                state: <ConnectorRowState appId={row.listing.slug} name={app.server.name} info={connection} added={connectable} />,
                                url: app.server.url,
                                signIn: signInLabel(connectable ? connection : undefined),
                                mine: connectable && mine !== undefined ? <MyConnection appId={row.listing.slug} appName={app.displayName} mine={mine} /> : undefined,
                                defaultOpen: connectable,
                            }]}
                        />
                        <SkillSection rows={app.skills.map((skill) => ({ key: skill.name, name: skill.name, description: skill.description, ...(hasFiles ? { href: paths.appFiles(detail.id, skillEntryPath(skill.name)) } : {}) }))} />
                    </>
                )}
                aside={(
                    <MetaList
                        entries={[
                            meta("개발사", <DeveloperValue name={row.publisherName} verified />),
                            meta("안전과 접근", safetyLine(host)),
                            meta("인증", connectable ? authMeta(connection) : undefined),
                            shownCategories.length === 0 ? undefined : meta("분류", <CategoryChips items={shownCategories} />),
                            meta("버전", app.version),
                            meta("게시일", dateLabel(row.listing.publishedAt)),
                            fromSkills ? meta("사용한 사람", <UsageMeta value={usage?.adopters} />) : undefined,
                            fromSkills ? meta("실행 횟수", <UsageMeta value={usage?.runs} />) : undefined,
                            meta("더 알아보기", (
                                <MoreLinks
                                    links={[
                                        { label: "개발사 웹사이트", href: app.websiteUrl },
                                        { label: "지원", href: app.supportEmail === undefined ? undefined : `mailto:${app.supportEmail}` },
                                        { label: "개인정보 처리방침", href: app.privacyPolicyUrl },
                                        { label: "이용약관", href: app.termsUrl },
                                    ]}
                                />
                            )),
                        ]}
                    />
                )}
            />
            {others.length === 0 ? null : <DetailSection title="관련 앱"><EntryGrid label="관련 앱" entries={others} /></DetailSection>}
        </>
    );
}

export function StandaloneOverview({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "standalone" }> })
{
    const { row } = detail;

    return (
        <>
            <p>{row.description}</p>
            <OverviewColumns
                main={(
                    <>
                        <ConnectorSection rows={[]} />
                        <SkillSection rows={[{ key: row.id, name: row.name, description: row.description, ...(filesOf(detail) === undefined ? {} : { href: paths.appFiles(detail.id, skillEntryPath(row.name)) }) }]} />
                    </>
                )}
                aside={(
                    <MetaList
                        entries={[
                            meta("개발사", <DeveloperValue name={row.publisherName} verified />),
                            meta("안전과 접근", safetyLine(undefined)),
                            row.categories.length === 0 ? undefined : meta("분류", <CategoryChips items={row.categories} />),
                            meta("버전", `v${row.version}`),
                            meta("게시일", dateLabel(row.publishedAt)),
                            row.adds === 0 ? undefined : meta("추가한 곳", `${row.adds}곳`),
                        ]}
                    />
                )}
            />
        </>
    );
}
