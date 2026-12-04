/** 全站固定五类：分类页签与侧栏都按这个顺序展示 */
export const CATEGORY_ORDER = ['学习辅助', '科学研究', '校园生活', 'AI工具', '其他'];

/** 固定分类的三语显示名，构建期直接写入 categoryLabels，不再为五个词调用翻译接口 */
export const CATEGORY_LABELS = {
  学习辅助: { en: 'Learning Support', 'zh-CN': '学习辅助', 'zh-TW': '學習輔助' },
  科学研究: { en: 'Research', 'zh-CN': '科学研究', 'zh-TW': '科學研究' },
  校园生活: { en: 'Campus Life', 'zh-CN': '校园生活', 'zh-TW': '校園生活' },
  AI工具: { en: 'AI Tools', 'zh-CN': 'AI工具', 'zh-TW': 'AI 工具' },
  其他: { en: 'Other', 'zh-CN': '其他', 'zh-TW': '其他' },
};

function categoryRank(name) {
  const index = CATEGORY_ORDER.indexOf(name);
  return index === -1 ? CATEGORY_ORDER.length : index;
}

function countValues(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function aggregateProjects(projects) {
  return {
    tags: countValues(projects.flatMap((project) => project.tags)),
    authors: countValues(projects.map((project) => project.author)),
    // 固定分类优先按 CATEGORY_ORDER 排；历史或自定义分类排在最后
    categories: countValues(projects.map((project) => project.category)).sort(
      (a, b) => categoryRank(a.name) - categoryRank(b.name),
    ),
  };
}
