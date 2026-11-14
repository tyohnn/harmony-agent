"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Link } from "@os-playground/ui/icons";

import { FileBrowser } from "@/components/apps/StoreAppFiles";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { addStoreSkillAction } from "@/app/(app)/_lib/skillActions";
import { paths } from "@/lib/paths";
import { SkillTile } from "@/app/(app)/skills/_components/SkillsScreen";
import type { StandalonePage } from "@/app/(app)/skills/_lib/loadSkills";

/**
 * 스토어에 게시된 독립 스킬 하나(2026-11-10). 앱의 스킬 상세와 같은 모양에서 개요 · 내용 두 탭이다. 「추가」는 그 버전을 이 조직의 독립 스킬로 복사한다
 * (조직 소유자만, 같은 이름이 있으면 거절).
 *
 * ⚠ **스킬 줄과 파일은 서버가 함께 읽어 넘긴다**(`skills/_lib/loadSkills.ts`). 읽지 못한 줄은 「찾을 수 없어요」, 읽지 못한 파일은 내용 탭에서 한 줄로 알린다.
 *    「추가」는 Server Action 이고 성공하면 추가한 스킬로 옮겨 간다(2026-11-12).
 */
export function StandaloneSkillDetail({ page }: { readonly page: StandalonePage })
{
    const router = useRouter();
    const { row, files } = page;
    const [tab, setTab] = useState("overview");
    const [adding, startTransition] = useTransition();
    const [problem, setProblem] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    if (row === undefined)
    {
        return <ScreenFrame title="스킬" back={{ label: "스킬", href: paths.skills("store") }}><ErrorText>이 스킬을 찾을 수 없어요.</ErrorText></ScreenFrame>;
    }

    const add = (): void =>
    {
        setProblem(null);
        startTransition(async () =>
        {
            const sent = await addStoreSkillAction(row.id);

            if (sent.ok)
            {
                router.push(paths.skill(sent.value.skillId));
            }
            else
            {
                setProblem(sent.error);
            }
        });
    };

    return (
        <ScreenFrame
            title={row.name}
            back={{ label: "스킬", href: paths.skills("store") }}
            actions={(
                <>
                    <Button type="button" variant="ghost" onClick={() => void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true)).catch(() => undefined)}>
                        <Link data-icon="inline-start" aria-hidden />{copied ? "복사했어요" : "링크 복사"}
                    </Button>
                    {row.added ? <Badge variant="secondary">추가됨</Badge> : <Button disabled={adding} onClick={add}>추가</Button>}
                </>
            )}
        >
            <div className="-mt-3 flex items-center gap-3">
                <SkillTile />
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{[`${row.publisherName}에서`, `v${row.version}`, row.adds === 0 ? undefined : `${row.adds}곳이 추가했어요`].filter((part) => part !== undefined).join(" · ")}</span>
            </div>
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            <Tabs value={tab} onValueChange={(next) => setTab(String(next))}>
                <TabsList variant="line">
                    <TabsTrigger value="overview">개요</TabsTrigger>
                    <TabsTrigger value="contents">내용</TabsTrigger>
                </TabsList>
                <TabsContent value="overview">
                    <div className="flex flex-col gap-6 pt-6">
                        <p>{row.description}</p>
                        {row.categories.length === 0 ? null : <section aria-label="카테고리" className="flex flex-col gap-2"><h2 className="text-[length:var(--ui-text-sm)] text-muted-foreground">카테고리</h2><div className="flex flex-wrap gap-2">{row.categories.map((category) => <Badge key={category} variant="secondary">{category}</Badge>)}</div></section>}
                    </div>
                </TabsContent>
                <TabsContent value="contents">
                    {files === undefined ? <ErrorText>파일을 읽지 못했어요. 새로고침해 주세요.</ErrorText> : <FileBrowser files={files.files} versionLabel={`${files.name} v${files.version} · 현재 버전`} />}
                </TabsContent>
            </Tabs>
        </ScreenFrame>
    );
}
