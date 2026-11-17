"use client";

import { useEffect, useState } from "react";
import { Schema } from "effect";

import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

/** 컴퓨터 칸의 「선택한 앱만」이 선택할 수 있는 설치한 앱. 읽지 못하면 빈 목록이다 */
const InstalledApp = Schema.Struct({ id: Schema.String, name: Schema.String });

export type InstalledApp = typeof InstalledApp.Type;

/**
 * ⚠ 대화 상자가 열릴 때 읽는다(`open`). 환경 대화 상자는 항상 마운트돼 있어서 마운트 때 읽으면 열지 않아도 호출한다
 *    (`.claude/rules/data-fetching.md` 의 「열 때 읽기」). 열 때마다 읽어 그사이 설치한 앱도 보인다.
 */
export function useInstalledApps(open: boolean): ReadonlyArray<InstalledApp>
{
    const [apps, setApps] = useState<ReadonlyArray<InstalledApp>>([]);

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        void read(Schema.Array(InstalledApp), paths.appsApi()).then((installed) => setApps(installed ?? []));
    }, [open]);

    return apps;
}
