import type { AppSkillView } from "@/lib/store";

/** 앱에 든 스킬의 목록. 앱 개발자가 패키지에 넣은 것이라 고치는 버튼 없이 이름과 설명만 보인다(설치한 앱의 카드 · 스토어의 앱 상세) */
export function AppSkillList({ skills }: { readonly skills: ReadonlyArray<AppSkillView> })
{
    return (
        <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">
            {skills.map((skill) => <li key={skill.name}><span className="font-medium">{skill.name}</span> <span className="text-muted-foreground">{skill.description}</span></li>)}
        </ul>
    );
}
