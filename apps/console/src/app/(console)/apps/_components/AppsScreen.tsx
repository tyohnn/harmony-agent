"use client";

import { useEffect, useState } from "react";
import { Schema } from "effect";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { PublisherView } from "@/lib/store";

import { NeedProfile } from "../../_screens/ConnectorsScreen";
import { DevApps } from "./DevApps";

/**
 * 콘솔 › 내 앱. 패키지를 업로드하고 버전마다 써 보기 · 내기 · 제출 보기를 한다. 프로필이 없으면 프로필로 보내는 안내만 선다.
 */
export function AppsScreen()
{
    const [profile, setProfile] = useState<PublisherView | null | undefined>(undefined);

    useEffect(() =>
    {
        void read(Schema.NullOr(PublisherView), paths.publisherApi()).then((found) => setProfile(found ?? null));
    }, []);

    return (
        <ScreenFrame title="내 앱">
            {profile === undefined ? null : profile === null ? <NeedProfile /> : <DevApps />}
        </ScreenFrame>
    );
}
