#!/usr/bin/env node
// check-publish — audit what would be pushed to GitHub.
// 1) lists every staged file;  2) verifies personal data paths are excluded;
// 3) scans staged file contents for common secret / personal-information patterns.
// Usage: git add -A && node scripts/check-publish.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

// Publish set: staged files if inside a git repo, otherwise the deterministic
// whitelist below (same as the repo layout). The whitelist guarantees personal
// runtime data under data/ can never be swept in accidentally.
const ALLOWED_TOP = [
  '.gitignore', 'LICENSE', 'README.md', 'package.json', 'server.mjs',
  'data/README.md', 'data/.gitignore', 'app', 'bin', 'examples', 'scripts', 'src',
];

function walkTree(relDir) {
  const out = [];
  const full = join(ROOT, relDir);
  if (!statSync(full).isDirectory()) return out;
  for (const name of readdirSync(full)) {
    if (name === 'node_modules' || name === '.ds_cache') continue;
    const rel = relDir ? `${relDir}/${name}` : name;
    const st = statSync(join(full, name));
    if (st.isDirectory()) out.push(...walkTree(rel));
    else out.push(rel);
  }
  return out;
}

let files;
try {
  files = execFileSync('git', ['diff', '--cached', '--name-only', '-z'], { encoding: 'utf8' })
    .split('\0').filter(Boolean).sort();
  if (files.length) console.log('（来源：git 暂存区）');
} catch { files = []; }
if (!files.length) {
  // deterministic expansion of the repo whitelist (git unavailable)
  files = ALLOWED_TOP.flatMap(p => {
    const full = join(ROOT, p);
    try {
      return statSync(full).isDirectory() ? walkTree(p) : [p];
    } catch { return []; }
  }).sort();
  console.log('（来源：按仓库白名单扫描，git 暂不可用）');
}

if (!files.length) {
  console.log('✖ 没有任何待上传文件。');
  process.exit(1);
}

// --- paths that must NEVER be committed (personal data / secrets) ---
const FORBIDDEN_PATHS = [
  /^data\/conversations\.json$/,
  /^data\/user\.json$/,
  /^data\/raw(\/|$)/,
  /(^|\/)\.ds_cache(\/|$)/,
  /^data\/.*\.zip$/,
  /\.(pem|key|p12|pfx|p8|ppk)$/i,
  /^id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/,
  /\.env(\.|$)/,
  /\.dsh(\/|$)/,
  /(^|\/)\.netrc$/,
  /github[-_]?(token|pat)/i,
];

// --- content patterns to scan inside every staged file ---
const CONTENT_PATTERNS = [
  [/sk-[A-Za-z0-9]{16,}/, '疑似 API Key（sk-…）'],
  [/ghp_[A-Za-z0-9]{30,}/, 'GitHub Personal Access Token'],
  [/github_pat_[A-Za-z0-9_]{20,}/, 'GitHub Fine-grained PAT'],
  [/AKIA[0-9A-Z]{16}/, '疑似 AWS Access Key'],
  [/AIza[0-9A-Za-z\-_]{20,}/, '疑似 Google API Key'],
  [/-----BEGIN (RSA |OPENSSH |EC |DSA |ENCRYPTED )?PRIVATE KEY-----/, '私钥内容'],
  [/Bearer [A-Za-z0-9._\-]{20,}/i, '疑似 Bearer Token'],
  [/DSH_[A-Z_]{3,}\s*=\s*["']?[^"'\s]{6,}/, '疑似 DSH/DeepSeek 环境变量密钥'],
  [/(DEEPSEEK|OPENAI|ANTHROPIC)_API_KEY\s*[:=]/, 'API 密钥环境变量'],
  [/1[3-9]\d{9}/, '疑似中国大陆手机号'],
  [/@qq\.com|@163\.com|@gmail\.com/, '疑似个人邮箱'],
];

const flaggedPath = [];
const flaggedContent = [];
for (const f of files) {
  if (FORBIDDEN_PATHS.some(re => re.test(f))) flaggedPath.push(f);
  let body = '';
  try { body = readFileSync(f, 'utf8'); } catch { /* binary */ }
  if (!body) continue;
  for (const [re, why] of CONTENT_PATTERNS) {
    if (re.test(body)) {
      const line = body.split('\n').findIndex(l => re.test(l));
      flaggedContent.push({ f, why, line: line + 1 });
    }
  }
}

console.log('================ 待上传文件清单（共 %d 个） ================', files.length);
for (const f of files) console.log('  · ' + f);
console.log('================================================================');

let bad = 0;
if (flaggedPath.length) {
  bad += flaggedPath.length;
  console.log('\n✖✖ 以下【禁止上传】的路径出现在暂存区，已阻止：');
  flaggedPath.forEach(f => console.log('   ✗ ' + f));
} else {
  console.log('\n✔ 个人数据路径检查通过：未暂存 conversations.json / user.json / .ds_cache / data/raw 等。');
}

if (flaggedContent.length) {
  bad += flaggedContent.length;
  console.log('\n✖✖ 以下文件内容疑似包含敏感信息，已阻止：');
  flaggedContent.forEach(x => console.log(`   ✗ ${x.f} 第 ${x.line} 行 —— ${x.why}`));
} else {
  console.log('✔ 内容敏感扫描通过：未发现 Key / Token / 私钥 / 手机号 / 邮箱等。');
}

console.log(bad
  ? `\n结果：发现 ${bad} 处风险，请处理后再提交（勿用 --force 绕过）。`
  : '\n结果：全部通过，可以安全提交并推送。');
process.exit(bad ? 1 : 0);
