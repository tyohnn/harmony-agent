"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { repositoryKey, RepositoryList } from "@/lib/github";
import { issuesAt, type EnvironmentForm } from "@/lib/environments";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

import { Field, type FormChange, type Issues } from "./EnvironmentFields";

/**
 * 환경 양식의 「저장소」 칸(2026-11-08). 조직의 깃허브 앱 설치가 닿는 저장소에서 선택하고, 브랜치는 비우면 기본 브랜치다. 에이전트의 작업 폴더가 처음 설 때
 * 이 저장소로 채워진다.
 *
 * ⚠ 저장한 저장소가 지금 목록에 없어도(설치에서 뺐거나 설치가 풀림) 선택한 값으로 남겨 보인다. 사람이 「없음」을 선택해야 삭제한다.
 * ⚠ 설치가 없거나 앱이 꺼졌으면 칸을 닫고 다음 걸음(앱 › 깃허브의 「깃허브 앱」)만 보인다.
 */
const NONE = "";

function useRepositoryList(): RepositoryList | undefined
{
    const [list, setList] = useState<RepositoryList | undefined>(undefined);

    useEffect(() =>
    {
        void read(RepositoryList, paths.githubRepositoriesApi()).then((next) => setList(next ?? { kind: "failed" }));
    }, []);

    return list;
}

export function RepositoryFields({ form, issues, onChange }: { readonly form: EnvironmentForm; readonly issues: Issues; readonly onChange: FormChange })
{
    const list = useRepositoryList();
    const errors = issuesAt(issues, "computer.repository");
    const listed = list?.kind === "listed" ? list.repositories.map(repositoryKey) : [];
    const options = form.repository === NONE || listed.includes(form.repository) ? listed : [form.repository, ...listed];

    if (list !== undefined && list.kind !== "listed" && form.repository === NONE)
    {
        return (
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                {list.kind === "off"
                    ? "지금은 깃허브를 연결할 수 없어요. 운영자에게 알려 주세요."
                    : list.kind === "failed"
                        ? "저장소를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요."
                        : <>깃허브 앱을 설치하면 저장소를 선택할 수 있어요. <Link href={paths.github()} className="text-primary hover:underline">설치하러 가기</Link></>}
            </p>
        );
    }

    return (
        <>
            <Field label="저장소" optional>
                <NativeSelect aria-label="저장소" value={form.repository} disabled={list === undefined} onChange={(event) => onChange({ repository: event.target.value })} {...invalidProps("environment-repository-error", errors[0])}>
                    <NativeSelectOption value={NONE}>없음</NativeSelectOption>
                    {options.map((key) => <NativeSelectOption key={key} value={key}>{key}</NativeSelectOption>)}
                </NativeSelect>
            </Field>
            {form.repository === NONE
                ? null
                : (
                    <Field label="브랜치" optional>
                        <Input aria-label="브랜치" className="font-mono" placeholder={list?.kind === "listed" ? (list.repositories.find((repository) => repositoryKey(repository) === form.repository)?.defaultBranch ?? "main") : "main"} value={form.branch} onChange={(event) => onChange({ branch: event.target.value })} />
                    </Field>
                )}
            {errors.map((issue) => <FieldError key={issue} id="environment-repository-error">{issue}</FieldError>)}
        </>
    );
}
