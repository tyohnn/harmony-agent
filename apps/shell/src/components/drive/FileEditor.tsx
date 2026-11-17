"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";

/**
 * 파일을 쓰는 칸. 새 파일이면 경로를 함께 적고, 있는 파일이면 경로를 고정하고 내용만 고친다.
 *
 * ⚠ 저장하는 동안 버튼을 잠근다. 같은 기준 버전으로 두 번 보내면 둘째가 충돌로 돌아온다.
 */
export function FileEditor({ path, content, submit, onSave, onClose }: {
    /** 있는 파일의 경로. 비우면 새 파일이라 경로 칸이 선다 */
    readonly path?: string;
    readonly content: string;
    readonly submit: string;
    readonly onSave: (path: string, content: string) => Promise<void>;
    readonly onClose: () => void;
})
{
    const [draftPath, setDraftPath] = useState(path ?? "");
    const [draft, setDraft] = useState(content);
    const [saving, setSaving] = useState(false);

    return (
        <form
            aria-label={path === undefined ? "새 파일" : `${path} 고치기`}
            className="flex min-h-0 flex-1 flex-col gap-3"
            onSubmit={(event) =>
            {
                event.preventDefault();
                setSaving(true);
                void onSave(draftPath.trim(), draft).finally(() => setSaving(false));
            }}
        >
            {path === undefined
                ? <Input aria-label="경로" placeholder="예: 브리프/첫 원고.md" value={draftPath} onChange={(event) => setDraftPath(event.target.value)} autoFocus />
                : null}
            <Textarea aria-label="내용" className="min-h-64 flex-1 font-mono text-[length:var(--ui-text-sm)]" value={draft} onChange={(event) => setDraft(event.target.value)} autoFocus={path !== undefined} />
            <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={onClose}>닫기</Button>
                <Button type="submit" disabled={saving || draftPath.trim() === ""}>{submit}</Button>
            </div>
        </form>
    );
}
