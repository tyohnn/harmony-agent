"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import { categoryChip } from "@os-playground/apps";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { ArrowRight, Check, Plus, Sparkles } from "@os-playground/ui/icons";

import { LogoTile, LogoTilePending } from "@/components/apps/LogoTile";
import { ErrorText } from "@/components/screen/ErrorText";
import { PendingFlatRows } from "@/components/screen/Pending";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { logoSrc, StandaloneSkillView, StoreAppView, StoreSkillUsage } from "@/lib/store";
import { viewQuery, type ViewParams } from "@/components/customize/view";

import { Row, SkillTile } from "./SkillsScreen";
import { EXPLORE_LIMIT, exploreSections, expandSkills, expandStandalone, featured, filterByCategory, filterSkills, sortSkills, withPopularity, type StoreSkill, type StoreSort } from "./storeSkills";

/**
 * 스킬의 「탐색」(실물 Claude 의 Skills › 탐색). 스킬은 앱에 담겨 오므로 게시된 앱들의 스킬을 한 목록으로 펼치고, 「+」는 그 앱의 상세로 간다(설치는 앱으로 한다).
 *
 * ⚠ 세 모양이다. 처음 화면은 묶음(「새 Skills」 · 「가장 많이 설치된 Skills」)마다 카드 여섯 장과 「모두 보기 →」이고,
 *    `?section=` 이 있으면 그 묶음 하나를 줄 목록으로 펼치며, 검색 · 정렬을 쓰면 묶음 없이 결과 카드 전체다.
 * ⚠ 카드와 줄은 겹쳐 놓은 링크 하나가 카드 전체를 누르게 하고(`after:absolute after:inset-0`), 「+」는 그 뒤에 그려 위로 올린다. 링크 안에 링크를 두지 않는다.
 */
const sectionTitle = (key: "new" | "popular"): string => (key === "new" ? "새 Skills" : "가장 많이 설치된 Skills");

/** 줄이 가는 상세. 앱의 스킬은 앱 상세를 스킬의 모양으로, 독립 스킬은 게시 줄의 상세다 */
const hrefOf = (skill: StoreSkill): string => (skill.kind === "standalone" ? paths.storeStandalone(skill.appSlug) : paths.storeSkill(skill.appSlug));

const byline = (skill: StoreSkill): string => (skill.installs > 0 ? `제작: ${skill.publisher} · ${skill.installs.toLocaleString("ko-KR")}회 설치` : `제작: ${skill.publisher}`);

function Tile({ skill }: { readonly skill: StoreSkill })
{
    return skill.logo === undefined ? <SkillTile /> : <LogoTile name={skill.appName} src={logoSrc(skill.logo)} />;
}

function AddButton({ skill }: { readonly skill: StoreSkill })
{
    return skill.installed
        ? <span role="img" aria-label="설치됨" className="relative flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground"><Check className="size-4" aria-hidden /></span>
        : <Button variant="outline" size="icon" className="relative shrink-0" aria-label={`${skill.name} 추가`} nativeButton={false} render={<Link href={hrefOf(skill)} />}><Plus aria-hidden /></Button>;
}

function SkillCard({ skill }: { readonly skill: StoreSkill })
{
    return (
        <li data-store-skill={skill.name}>
            <Card className="relative h-full flex-row items-start gap-3 px-4 py-4 hover:bg-muted/50 focus-within:outline-2 focus-within:outline-ring">
                <Tile skill={skill} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Link href={hrefOf(skill)} className="font-medium after:absolute after:inset-0 focus-visible:outline-none">{skill.name}</Link>
                    <span className="line-clamp-2 text-[length:var(--ui-text-sm)] text-muted-foreground">{skill.description}</span>
                    <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{byline(skill)}</span>
                </div>
                <AddButton skill={skill} />
            </Card>
        </li>
    );
}

function CardGrid({ label, skills }: { readonly label: string; readonly skills: ReadonlyArray<StoreSkill> })
{
    return (
        <ul aria-label={label} data-reveal="" className="grid gap-3 sm:grid-cols-2">
            {skills.map((skill) => <SkillCard key={`${skill.kind}/${skill.appSlug}`} skill={skill} />)}
        </ul>
    );
}

/** 줄 이름 옆의 카테고리 칩: 첫 카테고리와 나머지 수 */
function CategoryChips({ categories }: { readonly categories: ReadonlyArray<string> })
{
    const chip = categoryChip(categories);

    return chip === undefined ? null : <><Badge variant="outline">{chip.first}</Badge>{chip.more === 0 ? null : <Badge variant="outline">{`+${chip.more}`}</Badge>}</>;
}

function RowList({ label, skills }: { readonly label: string; readonly skills: ReadonlyArray<StoreSkill> })
{
    return (
        <ul aria-label={label} data-reveal="" className="flex flex-col">
            {skills.map((skill) => (
                <li key={`${skill.kind}/${skill.appSlug}`} data-store-skill={skill.name} className="relative rounded-lg hover:bg-muted/50 focus-within:outline-2 focus-within:outline-ring">
                    <Row
                        icon={<Tile skill={skill} />}
                        title={<Link href={hrefOf(skill)} className="font-medium after:absolute after:inset-0 focus-visible:outline-none">{skill.name}</Link>}
                        tags={<CategoryChips categories={skill.categories} />}
                        caption={`${skill.publisher}에서 · ${skill.description}`}
                        trailing={skill.installed
                            ? <span className="px-2 text-[length:var(--ui-text-sm)] text-muted-foreground">설치됨</span>
                            : <Button variant="secondary" size="sm" className="relative" nativeButton={false} render={<Link href={hrefOf(skill)} />}>추가</Button>}
                    />
                </li>
            ))}
        </ul>
    );
}

/** 탐색 맨 위의 추천 배너. 설치 수 1위(설치하지 않은 것)를 큰 카드로 보이고 「추가」는 그 앱의 상세로 간다 */
function FeaturedBanner({ skill }: { readonly skill: StoreSkill })
{
    return (
        <section aria-label="추천" className="relative flex items-center justify-between gap-6 rounded-2xl bg-emerald-950/60 px-8 py-8 text-emerald-50">
            <div className="flex min-w-0 flex-col items-start gap-2">
                <span className="text-[length:var(--ui-text-sm)] opacity-80">{`From ${skill.publisher}`}</span>
                <h2 className="text-[length:var(--ui-text-2xl)] font-medium">{skill.name}</h2>
                <p className="line-clamp-2 max-w-2xl text-[length:var(--ui-text-sm)] opacity-90">{skill.description}</p>
                <Button variant="secondary" size="sm" className="relative mt-2" nativeButton={false} render={<Link href={hrefOf(skill)} />}>추가</Button>
            </div>
            <Link href={hrefOf(skill)} aria-label={`${skill.name} 보기`} className="absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-ring" />
            <div aria-hidden className="hidden shrink-0 sm:block">{skill.logo === undefined ? <SkillTile /> : <LogoTile name={skill.appName} src={logoSrc(skill.logo)} />}</div>
        </section>
    );
}

/** 처음 화면이 오기 전의 얼굴. 묶음 머리와 같은 크기의 카드 두 열이 막대로 선다 */
export function SkillExplorePending()
{
    return (
        <div aria-busy className="flex flex-col gap-8">
            {[0, 1].map((group) => (
                <section key={group} className="flex flex-col gap-3">
                    <h2 className="text-[length:var(--ui-text-base)] font-medium"><PendingText length={8} /></h2>
                    <ul aria-hidden className="grid gap-3 sm:grid-cols-2">
                        {[6, 9, 7, 5].map((length, index) => (
                            <li key={index}>
                                <Card className="flex-row items-start gap-3 px-4 py-4">
                                    <LogoTilePending />
                                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="font-medium"><PendingText length={length} /></span>
                                        <span className="text-[length:var(--ui-text-sm)]"><PendingText length={length * 3} /></span>
                                        <span className="text-[length:var(--ui-text-sm)]"><PendingText length={length * 2} /></span>
                                    </span>
                                </Card>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}

export function SkillExplore({ params, pathname }: { readonly params: ViewParams; readonly pathname: string })
{
    const [apps, setApps] = useState<ReadonlyArray<StoreAppView> | undefined | null>(null);
    const [standalone, setStandalone] = useState<ReadonlyArray<StandaloneSkillView>>([]);
    const [popularity, setPopularity] = useState<Readonly<Record<string, number>>>({});
    const sort: StoreSort = params.sort ?? "installs";

    useEffect(() =>
    {
        void read(Schema.Array(StoreAppView), paths.storeAppsApi()).then(setApps);
        void read(Schema.Array(StandaloneSkillView), paths.storeStandaloneListApi()).then((found) => setStandalone(found ?? []));
        void read(StoreSkillUsage, paths.storeSkillUsageApi()).then((found) => setPopularity(found?.popularity ?? {}));
    }, []);

    if (apps === undefined)
    {
        return <ErrorText>스토어의 스킬을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    if (apps === null)
    {
        return params.section === undefined ? <SkillExplorePending /> : <ul aria-label="스토어의 스킬 목록" aria-busy className="flex flex-col"><PendingFlatRows /></ul>;
    }

    const published = withPopularity([...expandSkills(apps), ...expandStandalone(standalone)], popularity);
    const all = filterByCategory(published, params.category);
    const searching = params.query.trim() !== "" || params.sort !== undefined || params.category !== undefined;

    if (published.length === 0)
    {
        return <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="게시된 스킬이 없어요" description="앱이나 조직이 스킬을 게시하면 여기에 모여요." />;
    }

    const empty = <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="찾는 스킬이 없어요" description="이름이나 카테고리를 다르게 골라 보세요." />;

    if (params.section !== undefined)
    {
        const section = exploreSections(all).find((each) => each.key === params.section);
        const rows = filterSkills(params.sort === undefined ? section?.all ?? [] : sortSkills(section?.all ?? [], sort), params.query);

        return rows.length === 0 ? empty : <RowList label="스토어의 스킬 목록" skills={rows} />;
    }

    if (searching)
    {
        const rows = sortSkills(filterSkills(all, params.query), sort);

        return rows.length === 0 ? empty : <CardGrid label="스토어의 스킬 목록" skills={rows} />;
    }

    const banner = featured(all);

    return (
        <div className="flex flex-col gap-8">
            {banner === undefined ? null : <FeaturedBanner skill={banner} />}
            {exploreSections(all).map((section) => (
                <section key={section.key} aria-label={section.title} className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                        <h2 className="text-[length:var(--ui-text-base)] font-medium">{section.title}</h2>
                        {section.all.length <= EXPLORE_LIMIT
                            ? null
                            : <Link href={`${pathname}${viewQuery({ ...params, section: section.key })}`} className="flex items-center gap-1 text-[length:var(--ui-text-sm)] hover:underline">모두 보기<ArrowRight className="size-4" aria-hidden /></Link>}
                    </div>
                    <CardGrid label={`${section.title} 목록`} skills={section.all.slice(0, EXPLORE_LIMIT)} />
                </section>
            ))}
        </div>
    );
}

export { sectionTitle };
