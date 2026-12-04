import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import { aggregateProjects, CATEGORY_LABELS } from './lib/aggregate.js';
import { createGithubClient, parseRepoUrl } from './lib/github.js';
import { analyzeReadme, extractIntroduction, fillProjectContent, guessTagsFromReadme } from './lib/markdown.js';
import { slugify } from './lib/slug.js';
import { computeStarsGained7d, readStarHistory, starHistoryPath } from './lib/starHistory.js';
import { createTranslator } from './lib/translate.js';
import { loadConfig } from './config.js';
import { parseFrontmatterDocument } from './lib/frontmatter.js';

const parserRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectRoot = path.resolve(parserRoot, '..');
const reposDir = path.resolve(process.env.REPOS_DIR ?? path.join(projectRoot, 'repos'));
/** 直接产出到 web 的静态资源目录，前端 npm run build 时会一起打包 */
const outputDir = path.resolve(process.env.OUTPUT_DIR ?? path.join(projectRoot, 'web', 'public', 'data'));
const offline = process.argv.includes('--offline');

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/** 去掉脚本、内联事件与 javascript: 链接，README 渲染结果只保留安全的 HTML */
function scrubHtml(html) {
  return html
    .replace(/<(script|style|iframe|object|embed|form)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(script|style|iframe|object|embed|form)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

/** Markdown 转成 HTML */
export function renderReadmeHtml(markdown) {
  return scrubHtml(String(marked.parse(markdown ?? '')));
}

function canonicalRepoUrl(url) {
  return url.toLowerCase().replace(/\/+$/, '').replace(/\.git$/, '');
}

function toDate(value, fallback) {
  return typeof value === 'string' && value.length >= 10 ? value.slice(0, 10) : fallback;
}

/**
 * 完整 ISO 时间。updatedAt 要按「几小时前」显示，截到日期会白丢最多一天，
 * 新项目一上线就显示成「昨天」。离线兜底的 fileDate 本身只有日期，保持原样即可。
 */
function toIso(value, fallback) {
  return typeof value === 'string' && value.length >= 10 ? value : fallback;
}

/**
 * 读取上次产物里「只能自己记」的字段：addedAt（收录日期）与 updatedAt。
 * 联网补齐失败的构建里，文件 mtime 是 CI 检出时间，会把所有项目的时间刷成同一天，
 * 所以优先沿用上一次的真实值。首次构建读不到就返回空表。
 */
async function readPreviousIndex(outputPath) {
  try {
    const raw = await fs.readFile(path.join(outputPath, 'projects.json'), 'utf8');
    const parsed = JSON.parse(raw);
    const pick = (key) =>
      new Map(
        (parsed.projects ?? [])
          .filter((project) => typeof project[key] === 'string' && project[key])
          .map((project) => [project.id, project[key]]),
      );
    return { addedAt: pick('addedAt'), updatedAt: pick('updatedAt') };
  } catch {
    return { addedAt: new Map(), updatedAt: new Map() };
  }
}

/**
 * 把一个 repos/<id>.md 解析成前端契约（web/src/types/index.ts 里的 Project）。
 * 联网补齐（限流 / 404 / 断网）失败只告警不抛出，缺的字段由 md 正文和前端兜底。
 */
async function buildProject(meta, content, fileName, github, useOffline, fileDate, resolveAddedAt, resolveUpdatedAt, resolveStarsGained7d) {
  const ref = parseRepoUrl(meta.repoUrl);
  if (!ref) throw new Error(`${fileName}: repoUrl 不是可识别的 GitHub 仓库地址`);

  let githubMeta = null;
  if (!useOffline) {
    try {
      githubMeta = await github.fetchRepoMeta(ref);
    } catch (error) {
      console.warn(`[build-index] ${fileName}: 获取仓库信息失败，跳过联网补齐 —— ${error.message}`);
    }
  }

  // 有没有发布过 Release，用来在卡片和详情页盖绿色印章；失败降级为 false
  let hasRelease = false;
  if (!useOffline) {
    try {
      hasRelease = await github.fetchHasRelease(ref);
    } catch (error) {
      console.warn(`[build-index] ${fileName}: 获取 Release 信息失败，按无 Release 处理 —— ${error.message}`);
    }
  }

  // 与 markdown.js 共用同一套「## 功能/特点/Features」判定，避免中英标题两套规则不一致
  const intro = extractIntroduction(content);
  let fetchedReadme = '';
  if (!intro.trim() && !useOffline) {
    try {
      fetchedReadme = await github.fetchReadme(ref);
    } catch (error) {
      console.warn(`[build-index] ${fileName}: 读取 README 失败，跳过回退 —— ${error.message}`);
    }
  }
  const enrichedContent = fillProjectContent(content, { readme: fetchedReadme });

  const analysis = analyzeReadme(enrichedContent);
  // 摘要只取介绍部分，避免把 Features 列表当成卡片简介
  const summary = analyzeReadme(extractIntroduction(enrichedContent)).summary;
  const tags = [
    ...new Set([
      ...meta.tags,
      ...(githubMeta?.topics ?? []),
      ...guessTagsFromReadme(enrichedContent, { language: githubMeta?.language }),
    ]),
  ].slice(0, 12);

  const id = meta.id || slugify(`${ref.owner}-${ref.repo}`);

  return {
    id,
    name: meta.title || analysis.title || githubMeta?.repo || ref.repo,
    author: meta.author || githubMeta?.owner || ref.owner,
    authorName: meta.authorName,
    major: meta.major,
    enrollmentYear: meta.enrollmentYear,
    authorAvatar: githubMeta?.authorAvatar ?? '',
    repo: `${ref.owner}/${ref.repo}`,
    about: githubMeta?.description ?? '',
    description: meta.summary || summary || '',
    tags,
    category: meta.category,
    githubUrl: ref.repoUrl,
    demoUrl: meta.homepageUrl || githubMeta?.homepageUrl || null,
    hasRelease,
    stars: githubMeta?.stars ?? 0,
    starsGained7d: resolveStarsGained7d(`${ref.owner}/${ref.repo}`, githubMeta?.stars ?? null),
    forks: githubMeta?.forks ?? 0,
    language: githubMeta?.language ?? '',
    license: githubMeta?.license ?? '',
    createdAt: toDate(githubMeta?.createdAt, fileDate),
    updatedAt: toIso(githubMeta?.pushedAt, resolveUpdatedAt(id, fileDate)),
    /** 被本站收录的日期；GitHub 上没有这个概念，靠上一次的产物沿承 */
    addedAt: resolveAddedAt(id),
    status: meta.status,
    readmeHtml: renderReadmeHtml(enrichedContent),
    /** 仅供 buildIndex 生成多语正文用，写盘前会剔除 */
    readmeMarkdown: enrichedContent,
  };
}

const I18N_LANGS = ['en', 'zh-CN', 'zh-TW'];
const I18N_KEYS = ['name', 'description', 'about', 'major'];

/**
 * 逐一对应 project 上的原名。sourceLang 槽位直接复制原文（translate 内部短路），不浪费配额，
 * 其余两语从 sourceLang 翻译过来。
 */
async function buildI18n(translator, project, sourceLang) {
  const i18n = {};
  for (const lang of I18N_LANGS) {
    i18n[lang] = {};
    for (const key of I18N_KEYS) i18n[lang][key] = await translator.translate(project[key], lang, sourceLang);
  }
  return i18n;
}

/**
 * 分类显示名映射：key 用原始分类名（canonical），空分类不进表。
 * 五个固定分类直接取常量表；未知分类才回退翻译接口。
 */
async function buildCategoryLabels(translator, projects) {
  const names = [...new Set(projects.map((project) => project.category).filter((name) => name && name.trim()))];
  const labels = {};
  for (const lang of I18N_LANGS) {
    labels[lang] = {};
    for (const name of names) {
      labels[lang][name] = CATEGORY_LABELS[name]?.[lang] ?? (await translator.translate(name, lang, 'zh-CN'));
    }
  }
  return labels;
}

export async function buildIndex({ inputDir = reposDir, outputPath = outputDir, useOffline = offline, githubClient, translateClient } = {}) {
  const entries = await fs.readdir(inputDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== '_template.md')
    .map((entry) => entry.name)
    .sort();
  const config = loadConfig();
  // 只在需要自建客户端时提醒；测试会注入 mock，不必打扰
  let github = githubClient;
  if (!github) {
    if (!useOffline && !config.githubToken) {
      console.warn(
        '[build-index] 未配置 GITHUB_TOKEN，将走匿名接口（60 次/小时/IP，容易限流）；建议配置后再构建',
      );
    }
    github = createGithubClient(config);
  }
  // 离线构建（dev/CI）只读缓存不出网；TRANSLATION_OFFLINE=1 供测试强制禁网
  const translator =
    translateClient ??
    (await createTranslator({ offline: useOffline || process.env.TRANSLATION_OFFLINE === '1' }));
  const projects = [];
  const ids = new Map();
  const repoUrls = new Map();
  // 上一次的产物：把 addedAt / updatedAt 沿承下来（GitHub 上没有「什么时候被本站收录」，
  // 而已有真值的时间不该被这次的检出时间覆盖）
  const previous = await readPreviousIndex(outputPath);
  // 近 7 天涨星靠自建快照算；离线构建拿不到 star 数，读了也没用
  const starHistory = useOffline ? [] : await readStarHistory(starHistoryPath());
  const today = new Date().toISOString().slice(0, 10);

  for (const fileName of files) {
    const filePath = path.join(inputDir, fileName);
    const source = await fs.readFile(filePath, 'utf8');
    const { meta, body } = parseFrontmatterDocument(source, fileName);
    // 离线构建拿不到 GitHub 的 pushed_at，用文档自身的时间兜底
    const fileDate = (await fs.stat(filePath)).mtime.toISOString().slice(0, 10);
    const project = await buildProject(
      meta,
      body,
      fileName,
      github,
      useOffline,
      fileDate,
      (projectId) => previous.addedAt.get(projectId) ?? today,
      (projectId, fallback) => previous.updatedAt.get(projectId) ?? fallback,
      (repo, stars) => computeStarsGained7d(starHistory, repo, stars, today),
    );

    const repoKey = canonicalRepoUrl(project.githubUrl);
    if (ids.has(project.id)) throw new Error(`${fileName}: id 与 ${ids.get(project.id)} 重复`);
    if (repoUrls.has(repoKey)) throw new Error(`${fileName}: repoUrl 与 ${repoUrls.get(repoKey)} 重复`);
    ids.set(project.id, fileName);
    repoUrls.set(repoKey, fileName);
    // 三语内容：短字段 + 正文 HTML。源语言槽位用原文渲染（等于现有 readmeHtml），另两语再翻。
    const sourceLang = meta.language;
    project.i18n = await buildI18n(translator, project, sourceLang);
    const readmeHtmlByLang = {};
    for (const lang of I18N_LANGS) {
      readmeHtmlByLang[lang] =
        lang === sourceLang
          ? project.readmeHtml
          : renderReadmeHtml(await translator.translateMarkdown(project.readmeMarkdown, lang, sourceLang));
    }
    project.readmeHtmlByLang = readmeHtmlByLang;
    projects.push(project);
  }

  // status: hidden 的文档不参与展示，也不进任何聚合
  const visible = projects.filter((project) => project.status !== 'hidden');
  const aggregates = aggregateProjects(visible);
  const categoryLabels = await buildCategoryLabels(translator, visible);
  // i18n.category 直接复用 categoryLabels 的结果，不再单独打一次翻译接口
  for (const project of visible) {
    for (const lang of I18N_LANGS) {
      project.i18n[lang].category = categoryLabels[lang][project.category] ?? project.category;
    }
  }
  await translator.flush(); // 在线模式把新增译文写回缓存；离线模式无改动

  await fs.rm(outputPath, { recursive: true, force: true });
  // 列表文件保持轻量：正文 HTML 与内部字段只放在 projects/<id>.json
  await writeJson(path.join(outputPath, 'projects.json'), {
    generatedAt: new Date().toISOString(),
    total: visible.length,
    projects: visible.map(({ readmeHtml, readmeHtmlByLang, readmeMarkdown, status, ...project }) => project),
    tags: aggregates.tags,
    authors: aggregates.authors,
    categories: aggregates.categories,
    categoryLabels,
  });

  for (const { readmeHtml, readmeMarkdown, status, ...project } of visible) {
    await writeJson(path.join(outputPath, 'projects', `${project.id}.json`), { ...project, readmeHtml });
  }

  return { projects: visible, outputDir: outputPath, aggregates };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildIndex()
    .then(({ projects, outputDir }) => {
      console.log(`Built ${projects.length} project(s) from ${reposDir}`);
      console.log(`Output: ${outputDir}`);
      if (offline) console.log('GitHub enrichment: skipped (--offline)');
    })
    .catch((err) => {
      console.error(`[build-index] ${err.message}`);
      process.exitCode = 1;
    });
}
