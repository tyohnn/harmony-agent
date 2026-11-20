import { randomUUID } from "node:crypto";

import type { SandboxNetworkPolicy } from "@os-playground/agents";

import type { Seed } from "../workspace";
import { ensured, SANDBOX_AGENT, SANDBOX_DEFAULT_HOME, SANDBOX_DEFAULT_USER, SANDBOX_PATHS, SANDBOX_ROOT, utf8, type RunnerBundle, type SandboxMachine } from "./sandbox-port";

/**
 * 자리의 샌드박스에 무엇을 까는 일(C-6). 에이전트 사용자와 그 자리 · 실행기 묶음과 SDK · 작업 폴더를 맞추고, 까는 동안만 정책을 넓힌다.
 *
 * ⚠ 넓힌 정책은 샌드박스 전체에 걸린다. 넓히는 쪽은 `frozenWhileWidened` 가 돌려준 `machine` 을 쓰고, 환경의 정책으로 되돌린 뒤 `thaw` 를 호출한다.
 */
export const NPM_REGISTRY = "registry.npmjs.org";

/** 깔 때 여는 Ubuntu 의 패키지 저장소(apt). 브라우저 · 데스크톱이 함께 쓴다 */
export const UBUNTU_ARCHIVE_HOSTS: ReadonlyArray<string> = ["archive.ubuntu.com", "security.ubuntu.com"];

/**
 * 이미지의 apt 저장소 목록. 이미지는 `http://` 로 적어 두는데, 호스트 목록의 정책은 평문 http 를 어느 호스트로도 내보내지 않는다(2026-11-19 실물,
 * 같은 호스트의 https 는 200). 그래서 깔기 전에 https 로 바꾼다. apt 는 서명으로 꾸러미를 확인하므로 https 로 바꿔도 잃는 것이 없다.
 */
export const APT_SOURCES = "/etc/apt/sources.list.d/ubuntu.sources";

/** apt 저장소 목록을 https 로 바꾼다(root). 이미 바뀌었으면 그대로다 */
export const aptOverHttps = async (machine: SandboxMachine): Promise<void> =>
{
    await ensured(machine, "sed", ["-i", "-E", "s#http://(archive|security)\\.ubuntu\\.com/#https://\\1.ubuntu.com/#g", APT_SOURCES], { sudo: true });
};

/** 무엇을 까는 동안만 그 호스트들을 더 연 정책 */
export const withHosts = (policy: SandboxNetworkPolicy, hosts: ReadonlyArray<string>): SandboxNetworkPolicy =>
    policy === "allow-all" ? policy : { ...policy, allow: [...new Set([...policy.allow, ...hosts])] };

/** SDK 를 까는 동안만 npm 저장소를 더 연 정책 */
const withRegistry = (policy: SandboxNetworkPolicy): SandboxNetworkPolicy => withHosts(policy, [NPM_REGISTRY]);

/**
 * 에이전트 사용자와 그 사용자가 쓰는 자리(`seat`)를 root 로 맞춘다. 턴마다 호출하고 이미 있으면 그대로 둔다.
 *
 * ⚠ `seat` 는 에이전트 사용자의 것이고 무리는 기본 사용자다(setgid). 서버(기본 사용자)가 파일 API 로 작업 폴더를 펼치고 `.git/HEAD` 를 읽을 수 있게 한다.
 * ⚠ 이미지에는 `SANDBOX_ROOT` 가 없다. root 가 `seat` 을 세우며 부모까지 만들면 그 부모가 root 의 것이 되어 기본 사용자가 실행기를 깔지 못하므로,
 *    먼저 기본 사용자의 것으로 세운다. 에이전트 사용자는 지나가기만 한다(755).
 * ⚠ 기본 사용자의 HOME(`/vercel`)은 711 로 좁히고 그 안의 것(`sandbox` 밖)도 남에게 닫는다. 에이전트의 자리가 그 아래라 지나가야 하지만,
 *    기본 사용자가 남긴 설정 · 캐시를 이름으로 찾아 읽으면 안 된다. 턴마다 다시 닫아 그사이 새로 생긴 것도 덮는다.
 * ⚠ 이미지를 태그 없이 받으므로(`SANDBOX_IMAGE`) 이미지가 바뀌어 에이전트 사용자가 sudo 를 얻으면 켜지 않는다(보안 리뷰 2026-11-19).
 *    `sudo -l -U` 가 「허락 없음」이라고 답할 때만 지나간다. 명령 하나만 허락한 규칙 · 무리로 얻은 권한 · 판정하지 못한 경우는 모두 멈춘다.
 * ⚠ 실행기 · SDK · 플러그인 · node 가운데 하나라도 에이전트 사용자의 것이면 켜지 않는다. 이미지가 바뀌어 uid 가 겹치면 에이전트가 그것을 고칠 수 있다.
 */
export const ensureAgent = async (machine: SandboxMachine): Promise<void> =>
{
    const { name, uid } = SANDBOX_AGENT;

    await ensured(machine, "bash", ["-c", [
        "set -e",
        `id -u ${name} >/dev/null 2>&1 || useradd --uid ${uid} --user-group --create-home --shell /bin/bash ${name}`,
        `chmod 700 ${SANDBOX_PATHS.home}`,
        `chmod 711 ${SANDBOX_DEFAULT_HOME}`,
        `find ${SANDBOX_DEFAULT_HOME} -mindepth 1 -maxdepth 1 ! -name sandbox -exec chmod -R go-rwx {} +`,
        `install -d -o ${SANDBOX_DEFAULT_USER} -g ${SANDBOX_DEFAULT_USER} -m 755 ${SANDBOX_ROOT}`,
        `install -d -o ${name} -g "$(id -gn ${SANDBOX_DEFAULT_USER})" -m 2770 ${SANDBOX_PATHS.seat}`,
        `owned="$(find ${SANDBOX_PATHS.runner} ${SANDBOX_PATHS.plugins} "$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")" -uid ${uid} -print -quit 2>/dev/null || true)"`,
        `if [ -n "$owned" ]; then echo "에이전트 사용자의 것이라 믿을 수 없어요: $owned" >&2; exit 1; fi`,
        `LC_ALL=C sudo -l -U ${name} 2>&1 | grep -q "is not allowed to run sudo" || { echo "에이전트 사용자에게 sudo 규칙이 있거나 확인하지 못했어요" >&2; exit 1; }`,
    ].join("\n")], { sudo: true });
};

/**
 * 에이전트 사용자의 프로세스를 모두 멈춘다(SIGSTOP). 멈추는 사이에 갈라진 자식도 잡도록 모두 멈출 때까지 되풀이하고, 끝내 못 멈추면 실패한다.
 * 좀비는 아무것도 하지 못해 셈에서 뺀다.
 */
const freezeAgent = async (machine: SandboxMachine): Promise<void> =>
{
    const { name } = SANDBOX_AGENT;

    await ensured(machine, "bash", ["-c", [
        "for _ in $(seq 1 20); do",
        `  pkill -STOP -u ${name} || true`,
        `  if ! ps -u ${name} -o stat= | grep -qv '^[TZ]'; then exit 0; fi`,
        "done",
        "echo '에이전트 사용자의 프로세스를 다 멈추지 못했어요' >&2",
        "exit 1",
    ].join("\n")], { sudo: true });
};

/**
 * 설치 구간의 잠금(root 의 것, `/run` 이라 샌드박스를 다시 켜면 사라진다). 실행기를 띄우는 서버와 브라우저를 여는 서버가 같은 자리를 함께 깔 때
 * 넓히고 되돌리는 구간이 겹치지 않게 하고, 에이전트 사용자로 새로 띄우는 명령은 이것이 있는 동안 기다린다(`vercel-sandbox.ts` 의 `asUser`).
 */
export const INSTALL_LOCK = "/run/os-install.lock";

/** 잠금을 이 시간보다 오래 쥔 서버는 죽었다고 보고 걷는다 */
const STALE_LOCK_SECONDS = 900;

/** 다른 서버의 설치가 끝나기를 기다리는 시간 */
const LOCK_WAIT_SECONDS = 300;

const acquireInstallLock = async (machine: SandboxMachine, token: string): Promise<void> =>
{
    await ensured(machine, "bash", ["-c", [
        `for _ in $(seq 1 ${LOCK_WAIT_SECONDS}); do`,
        `  if mkdir ${INSTALL_LOCK} 2>/dev/null; then echo ${token} > ${INSTALL_LOCK}/owner; exit 0; fi`,
        `  if [ -n "$(find ${INSTALL_LOCK} -maxdepth 0 -mmin +${STALE_LOCK_SECONDS / 60} 2>/dev/null)" ]; then rm -rf ${INSTALL_LOCK}; continue; fi`,
        "  sleep 1",
        "done",
        "echo '다른 설치가 끝나지 않았어요' >&2",
        "exit 1",
    ].join("\n")], { sudo: true });
};

/**
 * 무엇을 깔려고 정책을 넓히는 동안 에이전트 사용자의 프로세스를 멈춰 둔다(보안 리뷰 #36).
 *
 * ⚠ 정책은 샌드박스 전체에 걸린다. 넓힌 사이에 실행되는 턴이나 지난 턴이 남긴 프로세스가 열린 호스트(누구나 버킷을 만드는 `*.amazonaws.com` 등)로
 *    파일을 내보낼 수 있다. 그래서 돌려받은 `machine` 으로 정책을 처음 넓히기 직전에 설치의 잠금을 쥐고 멈추며, 넓힐 때마다 다시 멈춘다.
 *    호출한 쪽은 환경의 정책으로 되돌린 뒤에 `thaw` 를 호출하고, 그때 다시 움직이고 잠금을 놓는다. 넓히지 않으면 잠그지도 멈추지도 않는다.
 * ⚠ 잠금이 있는 동안 에이전트 사용자로 새로 띄운 명령은 기다리고, 그 전에 뜬 것은 멈춘다. 그래서 넓힌 정책 아래에서는 에이전트의 프로세스가 실행되지 않는다.
 */
export const frozenWhileWidened = (machine: SandboxMachine): { readonly machine: SandboxMachine; readonly thaw: () => Promise<void> } =>
{
    const token = randomUUID();
    let locked = false;

    return {
        machine: {
            ...machine,
            setNetwork: async (policy) =>
            {
                if (!locked)
                {
                    await acquireInstallLock(machine, token);
                    // ⚠ 멈추다 실패해도 일부는 멈췄을 수 있어 먼저 적는다. 그러면 `thaw` 가 다시 움직이고 잠금을 놓는다
                    locked = true;
                }

                // 살아 있는 설치의 잠금이 오래된 것으로 보이지 않게 넓힐 때마다 시각을 새로 적는다
                await ensured(machine, "touch", [INSTALL_LOCK], { sudo: true });
                await freezeAgent(machine);
                await machine.setNetwork(policy);
            },
        },
        thaw: async () =>
        {
            if (!locked)
            {
                return;
            }

            // ⚠ 잠금이 아직 내 것일 때만 다시 움직인다. 오래 걸려 남이 가져갔으면 그쪽이 넓힌 정책 아래에서 에이전트를 실행하게 되므로 멈춘 채 두고 실패한다.
            //    pkill 은 아무 프로세스도 없으면 1 로 끝난다
            locked = false;
            await ensured(machine, "bash", ["-c", [
                `if [ "$(cat ${INSTALL_LOCK}/owner 2>/dev/null)" != ${token} ]; then echo '설치의 잠금을 다른 설치가 가져갔어요' >&2; exit 1; fi`,
                `pkill -CONT -u ${SANDBOX_AGENT.name}; [ $? -le 1 ] || exit 1`,
                `rm -rf ${INSTALL_LOCK}`,
            ].join("\n")], { sudo: true });
        },
    };
};

/**
 * 실행기 묶음과 SDK 를 기본 사용자로 깐다. 에이전트 사용자는 이 자리를 고치지 못하므로 표시(`version`)가 맞으면 SDK 를 다시 깔지 않는다.
 * 묶음은 턴마다 다시 쓴다. 깔려고 정책을 넓혔으면 `true` 이고, 되돌리는 것은 호출한 쪽이다.
 */
export const ensureRunner = async (machine: SandboxMachine, bundle: RunnerBundle, policy: SandboxNetworkPolicy): Promise<boolean> =>
{
    const marker = `${SANDBOX_PATHS.runner}/version`;

    await machine.writeFiles([{ path: `${SANDBOX_PATHS.runner}/runner.mjs`, content: bundle.code }]);

    if ((await machine.readFile(marker))?.trim() === bundle.hash)
    {
        return false;
    }

    await machine.writeFiles([
        { path: `${SANDBOX_PATHS.runner}/package.json`, content: utf8(`${JSON.stringify({ private: true, type: "module", dependencies: { "@anthropic-ai/claude-agent-sdk": bundle.sdk } }, null, 4)}\n`) },
    ]);
    await machine.setNetwork(withRegistry(policy));
    await ensured(machine, "npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: SANDBOX_PATHS.runner });
    await machine.writeFiles([{ path: marker, content: utf8(bundle.hash) }]);

    return true;
};

/**
 * 작업 폴더를 펼친다. 이미 git 저장소면 원본을 읽지 않고 그대로 둔다. 원본은 자리의 것(환경의 저장소)이 있으면 그것이고, 없으면 본보기다.
 *
 * ⚠ 원본은 기본 사용자가 에이전트의 자리 밖(`sample`)에 쓰고, 에이전트 사용자가 그것을 작업 폴더로 옮겨 git 을 연다. 기본 사용자나 root 는 `seat` 밑에
 *    쓰지 않는다. 에이전트가 `.git` 을 삭제하고 작업 폴더에 남의 파일을 가리키는 링크 · 하드 링크를 심어 두면, 그 사용자의 쓰기나 `chown -R` 이 링크 너머를 고친다.
 * ⚠ 원본은 서버가 받은 파일 · 첫 커밋 메시지 · 토큰 없는 원격 주소만 든다(`../repository-seed.ts`). 샌드박스의 환경에는 깃허브 토큰이 가지 않는다.
 */
export const ensureWork = async (machine: SandboxMachine, seed: () => Promise<Seed>): Promise<void> =>
{
    if (await machine.readFile(`${SANDBOX_PATHS.work}/.git/HEAD`) !== undefined)
    {
        return;
    }

    // ⚠ 운영은 본보기 없이 빈 폴더로 시작한다(`seedsSample`). 파일을 하나도 쓰지 않아도 옮길 자리는 있어야 한다
    const planted = await seed();

    await ensured(machine, "rm", ["-rf", SANDBOX_PATHS.sample], {});
    await ensured(machine, "mkdir", ["-p", SANDBOX_PATHS.sample], {});
    await machine.writeFiles(planted.files.map((file) => ({ path: `${SANDBOX_PATHS.sample}/${file.path}`, content: file.content })));
    // ⚠ 커밋 메시지 · 원격 주소 · 실행 파일은 셸 글에 끼우지 않고 위치 인자로 넘긴다
    await ensured(machine, "bash", ["-c", [
        "set -e",
        "message=$1",
        "remote=$2",
        "shift 2",
        `mkdir -p ${SANDBOX_PATHS.work}`,
        `cp -R ${SANDBOX_PATHS.sample}/. ${SANDBOX_PATHS.work}/`,
        `cd ${SANDBOX_PATHS.work}`,
        "if [ $# -gt 0 ]; then chmod +x -- \"$@\"; fi",
        "git init -q -b main",
        "printf '\\n.attachments/\\n' >> .git/info/exclude",
        "git add -A",
        "git -c user.name=os-playground -c user.email=os-playground@localhost commit -q --allow-empty -m \"$message\"",
        "if [ -n \"$remote\" ]; then git remote add origin \"$remote\"; fi",
    ].join("; "), "seed", planted.message, planted.remote ?? "", ...planted.files.filter((file) => file.executable === true).map((file) => file.path)], { cwd: SANDBOX_PATHS.seat, user: SANDBOX_AGENT.name });
    await ensured(machine, "rm", ["-rf", SANDBOX_PATHS.sample], {});
};
