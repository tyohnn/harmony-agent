import type { Project, Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/** Postgres 장부의 프로젝트와 코디네이터에게 한 말(`os.project` · `os.project_message`) */
interface ProjectRow
{
    id: string;
    tenant_id: string;
    name: string;
    pinned: boolean;
    created_at: Date;
}

export type ProjectLedger = Pick<Store, "createProject" | "getProject" | "listProjects" | "updateProject" | "addProjectMessage">;

export const postgresProjects = ({ rows }: Database): ProjectLedger =>
{
    const projectOf = async (tenantId: string, id: string): Promise<Project | undefined> =>
    {
        const [row] = await rows<ProjectRow>("select id, tenant_id, name, pinned, created_at from os.project where tenant_id = $1 and id = $2", [tenantId, id]);

        if (row === undefined)
        {
            return undefined;
        }

        const messages = await rows<{ text: string; thread_id: string; at: Date }>("select text, thread_id, at from os.project_message where project_id = $1 order by seq", [id]);

        return { id: row.id, tenantId: row.tenant_id, name: row.name, pinned: row.pinned, createdAt: iso(row.created_at), messages: messages.map((message) => ({ text: message.text, threadId: message.thread_id, at: iso(message.at) })) };
    };

    return {
        createProject: async (tenantId, project) =>
        {
            await rows("insert into os.project (id, tenant_id, name, pinned, created_at) values ($1, $2, $3, $4, $5)", [project.id, tenantId, project.name, project.pinned, project.createdAt]);

            return { ...project, tenantId, messages: [] };
        },
        getProject: projectOf,
        listProjects: async (tenantId) =>
        {
            const ids = await rows<{ id: string }>("select id from os.project where tenant_id = $1 order by created_at desc", [tenantId]);
            const found = await Promise.all(ids.map((row) => projectOf(tenantId, row.id)));

            return found.flatMap((project) => (project === undefined ? [] : [project]));
        },
        updateProject: async (tenantId, id, patch) =>
        {
            const changed = await rows<{ id: string }>("update os.project set name = coalesce($3, name), pinned = coalesce($4, pinned) where tenant_id = $1 and id = $2 returning id", [tenantId, id, patch.name ?? null, patch.pinned ?? null]);

            return changed.length === 0 ? undefined : projectOf(tenantId, id);
        },
        addProjectMessage: async (tenantId, projectId, message) =>
        {
            const added = await rows<{ project_id: string }>(
                "insert into os.project_message (project_id, tenant_id, text, thread_id, at) select id, tenant_id, $3, $4, $5 from os.project where tenant_id = $1 and id = $2 returning project_id",
                [tenantId, projectId, message.text, message.threadId, message.at],
            );

            return added.length === 0 ? undefined : projectOf(tenantId, projectId);
        },
    };
};
