"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";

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
import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@os-playground/ui/components/dropdown-menu";
import { Input } from "@os-playground/ui/components/input";
import { Activity, ChevronDown, FileText, Folder, Globe, List, ListOrdered, Monitor, MoreHorizontal, Share } from "@os-playground/ui/icons";
import { MobileSidebarTrigger } from "@/components/screen/MobileSidebarTrigger";

/**
 * 세션의 머리. 왼쪽에 제목과 메뉴, 오른쪽에 사이드 패널 단추 셋과 「…」 와 「공유」가 선다(실물 앱의 화면 사진).
 *
 * 제목 메뉴: 다음에서 열기 ▸ · 이름 변경 R · 링크 복사 C · 트랜스크립트 보기 ▸ · 클라우드 환경 편집 · 보관 A · 삭제 D.
 *
 * 「…」 메뉴: 백그라운드 작업(실행되는 수) · 계획. 켜 둔 사이드 패널에 ✓ 가 선다(화면 사진). 실물의 「아티팩트」는 이 창에서 뺐다(사람의 요청).
 *
 * ⚠ 첫 단추 「세션 정보」는 사이드 패널이 아니라 세션 레일을 켜고 끈다. 레일이 보이는 동안 눌린 모양(`aria-pressed`)이다. 디버그 모드에서만 선다(2026-11-17).
 *
 * ⚠ 메뉴가 열린 동안 R · C · A · D 를 누르면 그 일을 한다. 실물 메뉴가 그 키를 적어 둔다.
 * ⚠ 이벤트 사이드 패널은 이 창의 개발 도구라 실물 메뉴에 없다. 제목 메뉴의 「트랜스크립트 보기」 아래에 둔다.
 * ⚠ 「다음에서 열기」와 「클라우드 환경 편집」은 이 창에 아직 갈 곳이 없어 잠가 둔다.
 */
export type PanelKey = "changes" | "files" | "browser" | "desktop" | "background" | "plan" | "events";

export interface SessionHeaderProps
{
    readonly title: string;
    /** 이름이 오기 전. 이름 자리만 막대가 되고 머리의 프레임과 단추는 그대로 선다 */
    readonly pending?: boolean;
    readonly note?: string;
    readonly open: ReadonlySet<PanelKey>;
    /** 세션 레일이 지금 보이는가 */
    readonly rail: boolean;
    readonly backgroundCount: number;
    /** 이 컴퓨터에 브라우저가 있는가(13b). 없으면 「브라우저」 단추를 세우지 않는다 */
    readonly browser?: boolean;
    /** 이 컴퓨터에 데스크톱 화면이 있는가(2026-11-23). 없으면 「데스크톱」 단추를 세우지 않는다 */
    readonly desktop?: boolean;
    readonly onToggle: (panel: PanelKey) => void;
    /** 세션 레일을 켜고 끈다. 디버그 모드가 아니면 주지 않고, 그때는 「세션 정보」 단추가 서지 않는다 */
    readonly onToggleRail?: () => void;
    readonly onRename: (title: string) => Promise<boolean>;
    readonly onArchive: () => void;
    readonly onDelete: () => void;
    /** 다른 사람이 만든 프로젝트의 세션이다(2026-11-18). 이름 변경 · 보관 · 삭제를 세우지 않는다. 서버도 같은 규칙으로 막는다 */
    readonly viewOnly?: boolean;
}

function IconToggle({ label, active, onClick, children }: { readonly label: string; readonly active: boolean; readonly onClick: () => void; readonly children: ReactNode })
{
    return (
        <Button variant={active ? "secondary" : "ghost"} size="icon-sm" aria-label={label} aria-pressed={active} onClick={onClick}>
            {children}
        </Button>
    );
}

export function SessionHeader(props: SessionHeaderProps)
{
    const [renaming, setRenaming] = useState(false);
    const [name, setName] = useState(props.title);
    const [deleting, setDeleting] = useState(false);
    const [copied, setCopied] = useState(false);
    const [menu, setMenu] = useState(false);

    const copyLink = (): void =>
    {
        void navigator.clipboard?.writeText(window.location.href).then(() =>
        {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        }).catch(() => undefined);
    };

    const startRename = (): void =>
    {
        setName(props.title);
        setRenaming(true);
    };

    const shortcut = (event: KeyboardEvent): void =>
    {
        const actions: Readonly<Record<string, () => void>> = props.viewOnly === true ? { c: copyLink } : { r: startRename, c: copyLink, a: props.onArchive, d: () => setDeleting(true) };
        const action = actions[event.key.toLowerCase()];

        if (action !== undefined && !event.metaKey && !event.ctrlKey)
        {
            event.preventDefault();
            setMenu(false);
            action();
        }
    };

    return (
        <div data-slot="session-header" className="flex h-12 min-w-0 shrink-0 items-center gap-1 px-3">
            <MobileSidebarTrigger />
            <DropdownMenu open={menu} onOpenChange={setMenu}>
                <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="min-w-0 shrink gap-1 font-medium" aria-label="세션 메뉴" />}>
                    <span className="truncate">{props.pending === true ? <PendingText length={8} /> : props.title}</span>
                    <ChevronDown className="shrink-0" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-56" onKeyDown={shortcut}>
                    {props.viewOnly === true ? null : <DropdownMenuItem onClick={startRename}>이름 변경<DropdownMenuShortcut>R</DropdownMenuShortcut></DropdownMenuItem>}
                    <DropdownMenuItem onClick={copyLink}>링크 복사<DropdownMenuShortcut>C</DropdownMenuShortcut></DropdownMenuItem>
                    <DropdownMenuSub>
                        <DropdownMenuSubTrigger>트랜스크립트 보기</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                            <DropdownMenuItem onClick={() => props.onToggle("events")}>이벤트와 훅</DropdownMenuItem>
                        </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    {props.viewOnly === true
                        ? null
                        : (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={props.onArchive}>보관<DropdownMenuShortcut>A</DropdownMenuShortcut></DropdownMenuItem>
                                <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>삭제<DropdownMenuShortcut>D</DropdownMenuShortcut></DropdownMenuItem>
                            </>
                        )}
                </DropdownMenuContent>
            </DropdownMenu>
            {props.note === undefined ? null : <span className="shrink-0 text-[length:var(--ui-text-xs)] text-muted-foreground">{props.note}</span>}
            <div className="ml-auto flex shrink-0 items-center gap-1">
                {props.onToggleRail === undefined ? null : <IconToggle label="세션 정보" active={props.rail} onClick={props.onToggleRail}><List aria-hidden /></IconToggle>}
                <IconToggle label="변경 사항" active={props.open.has("changes")} onClick={() => props.onToggle("changes")}><FileText aria-hidden /></IconToggle>
                <IconToggle label="파일" active={props.open.has("files")} onClick={() => props.onToggle("files")}><Folder aria-hidden /></IconToggle>
                {props.browser === true ? <IconToggle label="브라우저" active={props.open.has("browser")} onClick={() => props.onToggle("browser")}><Globe aria-hidden /></IconToggle> : null}
                {props.desktop === true ? <IconToggle label="데스크톱" active={props.open.has("desktop")} onClick={() => props.onToggle("desktop")}><Monitor aria-hidden /></IconToggle> : null}
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-56">
                        <DropdownMenuCheckboxItem checked={props.open.has("background")} onCheckedChange={() => props.onToggle("background")}>
                            <Activity aria-hidden />
                            백그라운드 작업
                            {props.backgroundCount > 0
                                ? <span className="ml-auto rounded-full bg-muted px-1.5 text-[length:var(--ui-text-xs)] tabular-nums text-muted-foreground">{props.backgroundCount}</span>
                                : null}
                        </DropdownMenuCheckboxItem>
                        <DropdownMenuCheckboxItem checked={props.open.has("plan")} onCheckedChange={() => props.onToggle("plan")}>
                            <ListOrdered aria-hidden />
                            계획
                        </DropdownMenuCheckboxItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <Button variant="ghost" size="sm" onClick={copyLink}>
                    <Share data-icon="inline-start" aria-hidden />
                    {copied ? "링크를 복사했어요" : "공유"}
                </Button>
            </div>

            <Dialog open={renaming} onOpenChange={setRenaming}>
                <DialogContent>
                    <DialogHeader><DialogTitle>이름 변경</DialogTitle></DialogHeader>
                    <form
                        className="flex flex-col gap-4"
                        onSubmit={(event) =>
                        {
                            event.preventDefault();
                            void props.onRename(name).then((ok) => ok && setRenaming(false));
                        }}
                    >
                        <Input aria-label="세션 이름" value={name} autoFocus onChange={(event) => setName(event.target.value)} />
                        <DialogFooter>
                            <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>닫기</Button>
                            <Button type="submit" disabled={name.trim() === ""}>바꾸기</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <AlertDialog open={deleting} onOpenChange={setDeleting}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>세션을 삭제할까요?</AlertDialogTitle>
                        <AlertDialogDescription>대화 기록과 작업 폴더가 함께 삭제돼요. 되돌릴 수 없어요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={props.onDelete}>삭제</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
