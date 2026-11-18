"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { PUT as addedPut } from "@/app/api/org-apps/[id]/added/route";
import { POST as connectorPost } from "@/app/api/org-apps/[id]/connector/route";
import { DELETE as orgAppDelete } from "@/app/api/org-apps/[id]/route";
import { POST as orgAppsPost } from "@/app/api/org-apps/route";
import { OrgAppView } from "@/lib/orgAppsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 조직 앱(2026-11-16)의 바꾸기(Server Action). 만들기 · 보관 · 커넥터 잇기가 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`).
 * ⚠ 만들기는 화면이 그 앱의 페이지로 옮겨 가므로 다시 그리지 않는다. 보관은 앱의 페이지에서 하면(`leaving`) 목록으로 옮겨 가므로 성공하면 다시 그리지 않는다.
 */
export async function createOrgAppAction(name: string): Promise<Sent<OrgAppView>>
{
    return readRoute(OrgAppView, orgAppsPost, paths.orgAppsApi(), { method: "POST", params: {}, body: { name } });
}

export async function archiveOrgAppAction(id: string, leaving: boolean): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, orgAppDelete, paths.orgAppApi(id), { method: "DELETE", params: { id } });

    if (!(leaving && sent.ok))
    {
        refresh();
    }

    return sent;
}

/** 커넥터 하나를 잇는다. `values` 는 커넥터 주소의 칸이다. 끝나면 서버가 앱의 페이지를 다시 그린다 */
export async function attachConnectorAction(id: string, connector: string, values: Readonly<Record<string, string>>): Promise<Sent<OrgAppView>>
{
    const sent = await readRoute(OrgAppView, connectorPost, paths.orgAppConnectorApi(id), { method: "POST", params: { id }, body: { connector, values } });

    refresh();

    return sent;
}

/** 조직 앱을 내 목록에 추가한다(2026-11-18). 끝나면 서버가 앱의 페이지를 다시 그린다 */
export async function addOrgAppAction(id: string): Promise<Sent<OrgAppView>>
{
    const sent = await readRoute(OrgAppView, addedPut, paths.orgAppAddedApi(id), { method: "PUT", params: { id } });

    refresh();

    return sent;
}
