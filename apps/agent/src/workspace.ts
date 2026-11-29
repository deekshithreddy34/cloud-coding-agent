import type { Sandbox } from 'e2b';
import { REPO_PATH } from './agent.js';
import type { Job } from './backend.js';

const patchPath = '/tmp/agent-run.patch';
const maxPatchBytes = 750_000;
const shell = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

// Clear template credential helpers before providing a command-scoped token.
const authenticatedGit = "git -c credential.helper= -c 'credential.helper=!f() { printf \"username=x-access-token\\npassword=%s\\n\" \"$AGENT_GIT_TOKEN\"; }; f'";

function auth(token: string) {
  return { AGENT_GIT_TOKEN: token, GIT_TERMINAL_PROMPT: '0' };
}

export async function cloneBranch(sandbox: Sandbox, repo: Job['repository'], branch: string, token: string) {
  const url = `https://github.com/${repo.owner}/${repo.name}.git`;
  await sandbox.commands.run(
    `${authenticatedGit} clone --depth 1 --no-tags --single-branch --no-recurse-submodules --branch ${shell(branch)} -- ${shell(url)} ${shell(REPO_PATH)}`,
    { envs: auth(token), timeoutMs: 120_000 },
  );
  const result = await sandbox.commands.run('git rev-parse HEAD', { cwd: REPO_PATH, timeoutMs: 10_000 });
  const sha = result.stdout.trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) throw new Error('Could not identify the checkout commit');
  return sha;
}

export async function capturePatch(sandbox: Sandbox, startSha: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(startSha)) throw new Error('Invalid start commit');
  const result = await sandbox.commands.run(
    `git add -A -- . && git diff --cached --no-ext-diff --no-textconv --binary --no-color ${startSha} -- > ${patchPath} && wc -c < ${patchPath}`,
    { cwd: REPO_PATH, timeoutMs: 45_000 },
  );
  const size = Number(result.stdout.trim());
  if (!Number.isSafeInteger(size) || size < 0 || size > maxPatchBytes) {
    throw new Error('The patch is larger than the run API can display');
  }
  if (size === 0) return new Uint8Array();
  const patch = await sandbox.files.read(patchPath, { format: 'bytes' });
  if (patch.byteLength !== size) throw new Error('The patch changed while it was being collected');
  return patch;
}

export async function pushPatch(
  sandbox: Sandbox,
  token: string,
  branch: string,
  patch: Uint8Array,
  identity: { name: string; email: string },
  title: string,
) {
  await sandbox.files.write(patchPath, patch);
  const git = 'git -c core.hooksPath=/dev/null -c commit.gpgsign=false';
  await sandbox.commands.run(
    `${git} apply --index --binary ${patchPath} && ${git} -c user.name=${shell(identity.name)} -c user.email=${shell(identity.email)} commit -m ${shell(title)}`,
    { cwd: REPO_PATH, timeoutMs: 60_000 },
  );
  await sandbox.commands.run(
    `${authenticatedGit} -c core.hooksPath=/dev/null -c push.followTags=false push origin ${shell('HEAD:refs/heads/' + branch)}`,
    { cwd: REPO_PATH, envs: auth(token), timeoutMs: 120_000 },
  );
}
