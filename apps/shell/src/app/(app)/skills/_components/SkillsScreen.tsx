"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { EmptyState } from "@os-playground/blocks/empty-state";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { MoreHorizontal, Sparkles } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { PendingFlatRows } from "@/components/screen/Pending";
import { ErrorText } from "@/components/screen/ErrorText";
import { archiveSkill, listSkills, type SkillRow } from "@/lib/attachApi";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { AppLogoView, AppSkillView, logoSrc } from "@/lib/store";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../agents/_components/labels";
import { SkillCreateDialog } from "./SkillCreateDialog";
import { SkillReviewQueue } from "./SkillReviewQueue";

/**
 * 스킬. 줄 목록 두 묶음이다(2026-11-08): 「직접 만든 스킬」(앱에 속하지 않은 조직의 스킬, 독립 스킬)과 「앱의 스킬」(설치한 앱이 묶음에 담은 것).
 * 판이 쌓이고, 사람이 올린 판은 곧바로 서며, 에이전트가 올린 판은 제안으로 사람이 정하기를 기다린다.
 *
 * ⚠ 앱에 든 스킬은 설치한 앱의 목록(`/api/apps`, 설치한 앱 화면과 같은 창구)에서 읽어 오고, 읽기 전용이라 고치는 단추가 없다.
 * ⚠ 만든 스킬의 줄에 만든 사람은 아직 없다(목록 창구가 싣지 않는다). 대신 「조직」으로 적는다.
 * ⚠ 스킬은 폴더다(2026-11-07). 폴더를 고르지 않으면 적은 `SKILL.md` 글 하나(파일을 더하면 폴더)로 만든다. 만들기 창은 `SkillCreateDialog`.
 * ⚠ 스킬은 조직 전체가 함께 본다. 스킬마다 권한을 따로 두지 않는다. 붙이는 일은 팀 · 프로젝트 · 배포의 「앱 · 스킬」에서 한다.
 */
const InstalledSkills = Schema.Struct({ id: Schema.String, name: Schema.String, logo: Schema.optionalKey(AppLogoView), skills: Schema.optionalKey(Schema.Array(AppSkillView)) });

type InstalledSkills = typeof InstalledSkills.Type;

function Group({ label, count, children }: { readonly label: string; readonly count: number | null; readonly children: ReactNode })
{
    return (
        <section aria-label={label} className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-[length:var(--ui-text-sm)] font-medium">
                {label}
                <span aria-hidden={count === null || undefined} className={`rounded-full bg-muted px-2 py-0.5 text-[length:var(--ui-text-xs)] text-muted-foreground${count === null ? " invisible" : ""}`}>{count ?? 0}</span>
            </h2>
            {children}
        </section>
    );
}

export function Row({ icon, title, tags, caption, detail, trailing }: { readonly icon: ReactNode; readonly title: ReactNode; readonly tags?: ReactNode; readonly caption?: string | undefined; readonly detail?: string; readonly trailing?: ReactNode })
{
    return (
        <div className="flex items-center gap-3 border-b border-border px-1 py-3">
            {icon}
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex flex-wrap items-center gap-2">{title}{tags}</span>
                {caption === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{caption}</span>}
                {detail === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{detail}</span>}
            </div>
            {trailing}
        </div>
    );
}

export function SkillTile()
{
    return <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Sparkles className="size-4" /></span>;
}

/** 내 항목이 오기 전의 얼굴. 묶음 머리는 서 있고(개수 자리는 비워 둔다) 줄 자리에 막대 줄이 선다. 채운 화면과 같은 틀이다 */
export function SkillsScreenPending()
{
    return (
        <div aria-busy className="flex flex-col gap-6">
            {["직접 만든 스킬", "앱의 스킬"].map((label) => (
                <Group key={label} label={label} count={null}>
                    <ul aria-label={label} data-badge-size="sm" className="flex flex-col"><PendingFlatRows /></ul>
                </Group>
            ))}
        </div>
    );
}

export function SkillsScreen()
{
    const router = useRouter();
    const now = useNowOnce();
    const [skills, setSkills] = useState<ReadonlyArray<SkillRow> | undefined | null>(null);
    const [apps, setApps] = useState<ReadonlyArray<InstalledSkills> | undefined | null>(null);
    const [creating, setCreating] = useState(false);
    const [archiving, setArchiving] = useState<SkillRow | null>(null);
    const [problem, setProblem] = useState<string | null>(null);

    const load = useCallback((): void =>
    {
        void listSkills().then(setSkills);
        void read(Schema.Array(InstalledSkills), paths.appsApi()).then(setApps);
    }, []);

    useEffect(load, [load]);

    const appSkills = (apps ?? []).flatMap((app) => (app.skills ?? []).map((skill) => ({ app, skill })));

    return (
        <>
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            <SkillReviewQueue />
            <Group label="직접 만든 스킬" count={skills?.length ?? null}>
                {skills === undefined
                    ? <ErrorText>스킬을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                    : skills?.length === 0
                        ? <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="직접 만든 스킬이 아직 없어요" description="만든 스킬은 팀 · 프로젝트 · 배포에 붙일 수 있어요." action={<Button onClick={() => setCreating(true)}>스킬 만들기</Button>} />
                        : (
                            <ul aria-label="직접 만든 스킬" data-badge-size="sm" aria-busy={skills === null || undefined} data-reveal={skills === null ? undefined : ""} className="flex flex-col">
                                {skills === null ? <PendingFlatRows /> : skills.map((skill) => (
                                    <li key={skill.id} data-skill={skill.name}>
                                        <Row
                                            icon={<SkillTile />}
                                            title={<Link href={paths.skill(skill.id)} className="font-medium hover:underline">{skill.name}</Link>}
                                            tags={(
                                                <>
                                                    {skill.pending === 0 ? null : <Badge variant="secondary">{`제안 ${skill.pending}`}</Badge>}
                                                    <Badge variant="outline">{skill.current === undefined ? "승인 전" : `v${skill.current}`}</Badge>
                                                </>
                                            )}
                                            caption={skill.description === undefined ? undefined : `조직 · ${skill.description}`}
                                            trailing={(
                                                <>
                                                    <span className="shrink-0 text-[length:var(--ui-text-sm)] text-muted-foreground">{since(skill.createdAt, now)}</span>
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${skill.name} 더 보기`} />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                                                        <DropdownMenuContent align="end">
                                                            <DropdownMenuItem onClick={() => router.push(paths.skill(skill.id))}>열기</DropdownMenuItem>
                                                            <DropdownMenuItem onClick={() => setArchiving(skill)}>보관하기</DropdownMenuItem>
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </>
                                            )}
                                        />
                                    </li>
                                ))}
                            </ul>
                        )}
            </Group>
            <Group label="앱의 스킬" count={apps === null || apps === undefined ? null : appSkills.length}>
                {apps === undefined
                    ? <ErrorText>앱의 스킬을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                    : apps !== null && appSkills.length === 0
                        ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">설치한 앱에 스킬이 없어요.</p>
                        : (
                            <ul aria-label="앱의 스킬" data-badge-size="sm" aria-busy={apps === null || undefined} className="flex flex-col">
                                {apps === null ? <PendingFlatRows /> : appSkills.map(({ app, skill }) => (
                                    <li key={`${app.id}/${skill.name}`} data-app-skill={skill.name}>
                                        <Row
                                            icon={<LogoTile name={app.name} src={logoSrc(app.logo)} />}
                                            title={<span className="font-medium">{skill.name}</span>}
                                            tags={<Badge variant="outline">앱</Badge>}
                                            caption={`${app.name} · ${skill.description}`}
                                        />
                                    </li>
                                ))}
                            </ul>
                        )}
            </Group>
            <SkillCreateDialog open={creating} onOpenChange={setCreating} onCreated={(id) => router.push(paths.skill(id))} />
            <AlertDialog open={archiving !== null} onOpenChange={(open) => { if (!open) setArchiving(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{`「${archiving?.name ?? ""}」 스킬을 보관할까요?`}</AlertDialogTitle>
                        <AlertDialogDescription>보관하면 붙인 곳에서 모두 떨어지고 새 버전도 올릴 수 없어요. 이름은 다시 쓸 수 없어요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                const target = archiving;

                                setArchiving(null);

                                if (target !== null)
                                {
                                    setProblem(null);
                                    void archiveSkill(target.id).then((sent) =>
                                    {
                                        if (!sent.ok)
                                        {
                                            setProblem(sent.error);
                                        }

                                        load();
                                    });
                                }
                            }}
                        >
                            보관하기
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
