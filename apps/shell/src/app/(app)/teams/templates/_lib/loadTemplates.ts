import { Schema } from "effect";

import { GET as templateGet } from "@/app/api/templates/[id]/route";
import { GET as injectContextGet } from "@/app/api/templates/[id]/inject/route";
import { GET as templatesGet } from "@/app/api/templates/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { InjectContext, TemplateDetail, TemplateRow } from "@/lib/templatesApi";

import { readRoute } from "../../../_lib/route";

/**
 * 템플릿 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 목록은 읽지 못하면 `undefined` 이고 화면이 한 줄로 알린다. 상세는 `Sent` 째 넘겨 404(없어짐)와 그 밖의 실패를 화면이 구분한다.
 * ⚠ 넣을 조직과 승인자 후보는 읽지 못해도 마법사를 세운다(선택 칸이 비어 있을 뿐이다).
 */
export const loadTemplateList = async (): Promise<ReadonlyArray<TemplateRow> | undefined> =>
{
    const sent = await readRoute(Schema.Array(TemplateRow), templatesGet, paths.templatesApi(), { params: {} });

    return sent.ok ? sent.value : undefined;
};

export const loadTemplateDetail = (id: string): Promise<Sent<TemplateDetail>> => readRoute(TemplateDetail, templateGet, paths.templateApi(id), { params: { id } });

export const loadInjectContext = async (id: string): Promise<InjectContext | undefined> =>
{
    const sent = await readRoute(InjectContext, injectContextGet, paths.templateInjectApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};
