"use client";

import { useEffect, useState } from "react";
import { Schema } from "effect";

import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

/** 컴퓨터 칸의 「고른 앱만」이 고를 수 있는 설치한 앱. 읽지 못하면 빈 목록이다 */
const InstalledApp = Schema.Struct({ id: Schema.String, name: Schema.String });

export type InstalledApp = typeof InstalledApp.Type;

export function useInstalledApps(): ReadonlyArray<InstalledApp>
{
    const [apps, setApps] = useState<ReadonlyArray<InstalledApp>>([]);

    useEffect(() =>
    {
        void read(Schema.Array(InstalledApp), paths.appsApi()).then((installed) => setApps(installed ?? []));
    }, []);

    return apps;
}
