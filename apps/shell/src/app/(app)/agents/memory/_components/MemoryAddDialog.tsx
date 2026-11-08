"use client";

import { useState } from "react";

import { MEMORY_FILE_BYTES } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";
import { Label } from "@os-playground/ui/components/label";
import { Textarea } from "@os-playground/ui/components/textarea";
import { toast } from "@os-playground/ui/components/toast";
import { Plus } from "@os-playground/ui/icons";

import { FieldError } from "@/components/form/FieldError";
import { writeFile } from "@/lib/driveApi";
import { drivePathOf, sizeText, storeSpace } from "@/lib/memoryStoresApi";

/**
 * 「메모리 넣기」 창. 경로(`/` 로 시작)와 내용을 받아 저장소에 새 메모리를 쓴다.
 *
 * ⚠ 같은 경로에 파일이 있으면 덮지 않고 알린다(처음 쓰는 파일의 기준 판은 0 이라 드라이브가 충돌로 답한다).
 * ⚠ 드라이브가 메모리 파일에 요구하는 것(이름 · 설명이 든 머리글)은 쓰는 쪽의 판정이 알려 준다. 틀리면 그 까닭을 그대로 보인다.
 */
export function MemoryAddDialog({ id, onAdded }: { readonly id: string; readonly onAdded: (drivePath: string) => void })
{
    const [open, setOpen] = useState(false);
    const [path, setPath] = useState("/");
    const [content, setContent] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const drivePath = drivePathOf(path);
    const over = new TextEncoder().encode(content).length > MEMORY_FILE_BYTES;

    const submit = async (): Promise<void> =>
    {
        if (drivePath === undefined)
        {
            setError("경로는 /로 시작해야 해요. 예: /notes/team.md");

            return;
        }

        setSaving(true);

        const saved = await writeFile(storeSpace(id), { path: drivePath, content, baseVersion: 0 });

        setSaving(false);

        if (saved.kind === "written")
        {
            toast.add({ title: "메모리를 넣었어요", type: "success" });
            setOpen(false);
            setPath("/");
            setContent("");
            setError(null);
            onAdded(drivePath);
        }
        else
        {
            setError(saved.kind === "conflict" ? "이미 있는 경로예요. 그 파일을 열어 고쳐 주세요." : saved.kind === "failed" ? saved.error : "바뀐 것이 없어요.");
        }
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger render={<Button />}><Plus data-icon="inline-start" aria-hidden />메모리 넣기</DialogTrigger>
            <DialogContent>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        void submit();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>메모리 넣기</DialogTitle>
                        <DialogDescription>에이전트가 읽을 메모리를 직접 적어 넣어요.</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="memory-path">경로</Label>
                        <Input id="memory-path" placeholder="/notes/team.md" className="font-mono" value={path} onChange={(event) => { setPath(event.target.value); setError(null); }} autoFocus />
                    </div>
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="memory-content">내용</Label>
                        <Textarea id="memory-content" className="min-h-40 font-mono text-[length:var(--ui-text-sm)]" value={content} onChange={(event) => { setContent(event.target.value); setError(null); }} />
                        <span className={`text-[length:var(--ui-text-sm)] ${over ? "text-destructive" : "text-muted-foreground"}`}>{sizeText(new TextEncoder().encode(content).length)} / {sizeText(MEMORY_FILE_BYTES)}</span>
                    </div>
                    {error === null ? null : <FieldError id="memory-add-error">{error}</FieldError>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || over || drivePath === undefined || content.trim() === ""}>넣기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
