"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Link } from "@os-playground/ui/icons";

import { FileBrowser } from "@/components/apps/StoreAppFiles";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { read, send } from "@/lib/request";
import { StandaloneSkillView } from "@/lib/store";
import { SkillTile } from "@/app/(app)/skills/_components/SkillsScreen";

/**
 * 스토어에 게시된 독립 스킬 하나(2026-11-10). 앱의 스킬 상세와 같은 모양에서 개요 · 내용 두 탭이다. 「추가」는 그 판을 이 조직의 독립 스킬로 복사한다
 * (조직 소유자만, 같은 이름이 있으면 거절).
 */
const Files = Schema.Struct({ name: Schema.String, version: Schema.Number, files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })) });
const Added = Schema.Struct({ skillId: Schema.String });

export function StandaloneSkillDetail({ id }: { readonly id: string })
{
    const router = useRouter();
    const [row, setRow] = useState<StandaloneSkillView | undefined | null>(null);
    const [files, setFiles] = useState<typeof Files.Type | undefined | null>(null);
    const [tab, setTab] = useState("overview");
    const [adding, setAdding] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() =>
    {
        void read(Schema.Array(StandaloneSkillView), paths.storeStandaloneListApi()).then((rows) => setRow(rows === undefined ? undefined : rows.find((each) => each.id === id)));
        void read(Files, `${paths.storeStandaloneApi(id)}/files`).then(setFiles);
    }, [id]);

    if (row === null)
    {
        return <ScreenFrame title="스킬" back={{ label: "Skills", href: paths.skills("store") }}><span aria-busy className="text-[length:var(--ui-text-sm)] text-muted-foreground">불러오는 중이에요.</span></ScreenFrame>;
    }

    if (row === undefined)
    {
        return <ScreenFrame title="스킬" back={{ label: "Skills", href: paths.skills("store") }}><ErrorText>이 스킬을 찾을 수 없어요.</ErrorText></ScreenFrame>;
    }

    const add = (): void =>
    {
        setAdding(true);
        setProblem(null);
        void send(Added, `${paths.storeStandaloneApi(id)}/add`, { method: "POST" }).then((sent) =>
        {
            setAdding(false);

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
            back={{ label: "Skills", href: paths.skills("store") }}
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
                    {files === undefined ? <ErrorText>파일을 읽지 못했어요.</ErrorText> : files === null ? null : <FileBrowser files={files.files} versionLabel={`${files.name} v${files.version} · 현재 버전`} />}
                </TabsContent>
            </Tabs>
        </ScreenFrame>
    );
}
