"use client";

import { use, useEffect, useMemo, useState } from "react";
import { Schema } from "effect";

import type { SpaceScope } from "@os-playground/agents";

import { DriveBrowser } from "@/components/drive/DriveBrowser";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

/**
 * 드라이브. 조직 드라이브의 공간 하나(공용 · 팀 · 프로젝트)를 본다. 공간은 사이드바의 드라이브 겹에서 고른다.
 *
 * ⚠ 읽지 못하는 공간은 없는 것으로 답한다(드라이브 창구의 404). 공용 공간은 조직의 사람이 쓰고 에이전트는 읽기만 한다.
 * ⚠ 채널의 「파일 및 링크」는 그 채널의 공간 하나만 같은 칸으로 본다.
 */
const Named = Schema.Struct({ id: Schema.String, name: Schema.String });

const nameOf = async (space: SpaceScope): Promise<string | undefined> =>
{
    if (space.kind !== "team" && space.kind !== "project")
    {
        return space.kind === "org" ? "공용" : undefined;
    }

    const list = await read(Schema.Array(Named), space.kind === "team" ? paths.teamsApi() : paths.projectsApi());
    const id = space.kind === "team" ? space.teamId : space.projectId;

    return list?.find((row) => row.id === id)?.name;
};

export function DriveScreen({ params, kind }: { readonly params?: Promise<{ id: string }>; readonly kind: "org" | "team" | "project" })
{
    const id = params === undefined ? "" : use(params).id;
    const space = useMemo((): SpaceScope => (kind === "team" ? { kind, teamId: id } : kind === "project" ? { kind, projectId: id } : { kind: "org" }), [kind, id]);
    const [name, setName] = useState(kind === "org" ? "공용" : "");

    useEffect(() =>
    {
        void nameOf(space).then((found) => setName(found ?? "드라이브"));
    }, [space]);

    return (
        <ScreenFrame title={name} fill>
            <DriveBrowser space={space} className="min-h-0 flex-1" />
        </ScreenFrame>
    );
}
