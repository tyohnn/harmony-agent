"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Sparkles } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { PendingCardRows } from "@/components/screen/Pending";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { StoreAppView } from "@/lib/store";

import { Row, SkillTile } from "./SkillsScreen";
import { expandSkills, filterSkills } from "./storeSkills";

/**
 * 스킬의 「스토어」. 스킬은 앱에 담겨 오므로 게시된 앱들의 스킬을 한 목록으로 펼친다. 줄 전체가 그 앱의 상세(스킬 탭이 열린 채)로 가고,
 * 설치는 앱으로 한다. `query` 는 스킬 이름 · 설명 · 앱 이름으로 거른다.
 */
export function SkillStore({ query = "" }: { readonly query?: string })
{
    const [apps, setApps] = useState<ReadonlyArray<StoreAppView> | undefined | null>(null);

    useEffect(() =>
    {
        void read(Schema.Array(StoreAppView), paths.storeAppsApi()).then(setApps);
    }, []);

    if (apps === undefined)
    {
        return <ErrorText>스토어의 스킬을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const all = apps === null ? [] : expandSkills(apps);
    const skills = filterSkills(all, query);

    return (
        <section aria-label="스토어의 스킬" className="flex flex-col gap-2">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">스킬은 앱에 담겨 오고, 설치는 앱으로 해요.</p>
            {apps === null
                ? <ul aria-label="스토어의 스킬 목록" aria-busy className="flex flex-col"><PendingCardRows tile /></ul>
                : all.length === 0
                    ? <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="게시된 앱에 든 스킬이 없어요" description="앱이 스킬을 담아 게시하면 여기에 모여요." />
                    : skills.length === 0
                        ? <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="찾는 스킬이 없어요" description="스킬 이름이나 앱 이름을 다르게 찾아 보세요." />
                        : (
                            <ul aria-label="스토어의 스킬 목록" data-reveal="" className="flex flex-col">
                                {skills.map((skill) => (
                                    <li key={`${skill.appSlug}/${skill.name}`} data-store-skill={skill.name}>
                                        <Link href={paths.app(skill.appSlug, "skills")} className="block rounded-lg hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring">
                                            <Row
                                                icon={<SkillTile />}
                                                title={<span className="font-medium">{skill.name}</span>}
                                                caption={`${skill.appName} 앱에 들어 있어요 · ${skill.publisher}`}
                                                detail={skill.description}
                                                trailing={skill.installed ? <Badge variant="secondary">설치됨</Badge> : undefined}
                                            />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
        </section>
    );
}
