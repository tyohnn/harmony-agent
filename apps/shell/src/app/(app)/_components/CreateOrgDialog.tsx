"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";

import { createOrg } from "@/lib/orgApi";
import { paths } from "@/lib/paths";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 조직 만들기(12c). 조직 고르기(`OrgSwitcher`)의 「조직 만들기」가 띄운다. 만들면 만든 사람이 소유자이고, 창구가 실은 조직 쿠키로 그 조직에 들어가 문서를 다시 읽는다.
 */
export function CreateOrgDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>조직 만들기</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        setSaving(true);
                        setError(null);
                        void createOrg(name).then((sent) =>
                        {
                            if (sent.ok)
                            {
                                window.location.assign(paths.home());

                                return;
                            }

                            setSaving(false);
                            setError(sent.error);
                        });
                    }}
                >
                    <Input aria-label="조직 이름" placeholder="예: 우리 회사" value={name} maxLength={40} autoFocus onChange={(event) => setName(event.target.value)} />
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || name.trim() === ""}>만들기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
