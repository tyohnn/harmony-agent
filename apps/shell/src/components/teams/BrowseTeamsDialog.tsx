"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";
import { Users } from "@os-playground/ui/icons";

import { joinChannelAction } from "@/app/(app)/_lib/channelActions";
import { ChannelMark } from "@/components/channel/ChannelMark";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { listTeams, teamDetail, type TeamRow } from "@/lib/teamsApi";

/**
 * 팀 둘러보기. 조직에서 볼 수 있는 팀을 찾아 들어가거나 연다. 옛 「모든 팀」 목록(`TeamsList`)을 창으로 옮겼다.
 *
 * ⚠ 목록은 호출한 사람이 볼 수 있는 팀만 준다(12b). 팀원인지는 팀마다 읽어(`Promise.all`) 팀원이면 「열기」, 아니면 「참여」를 세운다.
 * ⚠ 「참여」는 공개 팀에만 통한다. 들어오면 그 팀의 채널로 간다.
 * ⚠ 다이얼로그를 열 때마다 다시 읽는다. 닫힌 다이얼로그는 그리지 않는다.
 */
interface Entry
{
    readonly team: TeamRow;
    readonly member: boolean;
}

const load = async (): Promise<ReadonlyArray<Entry> | undefined> =>
{
    const teams = await listTeams();

    if (teams === undefined)
    {
        return undefined;
    }

    return Promise.all(teams.map(async (team): Promise<Entry> =>
    {
        const sent = await teamDetail(team.id);

        return { team, member: sent.ok && sent.value.members.some((member) => member.type === "user" && member.userId === sent.value.me.userId) };
    }));
};

function Body({ onOpenChange, onCreate }: { readonly onOpenChange: (open: boolean) => void; readonly onCreate?: () => void })
{
    const router = useRouter();
    const [entries, setEntries] = useState<ReadonlyArray<Entry> | undefined | null>(null);
    const [query, setQuery] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [, startJoin] = useTransition();

    useEffect(() =>
    {
        void load().then(setEntries);
    }, []);

    const join = (team: TeamRow): void =>
    {
        startJoin(async () =>
        {
            setError(null);

            const sent = await joinChannelAction("team", team.id);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onOpenChange(false);
            router.push(paths.team(team.id));
        });
    };

    const shown = entries?.filter((entry) => entry.team.name.toLowerCase().includes(query.trim().toLowerCase()));

    return (
        <>
            <div className="flex items-center gap-2">
                <Input aria-label="팀 찾기" placeholder="팀 이름으로 찾기" value={query} autoFocus onChange={(event) => setQuery(event.target.value)} />
                {onCreate === undefined ? null : <Button variant="outline" onClick={() => { onOpenChange(false); onCreate(); }}>팀 만들기</Button>}
            </div>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <div className="min-h-0 flex-1 overflow-y-auto">
                {entries === undefined
                    ? <ErrorText>팀 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                    : entries === null
                        ? <p aria-busy className="py-6 text-center text-[length:var(--ui-text-sm)] text-muted-foreground">팀을 찾고 있어요.</p>
                        : shown?.length === 0
                            ? <EmptyState media={<Users className="size-6" aria-hidden />} title={query.trim() === "" ? "아직 팀이 없어요" : "찾는 팀이 없어요"} description={query.trim() === "" ? "팀을 만들고 사람과 배포를 팀원으로 더해 보세요." : "다른 이름으로 찾아 보세요."} />
                            : (
                                <ul aria-label="팀" className="flex flex-col">
                                    {shown?.map(({ team, member }) => (
                                        <li key={team.id} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted">
                                            <ChannelMark visibility={team.visibility} className="size-4 shrink-0 text-muted-foreground" />
                                            <div className="flex min-w-0 flex-col">
                                                <span className="truncate font-medium">{team.name}</span>
                                                <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">팀원 {team.members}명{team.lead === null ? "" : ` · 팀 코디네이터 ${team.lead}`}</span>
                                            </div>
                                            {member
                                                ? <Button variant="outline" size="sm" className="ml-auto" nativeButton={false} render={<Link href={paths.team(team.id)} onClick={() => onOpenChange(false)} />}>{`${team.name} 열기`}</Button>
                                                : <Button variant="outline" size="sm" className="ml-auto" aria-label={`${team.name} 참여`} onClick={() => join(team)}>참여</Button>}
                                        </li>
                                    ))}
                                </ul>
                            )}
            </div>
        </>
    );
}

export function BrowseTeamsDialog({ open, onOpenChange, onCreate }: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** 있으면 「팀 만들기」 버튼이 서고, 누르면 이 다이얼로그를 닫고 호출한다 */
    readonly onCreate?: () => void;
})
{
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex h-[min(34rem,80vh)] flex-col gap-3 sm:max-w-xl">
                <DialogHeader><DialogTitle>팀 둘러보기</DialogTitle></DialogHeader>
                {open ? <Body onOpenChange={onOpenChange} {...(onCreate === undefined ? {} : { onCreate })} /> : null}
            </DialogContent>
        </Dialog>
    );
}
