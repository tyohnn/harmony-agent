"use client";

import { useCallback, useEffect, useReducer, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";

import { GUARD_IDLE, guardReducer, interceptedDestination } from "./unsaved";

/**
 * 저장하지 않은 변경 사항이 있을 때 화면을 떠나려 하면 묻는다(Console 의 「Unsaved changes」).
 *
 * - 안쪽 링크(사이드바 포함)의 누름은 문서 맨 앞(캡처)에서 가로채 목적지를 들고 확인 다이얼로그를 연다.
 * - 코드의 이동은 `push` 를 거친다. 바꾼 것이 없거나 `allow` 한 뒤면 그냥 간다.
 * - 새로 고침 · 탭 닫기는 브라우저의 확인 창(`beforeunload`)이 맡는다. 문구는 브라우저가 정한다.
 *
 * ⚠ 저장이나 만들기가 끝나 스스로 이동하기 전에는 `allow()` 를 호출한다. 상태 갱신이 늦어 바뀐 것이 남은 채로 보이기 때문이다.
 * ⚠ 브라우저의 뒤로 가기는 가로채지 않는다(앱 라우터가 기록을 직접 다룬다).
 */
export interface UnsavedGuard
{
    /** 코드로 이동할 때 쓴다. 바꾼 것이 있으면 확인 다이얼로그를 연다 */
    readonly push: (href: string) => void;
    /** 이제부터 떠나도 묻지 않는다(저장 끝, 만들기 끝) */
    readonly allow: () => void;
    /** 화면 어딘가에 둘 확인 다이얼로그 */
    readonly dialog: ReactNode;
}

export function useUnsavedGuard(dirty: boolean): UnsavedGuard
{
    const router = useRouter();
    const [state, dispatch] = useReducer(guardReducer, GUARD_IDLE);
    const dirtyRef = useRef(dirty);
    const allowed = useRef(false);

    useEffect(() =>
    {
        dirtyRef.current = dirty;

        // 다시 바뀌면 허락을 거둔다
        if (dirty)
        {
            allowed.current = false;
        }
    }, [dirty]);

    useEffect(() =>
    {
        const onClick = (event: MouseEvent): void =>
        {
            const anchor = event.target instanceof Element ? event.target.closest("a") : null;
            const destination = anchor === null || !dirtyRef.current || allowed.current
                ? undefined
                : interceptedDestination({
                    dirty: true,
                    href: anchor.getAttribute("href"),
                    target: anchor.getAttribute("target"),
                    download: anchor.hasAttribute("download"),
                    button: event.button,
                    modified: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
                    defaultPrevented: event.defaultPrevented,
                    current: new URL(window.location.href),
                });

            if (destination !== undefined)
            {
                // ⚠ 앱 라우터의 링크도 막으려면 React 의 뿌리 처리기에 닿기 전에 멈춰야 한다
                event.preventDefault();
                event.stopImmediatePropagation();
                dispatch({ kind: "ask", href: destination });
            }
        };
        const onUnload = (event: BeforeUnloadEvent): void =>
        {
            if (dirtyRef.current && !allowed.current)
            {
                event.preventDefault();
            }
        };

        document.addEventListener("click", onClick, true);
        window.addEventListener("beforeunload", onUnload);

        return () =>
        {
            document.removeEventListener("click", onClick, true);
            window.removeEventListener("beforeunload", onUnload);
        };
    }, []);

    const allow = useCallback((): void =>
    {
        allowed.current = true;
    }, []);

    const push = useCallback((href: string): void =>
    {
        if (dirtyRef.current && !allowed.current)
        {
            dispatch({ kind: "ask", href });

            return;
        }

        router.push(href);
    }, [router]);

    const leave = (): void =>
    {
        const href = state.pending;

        allowed.current = true;
        dispatch({ kind: "leave" });

        if (href !== null)
        {
            router.push(href);
        }
    };

    const dialog = (
        <AlertDialog open={state.pending !== null} onOpenChange={(open) => { if (!open) { dispatch({ kind: "stay" }); } }}>
            <AlertDialogContent size="sm">
                <AlertDialogHeader>
                    <AlertDialogTitle>저장하지 않은 변경 사항</AlertDialogTitle>
                    <AlertDialogDescription>이 화면을 나가면 바꾼 내용이 사라져요.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    {/* 머무르기가 먼저 포커스를 받는다. 실수로 엔터를 눌러도 내용을 잃지 않는다 */}
                    <AlertDialogCancel autoFocus>머무르기</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={leave}>나가기</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );

    return { push, allow, dialog };
}
