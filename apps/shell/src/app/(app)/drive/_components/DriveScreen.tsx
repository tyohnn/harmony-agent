"use client";

import { use, useEffect, useMemo, useState } from "react";
import { Schema } from "effect";

import type { SpaceScope } from "@os-playground/agents";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";

import { DriveBrowser, DriveBrowserPending } from "@/components/drive/DriveBrowser";
import { FillScreenFrame } from "@/components/screen/ScreenFrame";
import { fetchMe } from "@/lib/meApi";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

/**
 * 드라이브. 조직 드라이브의 공간 하나(공용 · 팀 · 프로젝트 · 에이전트 · 다이렉트 메시지)를 본다. 공간은 사이드바의 드라이브 겹에서 고른다.
 *
 * ⚠ 읽지 못하는 공간은 없는 것으로 답한다(드라이브 창구의 404). 공용 공간은 조직의 사람이 쓰고 에이전트는 읽기만 한다.
 * ⚠ 에이전트 공간(`/drive/agents/<배포>`)은 조직의 사람 누구나 읽고, 쓰는 것은 조직 소유자뿐이다(보안 리뷰 2026-11-06). 소유자가 아니면
 *    만들기 · 올리기 단추를 걷고 읽기 전용이라고 알린다. 창구도 같은 판정으로 거절한다.
 *    소유자인지 읽기 전에는 칸을 그리지 않는다. 그 사이에 단추나 읽기 전용 글이 잘못 서지 않게 한다.
 * ⚠ 다이렉트 메시지 공간(`/drive/agents/<배포>/dm`)은 들어온 사람과 그 배포의 공간이다. 주소에 사람 번호가 없어 남의 DM 을 가리키지 못하고, 창구에
 *    남의 번호를 실어 부르면 없는 공간으로 답한다. 들어온 사람을 읽기 전에는 칸을 그리지 않고, 읽지 못하면 찾지 못했다고 알린다.
 * ⚠ 채널의 「파일 및 링크」는 그 채널의 공간 하나만 같은 칸으로 본다.
 */
export type DriveKind = "org" | "team" | "project" | "agent" | "dm";

const Named = Schema.Struct({ id: Schema.String, name: Schema.String });

const nameOf = async (kind: DriveKind, id: string): Promise<string | undefined> =>
{
    if (kind === "org")
    {
        return "공용";
    }

    const url = kind === "team" ? paths.teamsApi() : kind === "project" ? paths.projectsApi() : paths.instancesApi();
    const name = (await read(Schema.Array(Named), url))?.find((row) => row.id === id)?.name;

    return name === undefined || kind !== "dm" ? name : `${name} · 다이렉트 메시지`;
};

interface Viewer
{
    readonly userId: string;
    readonly owner: boolean;
}

const scopeOf = (kind: DriveKind, id: string, viewer: Viewer | undefined): SpaceScope | undefined =>
{
    switch (kind)
    {
        case "org":
            return { kind };
        case "team":
            return { kind, teamId: id };
        case "project":
            return { kind, projectId: id };
        case "agent":
            return viewer === undefined ? undefined : { kind, instanceId: id };
        case "dm":
            return viewer === undefined ? undefined : { kind, instanceId: id, userId: viewer.userId };
    }
};

export function DriveScreen({ params, kind }: { readonly params?: Promise<{ id: string }>; readonly kind: DriveKind })
{
    const id = params === undefined ? "" : use(params).id;
    const [viewer, setViewer] = useState<Viewer | "failed" | undefined>(undefined);
    const known = viewer === "failed" ? undefined : viewer;
    const space = useMemo(() => scopeOf(kind, id, known), [kind, id, known]);
    const [name, setName] = useState(kind === "org" ? "공용" : "");

    useEffect(() =>
    {
        void nameOf(kind, id).then((found) => setName(found ?? "드라이브"));
    }, [kind, id]);

    useEffect(() =>
    {
        if (kind !== "agent" && kind !== "dm")
        {
            return;
        }

        let current = true;

        void fetchMe().then((answer) =>
        {
            if (current)
            {
                setViewer(answer.kind === "ready" ? { userId: answer.me.user.id, owner: answer.me.current.role === "owner" } : "failed");
            }
        });

        return () =>
        {
            current = false;
        };
    }, [kind]);

    const readOnly = kind === "agent" && known?.owner === false;

    return (
        <FillScreenFrame title={name === "" ? <PendingText length={6} /> : name}>
            {space === undefined
                ? viewer === "failed" ? <EmptyState className="m-auto" title="이 공간을 찾지 못했어요" description="잠시 뒤 다시 열어 주세요." /> : <DriveBrowserPending className="min-h-0 flex-1" />
                : (
                    <DriveBrowser
                        space={space}
                        className="min-h-0 flex-1"
                        {...(readOnly ? { readOnly: "조직 소유자만 파일을 올리고 만들 수 있어요." } : {})}
                    />
                )}
        </FillScreenFrame>
    );
}

/** 주소의 번호를 기다리는 동안의 드라이브 화면. 같은 틀에 이름 자리와 파일 나무가 막대로 선다 */
export function DriveScreenPending()
{
    return (
        <FillScreenFrame title={<PendingText length={6} />}>
            <DriveBrowserPending className="min-h-0 flex-1" />
        </FillScreenFrame>
    );
}
