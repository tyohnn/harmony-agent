"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";

/**
 * 링크를 붙여 넣는 칸(2026-11-06). 주소와 제목(선택)을 받아 링크 파일(`.link`)로 둔다. 이름은 제목, 없으면 주소의 호스트다.
 *
 * ⚠ 저장하는 동안 버튼을 잠근다. 주소의 검사는 호출하는 쪽(`saveLink`)과 서버가 한다.
 */
export function LinkPaste({ onSave, onClose }: { readonly onSave: (url: string, title: string) => Promise<void>; readonly onClose: () => void })
{
    const [url, setUrl] = useState("");
    const [title, setTitle] = useState("");
    const [saving, setSaving] = useState(false);

    return (
        <form
            aria-label="링크 붙여 넣기"
            className="flex flex-col gap-3"
            onSubmit={(event) =>
            {
                event.preventDefault();
                setSaving(true);
                void onSave(url.trim(), title.trim()).finally(() => setSaving(false));
            }}
        >
            <Input aria-label="주소" type="url" placeholder="https://" value={url} onChange={(event) => setUrl(event.target.value)} autoFocus />
            <Input aria-label="제목(선택)" value={title} onChange={(event) => setTitle(event.target.value)} />
            <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={onClose}>닫기</Button>
                <Button type="submit" disabled={saving || url.trim() === ""}>저장하기</Button>
            </div>
        </form>
    );
}
