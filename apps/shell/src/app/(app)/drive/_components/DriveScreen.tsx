import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";

import { DriveBrowser, DriveBrowserPending } from "@/components/drive/DriveBrowser";
import { FillScreenFrame } from "@/components/screen/ScreenFrame";

import { listedOpened, openedFrom } from "@/lib/driveOpen";
import { paramsOf } from "@/lib/urlState";

import { loadOpenFile } from "../../_lib/loadFile";
import { loadDrive, type DriveKind } from "../_lib/loadDrive";

/**
 * 드라이브. 조직 드라이브의 공간 하나(공용 · 팀 · 프로젝트 · 에이전트 · 다이렉트 메시지)를 본다. 공간은 사이드바의 드라이브 겹에서 선택한다.
 *
 * ⚠ **서버 컴포넌트다.** 이름 · 공간 · 파일 목록 · 연 파일(`?file=`)은 `loadDrive` 가 창구를 그대로 호출해 읽고, 파일 칸(`DriveBrowser`)에 값으로 넘긴다.
 *    페이지가 `<Suspense fallback={<DriveScreenPending />}>` 로 감싼다(`params` · 쿠키를 기다리므로).
 * ⚠ 읽지 못하는 공간은 없는 것으로 답한다(드라이브 창구의 404). 공용 공간은 조직의 사람이 쓰고 에이전트는 읽기만 한다.
 * ⚠ 에이전트 공간(`/drive/agents/<배포>`)은 조직의 사람 누구나 읽고, 쓰는 것은 조직 소유자뿐이다(보안 리뷰 2026-11-06). 소유자가 아니면
 *    만들기 · 업로드 버튼을 없애고 읽기 전용이라고 알린다. 창구도 같은 판정으로 거절한다.
 * ⚠ 다이렉트 메시지 공간(`/drive/agents/<배포>/dm`)은 들어온 사람과 그 배포의 공간이다. 주소에 사람 번호가 없어 남의 DM 을 가리키지 못하고, 창구에
 *    남의 번호를 담아 호출하면 없는 공간으로 답한다. 들어온 사람을 읽지 못하면 찾지 못했다고 알린다.
 * ⚠ 채널의 「파일 및 링크」는 그 채널의 공간 하나만 같은 칸으로 본다.
 */
export async function DriveScreen({ params, searchParams, kind }: {
    readonly params?: Promise<{ id: string }>;
    /** 연 파일(`?file=`)을 읽으려고 받는다(`lib/driveOpen.ts`) */
    readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
    readonly kind: DriveKind;
})
{
    const [id, search] = await Promise.all([params === undefined ? Promise.resolve("") : params.then((value) => value.id), searchParams]);
    const view = await loadDrive(kind, id);
    // ⚠ 공유받은 파일(`&from=`)은 그 공간의 목록에 공유받은 줄이 있을 때만 연다(`listedOpened`)
    const entries = view.listing.kind === "ready" ? view.listing.entries : [];
    const opened = view.space === undefined ? undefined : await loadOpenFile(view.space, listedOpened(openedFrom(paramsOf(search)), entries));

    return (
        <FillScreenFrame title={view.name}>
            {view.space === undefined
                ? <EmptyState className="m-auto" title="이 공간을 찾지 못했어요" description="삭제됐거나 볼 수 없는 공간이에요." />
                : (
                    <DriveBrowser
                        key={`${kind}:${id}`}
                        space={view.space}
                        listing={view.listing}
                        {...(opened === undefined ? {} : { opened })}
                        className="min-h-0 flex-1"
                        {...(view.readOnly === undefined ? {} : { readOnly: view.readOnly })}
                    />
                )}
        </FillScreenFrame>
    );
}

/** 공간을 읽는 동안의 드라이브 화면. 같은 프레임에 이름 영역과 파일 나무가 막대로 선다 */
export function DriveScreenPending()
{
    return (
        <FillScreenFrame title={<PendingText length={6} />}>
            <DriveBrowserPending className="min-h-0 flex-1" />
        </FillScreenFrame>
    );
}
