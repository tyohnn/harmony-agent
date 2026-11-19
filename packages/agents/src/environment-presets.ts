import { type EnvironmentDraft } from "./environment";
import { type AgentConfig } from "./definition";

/**
 * 환경 프리셋 카탈로그(실행 구조 C-4). 작업 종류별로 운영이 미리 만든 환경의 원본이다. 커넥터의 기본 카탈로그처럼 운영이 코드로 관리하고,
 * 조직은 프리셋을 복사한 환경(`presetDraft`)에 자기 글꼴 · 패키지를 더해 고친다. 배포된 에이전트는 지금처럼 환경 하나를 가리킨다
 * (`docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-실행되고-서버가-조합하고-지킨다.md` 6번).
 *
 * ⚠ **프리셋은 환경이 아니라 환경의 초안이다.** DB 에 서지 않고 조직의 환경 목록에도 끼지 않는다. 복사한 환경은 프리셋과 이어지지 않으므로
 *    운영이 프리셋을 고쳐도 조직의 환경은 그대로다.
 * ⚠ 네트워크는 Limited 에 패키지 관리자와 MCP 서버만 허용한다. 미리 까는 것을 기준 스냅숏에 설치하는 데 패키지 관리자가 필요하고, 앱의 MCP 서버는
 *    에이전트가 늘 호출한다. 그 밖의 호스트는 조직이 복사해 고치며 더한다.
 * ⚠ 디스크는 프리셋과 상관없이 샌드박스마다 64GB 이고 메모리는 vCPU 하나에 2GB 라서(`MEMORY_PER_VCPU_MB`) 프리셋은 vCPU 만 선택한다. GPU 는 없다.
 *    GPU 가 필요한 일(AI 영상 생성 등)은 앱이나 커넥터로 붙인다.
 * ⚠ 패키지 이름은 기준 스냅숏을 짓는 샌드박스 어댑터(C-6)가 읽는다. Node · Python 은 샌드박스 기본 이미지에 있으므로 적지 않는다.
 * ⚠ `stopAfterTurn` 은 샌드박스 어댑터(C-6)가 읽는 성질이다. 켜져 있는 동안 메모리 값이 계속 붙는 프리셋은 턴이 끝나면 곧바로 멈춘다.
 */
export type PresetId = "docs" | "dev" | "graphics" | "video";

type AgentSkill = AgentConfig["skills"][number];

export interface EnvironmentPreset
{
    readonly id: PresetId;
    /** 화면에 서는 이름. 복사한 환경의 첫 이름이다 */
    readonly name: string;
    readonly description: string;
    /** 미리 까는 것을 사람이 읽는 말로 */
    readonly installs: ReadonlyArray<string>;
    /** 이 프리셋과 짝인 SDK 의 스킬. 에이전트 정의의 `skills` 에 그대로 적을 수 있다 */
    readonly skills: ReadonlyArray<AgentSkill>;
    /** 이 프리셋과 짝인 앱 스킬의 이름. 설치한 앱의 스킬 가운데 이 이름을 찾아 권한다 */
    readonly appSkillNames: ReadonlyArray<string>;
    /** 턴이 끝나면 컴퓨터를 곧바로 멈추는지 */
    readonly stopAfterTurn: boolean;
    readonly draft: Omit<EnvironmentDraft, "name">;
}

const KOREAN_FONTS = "fonts-noto-cjk";

/** 패키지 관리자 허용 + MCP 서버 허용의 Limited. 호스트는 조직이 복사해 고치며 더한다 */
const limited = (): EnvironmentDraft["config"]["networking"] => ({ type: "limited", allowed_hosts: [], allow_package_managers: true, allow_mcp_servers: true });

const draftOf = (vcpus: number, packages: NonNullable<EnvironmentDraft["config"]["packages"]>): EnvironmentPreset["draft"] => ({
    config: { type: "cloud", packages, networking: limited() },
    computer: { resources: { vcpus }, app_credentials: { type: "listed", app_ids: [] } },
});

export const ENVIRONMENT_PRESETS: ReadonlyArray<EnvironmentPreset> = [
    {
        id: "docs",
        name: "문서",
        description: "워드 · 파워포인트 · 엑셀 · PDF 문서를 읽고 고치고 만들 때 써요.",
        installs: ["LibreOffice", "pandoc", "python-docx · python-pptx · openpyxl", "PDF 도구", "한글 글꼴"],
        skills: [{ type: "anthropic", skill_id: "docx" }, { type: "anthropic", skill_id: "pptx" }, { type: "anthropic", skill_id: "xlsx" }, { type: "anthropic", skill_id: "pdf" }],
        appSkillNames: [],
        stopAfterTurn: false,
        draft: draftOf(2, { apt: ["libreoffice", "pandoc", "poppler-utils", "qpdf", KOREAN_FONTS], pip: ["python-docx", "python-pptx", "openpyxl", "pypdf"] }),
    },
    {
        id: "dev",
        name: "개발",
        description: "코드를 받아 빌드하고 시험하고, 브라우저로 화면을 확인할 때 써요.",
        installs: ["git", "빌드 도구", "Chromium · Playwright"],
        skills: [],
        appSkillNames: [],
        stopAfterTurn: false,
        draft: draftOf(4, { apt: ["git", "build-essential", "chromium"], npm: ["playwright"] }),
    },
    {
        id: "graphics",
        name: "그래픽",
        description: "HTML · CSS 를 이미지로 만들고 사진을 다듬을 때 써요.",
        installs: ["Chromium", "ImageMagick · sharp", "한글 글꼴"],
        skills: [],
        appSkillNames: [],
        stopAfterTurn: false,
        draft: draftOf(4, { apt: ["chromium", "imagemagick", KOREAN_FONTS], npm: ["sharp"] }),
    },
    {
        id: "video",
        name: "영상",
        description: "ffmpeg 로 합치고 Remotion 으로 렌더할 때 써요. 턴이 끝나면 컴퓨터를 곧바로 멈춰 비용을 아껴요.",
        installs: ["ffmpeg", "Remotion", "자막 도구", "한글 글꼴"],
        skills: [],
        appSkillNames: ["remotion"],
        stopAfterTurn: true,
        draft: draftOf(8, { apt: ["ffmpeg", "chromium", KOREAN_FONTS], npm: ["remotion", "@remotion/cli"], pip: ["pysubs2"] }),
    },
];

export const presetById = (id: string): EnvironmentPreset | undefined => ENVIRONMENT_PRESETS.find((preset) => preset.id === id);

/**
 * 프리셋을 복사한 환경 초안. 이름을 주지 않으면 프리셋 이름이다. 원본과 이어지지 않도록 칸마다 새 배열 · 객체로 복사한다.
 */
export const presetDraft = (id: string, name?: string): EnvironmentDraft | undefined =>
{
    const preset = presetById(id);

    if (preset === undefined)
    {
        return undefined;
    }

    return structuredClone({ name: name ?? preset.name, description: preset.description, ...preset.draft });
};
