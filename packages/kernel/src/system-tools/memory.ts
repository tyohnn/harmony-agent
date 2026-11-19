import {
    frontmatterOf,
    isMemoryFile,
    isMemoryPath,
    MEMORY_INDEX,
    resolveMemoryPath,
    searchMemory,
    toolPathOf,
    touchedMeta,
    type SearchDocument,
} from "@os-playground/agents";
import { Schema } from "effect";

import { listSpace, readDriveFile, writeDriveFile } from "../drive";
import { defineTool, type SystemTool } from "./registry";
import { loggedAs } from "../failure";
import { bySession, contentIssue, EXISTS, fail, fileTarget, fileText, FOLDER, INVALID_PATH, memoryPath, missingPlace, NO_FILE, NO_PLACE, ok, placesOf, rewrite, writtenOutcome } from "./memory-access";

/**
 * 메모리 도구 묶음(2026-11-06, 사람의 결정). 메모리는 드라이브 공간의 `memory/` 폴더이고, 에이전트는 이 묶음으로만 메모리를 읽고 고친다
 * (`docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md`).
 *
 * ⚠ **모양은 Anthropic API 의 memory tool(`memory_20250818`)의 명령을 따른다.** view · create · str_replace · insert · delete · rename 이고 칸 이름도
 *    같다(`path` · `view_range` · `file_text` · `old_str` · `new_str` · `insert_line` · `insert_text` · `old_path` · `new_path`). 모델이 익숙한 모양이라서다.
 *    다만 명령 하나가 도구 하나다. 묻지 않는 것을 view 하나로 두려면 도구가 갈라져야 한다. 자리마다의 목록을 한 번에 보는 `memory.list` 는
 *    우리가 더했다(2026-11-17). 읽기만 해서 묻지 않는다.
 * ⚠ **경로는 자리로 호출한다**(`/memories/project` · `/memories/agent`, 2026-11-17 에 팀 · DM 자리를 걷었다). 도메인의 `memoryPlaces` 가 그 세션의
 *    청중으로 자리를 선택하고, `resolveMemoryPath` 가 그 자리의 공간 안 `memory/…` 로 옮긴다. 이 세션에 없는 자리는 없는 것으로 답한다.
 * ⚠ **판정은 드라이브 API 그대로다.** 세션의 자격으로 호출하므로 청중 판정 · 비공개 채널에서 에이전트 메모리를
 *    거절하는 일이 드라이브의 문 하나에서 일어난다. 이 파일이 더 지키는 것은 셋이다: MEMORY.md 밖의 파일은 frontmatter 의 name · description 이 있어야
 *    하고(`memoryFileIssue`), 팀 · 프로젝트의 MEMORY.md 는 그 채널의 코디네이터만 고치며(드라이브 API 도 막는다), 크기의 상한이다.
 * ⚠ 쓰기는 모두 읽은 버전을 기준 버전으로 준다. 그 사이 사람이 드라이브 화면에서 고쳤으면 덮지 않는다.
 */

export const memoryView = defineTool({
    name: "memory.view",
    description: "메모리를 본다. /memories 를 주면 이 세션의 자리(경로 · 종류)를, 자리나 폴더를 주면 그 아래 메모리 파일(경로 · name · description · 바이트 수 · 고친 시각)을, 파일을 주면 내용과 버전을 돌려준다. view_range [첫 줄, 끝 줄](1부터, 끝 줄 -1 은 끝까지)을 주면 그 줄만 준다.",
    input: Schema.Struct({
        path: memoryPath,
        view_range: Schema.optionalKey(Schema.Array(Schema.Int).annotate({ description: "[첫 줄, 끝 줄]. 1부터 세고, 끝 줄이 -1 이면 끝까지다" })),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const places = await placesOf(caller, config);
        const resolved = resolveMemoryPath(places, input.path);

        switch (resolved.kind)
        {
            case "root":
                return ok({ places: places.map((place) => ({ path: place.root, kind: place.kind })) });
            case "missing":
                return fail(missingPlace(places, input.path));
            case "invalid":
                return fail(INVALID_PATH);
            case "folder":
            {
                const entries = await listSpace(resolved.place.space, bySession(caller), config);
                const prefix = `${resolved.path}/`;

                return entries === undefined
                    ? ok({ path: toolPathOf(resolved.place, resolved.path), files: [] })
                    : ok({
                        path: toolPathOf(resolved.place, resolved.path),
                        files: entries
                            .filter((entry) => entry.shared === undefined && isMemoryPath(entry.path) && entry.path.startsWith(prefix))
                            .map((entry) => ({
                                path: toolPathOf(resolved.place, entry.path),
                                ...(entry.meta?.name === undefined ? {} : { name: entry.meta.name }),
                                ...(entry.meta?.description === undefined ? {} : { description: entry.meta.description }),
                                size: entry.size,
                                updatedAt: entry.updatedAt,
                            })),
                    });
            }
            case "file":
            {
                const file = await readDriveFile(resolved.place.space, resolved.path, bySession(caller), config);

                if (file === undefined || file.content === null)
                {
                    return fail(NO_FILE);
                }

                // ⚠ 실제로 연 것만 읽은 때를 올린다(2026-11-06). 목록에 실리거나 검색에 걸린 것으로는 오르지 않는다. 적지 못해도 읽기는 끝난 것이다
                if (isMemoryFile(resolved.path))
                {
                    await config.store.setDriveFileMeta(config.tenantId, file.spaceId, resolved.path, file.version, touchedMeta(file.meta, new Date().toISOString())).catch(loggedAs(`기억을 읽은 때를 적지 못했어요(${resolved.path})`, false));
                }

                const [first, last] = input.view_range ?? [];
                const lines = file.content.split("\n");
                const content = first === undefined ? file.content : lines.slice(Math.max(first, 1) - 1, last === undefined || last < 0 ? undefined : last).join("\n");

                return ok({ path: toolPathOf(resolved.place, resolved.path), version: file.version, lines: lines.length, content });
            }
        }
    },
});

export const memoryList = defineTool({
    name: "memory.list",
    description: "이 세션의 메모리 자리마다 MEMORY.md 와 메모리 파일의 목록(경로 · name · description)을 돌려준다. 본문은 싣지 않는다. 본문은 memory_view 로 연다.",
    input: Schema.Struct({
        place: Schema.optionalKey(Schema.Literals(["project", "agent"]).annotate({ description: "한 자리만 볼 때 그 자리(project · agent). 비우면 이 세션의 자리 모두다" })),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const places = (await placesOf(caller, config)).filter((place) => input.place === undefined || place.kind === input.place);
        const listed = await Promise.all(places.map(async (place) =>
        {
            const entries = ((await listSpace(place.space, bySession(caller), config)) ?? []).filter((entry) => entry.shared === undefined);
            const index = entries.some((entry) => entry.path === MEMORY_INDEX) ? [{ path: toolPathOf(place, MEMORY_INDEX) }] : [];
            // ⚠ meta 칸이 빈 지난 파일은 그 글의 frontmatter 를 읽는다. 읽은 때는 올리지 않는다(목록에 선 것은 읽은 것이 아니다)
            const files = await Promise.all(entries.filter((entry) => isMemoryFile(entry.path)).sort((left, right) => left.path.localeCompare(right.path)).map(async (entry) =>
            {
                const read = entry.meta === undefined ? await readDriveFile(place.space, entry.path, bySession(caller), config) : undefined;
                const meta = entry.meta ?? (read === undefined || read.content === null ? undefined : frontmatterOf(read.content));

                return {
                    path: toolPathOf(place, entry.path),
                    ...(meta?.name === undefined ? {} : { name: meta.name }),
                    ...(meta?.description === undefined ? {} : { description: meta.description }),
                };
            }));

            return { path: place.root, kind: place.kind, files: [...index, ...files] };
        }));

        return ok({ places: listed });
    },
});

export const memoryCreate = defineTool({
    name: "memory.create",
    description: "메모리 파일 하나를 만들거나 통째로 고쳐 쓴다. 지난 버전은 삭제하지 않고 드라이브의 내력에 남는다. MEMORY.md 가 아니면 frontmatter 의 name · description 이 있어야 한다. 팀 · 프로젝트의 MEMORY.md 는 그 채널의 코디네이터만 고친다.",
    input: Schema.Struct({ path: memoryPath, file_text: fileText }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const target = await fileTarget(input.path, caller, config);

        if ("fail" in target)
        {
            return fail(target.fail);
        }

        const issue = contentIssue(target.place, target.path, input.file_text);

        if (issue !== undefined)
        {
            return fail(issue);
        }

        const current = await readDriveFile(target.place.space, target.path, bySession(caller), config);

        return writtenOutcome(await writeDriveFile(target.place.space, { path: target.path, content: input.file_text, baseVersion: current?.version ?? 0 }, bySession(caller), config), target.place, target.path);
    },
});

export const memoryStrReplace = defineTool({
    name: "memory.str_replace",
    description: "메모리 파일에서 한 번만 나오는 글(old_str)을 새 글(new_str)로 바꾼다. 없거나 여러 번 나오면 바꾸지 않는다.",
    input: Schema.Struct({ path: memoryPath, old_str: Schema.String.check(Schema.isMinLength(1)), new_str: Schema.String }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
        rewrite(input.path, caller, config, (current) =>
        {
            const count = current.split(input.old_str).length - 1;

            return count === 1 ? current.replace(input.old_str, input.new_str) : { fail: count === 0 ? "바꿀 글을 찾지 못했어요. 지금 내용을 읽고 그대로 옮겨 적어 주세요. (old_str, memory_view)" : `바꿀 글이 여러 번 나와요. 앞뒤를 더 붙여 한 번만 나오게 적어 주세요. (old_str, ${count}번)` };
        }),
});

export const memoryInsert = defineTool({
    name: "memory.insert",
    description: "메모리 파일의 insert_line 번째 줄 뒤에 글을 넣는다. 0 이면 맨 앞이다.",
    input: Schema.Struct({ path: memoryPath, insert_line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)), insert_text: Schema.String }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
        rewrite(input.path, caller, config, (current) =>
        {
            const lines = current.split("\n");

            if (input.insert_line > lines.length)
            {
                return { fail: `파일에 없는 줄이에요. 파일 안의 줄 번호를 선택해 주세요. (insert_line, 0 부터 ${lines.length} 까지)` };
            }

            return [...lines.slice(0, input.insert_line), input.insert_text.replace(/\n$/, ""), ...lines.slice(input.insert_line)].join("\n");
        }),
});

export const memoryDelete = defineTool({
    name: "memory.delete",
    description: "메모리 파일 하나를 삭제한다. 삭제한 것도 드라이브의 내력에 버전으로 남는다. 폴더는 삭제하지 않는다.",
    input: Schema.Struct({ path: memoryPath }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const resolved = resolveMemoryPath(await placesOf(caller, config), input.path);

        if (resolved.kind === "folder" || resolved.kind === "root")
        {
            return fail(FOLDER);
        }

        const target = await fileTarget(input.path, caller, config);

        if ("fail" in target)
        {
            return fail(target.fail);
        }

        const current = await readDriveFile(target.place.space, target.path, bySession(caller), config);

        if (current === undefined)
        {
            return fail(NO_FILE);
        }

        const written = await writeDriveFile(target.place.space, { path: target.path, content: null, baseVersion: current.version }, bySession(caller), config);

        return written?.kind === "written" ? ok({ path: toolPathOf(target.place, target.path), deleted: true }) : writtenOutcome(written, target.place, target.path);
    },
});

export const memoryRename = defineTool({
    name: "memory.rename",
    description: "메모리 파일을 다른 경로로 옮긴다. 새 경로에 이미 파일이 있으면 옮기지 않는다. 다른 자리로도 옮길 수 있고, 그 자리의 규칙(frontmatter · 코디네이터의 MEMORY.md)을 그대로 지난다.",
    input: Schema.Struct({ old_path: memoryPath, new_path: memoryPath }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const [from, to] = await Promise.all([fileTarget(input.old_path, caller, config), fileTarget(input.new_path, caller, config)]);

        if ("fail" in from || "fail" in to)
        {
            return fail("fail" in from ? from.fail : "fail" in to ? to.fail : NO_PLACE);
        }

        const current = await readDriveFile(from.place.space, from.path, bySession(caller), config);

        if (current === undefined || current.content === null)
        {
            return fail(NO_FILE);
        }

        const issue = contentIssue(to.place, to.path, current.content);

        if (issue !== undefined)
        {
            return fail(issue);
        }

        const written = await writeDriveFile(to.place.space, { path: to.path, content: current.content, baseVersion: 0 }, bySession(caller), config);

        if (written?.kind !== "written")
        {
            return written?.kind === "conflict" ? fail(EXISTS) : writtenOutcome(written, to.place, to.path);
        }

        const removed = await writeDriveFile(from.place.space, { path: from.path, content: null, baseVersion: current.version }, bySession(caller), config);

        return removed?.kind === "written" ? ok({ path: toolPathOf(to.place, to.path), from: toolPathOf(from.place, from.path) }) : writtenOutcome(removed, from.place, from.path);
    },
});

/** 검색이 자리 하나에서 읽는 메모리 파일의 상한 */
const SEARCH_FILES = 60;

export const memorySearch = defineTool({
    name: "memory.search",
    description: "이 세션의 메모리 자리들에서 낱말로 메모리 파일을 찾는다. 이름 · 설명 · 본문에 걸린 정도로 차례를 정하고, 경로 · 이름 · 처음 걸린 줄을 돌려준다. 본문은 memory_view 로 연다.",
    input: Schema.Struct({
        query: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "찾을 낱말들. 빈칸으로 나눈다" }),
        limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20)).annotate({ description: "돌려줄 수(1~20, 기본 10)" })),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const places = await placesOf(caller, config);
        const found = await Promise.all(places.map(async (place) =>
        {
            const entries = ((await listSpace(place.space, bySession(caller), config)) ?? []).filter((entry) => entry.shared === undefined && isMemoryFile(entry.path)).slice(0, SEARCH_FILES);
            const documents = await Promise.all(entries.map(async (entry): Promise<SearchDocument | undefined> =>
            {
                const read = await readDriveFile(place.space, entry.path, bySession(caller), config);

                return read === undefined || read.content === null ? undefined : { path: toolPathOf(place, entry.path), content: read.content, ...(entry.meta === undefined ? {} : { meta: entry.meta }) };
            }));

            return documents.filter((document) => document !== undefined);
        }));
        const documents = found.flat();
        const hits = searchMemory(documents, input.query, input.limit ?? 10);

        return ok({
            hits: hits.map((hit) =>
            {
                const meta = documents.find((document) => document.path === hit.path)?.meta;

                return { path: hit.path, ...(meta?.name === undefined ? {} : { name: meta.name }), line: hit.line, score: hit.score };
            }),
        });
    },
});

export const MEMORY_TOOLS: ReadonlyArray<SystemTool> = [memoryView, memoryList, memorySearch, memoryCreate, memoryStrReplace, memoryInsert, memoryDelete, memoryRename];
