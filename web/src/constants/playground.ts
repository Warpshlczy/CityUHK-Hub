import type { Project } from '../types';

/**
 * 彩蛋仓库：这些 id 的仓库在首页、搜索与分类页签里隐藏，只在 /playground 展示。
 * 按 id 标记而不是 category，保证常规目录里只剩五个固定分类。
 *
 * ponytail: 新增彩蛋仓库时把 id 加进这里，不需要改校验 schema。
 */
export const PLAYGROUND_PROJECT_IDS = new Set([
  'jikoschnee-delta-harmonica-macro',
  'pai233-naiwauhk',
]);

/** 首页连点黑猫多少次解锁彩蛋入口 */
export const UNLOCK_CLICKS = 3;

export function isPlaygroundProject(project: Pick<Project, 'id'>): boolean {
  return PLAYGROUND_PROJECT_IDS.has(project.id);
}

/**
 * 只用于「展示层」过滤。数据源 projects.json 里仍保留这些条目，
 * 所以 total / authors / categories 计数不受影响（需求：隐藏但计入总数）。
 */
export function filterOutPlayground<T extends Pick<Project, 'id'>>(
  projects: T[],
): T[] {
  return projects.filter((project) => !isPlaygroundProject(project));
}
