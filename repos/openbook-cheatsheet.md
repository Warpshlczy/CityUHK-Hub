---
title: OpenBook Aqua · 中英双语开卷材料制作 Skill
author: Y15BeTa
authorName: Yu Wenyan
major: CS
enrollmentYear: 2026
repoUrl: https://github.com/Y15BeTa/openbook-cheatsheet
summary: 为习惯用中文复习、用英文作答的同学做的开卷材料整理工具。从单词表或考点索引就能找到对应的原理、例题和英文解答。仓库里有 CityU CS5187 的水色和黑白 PDF 样张。
tags: [开卷考试, 复习资料, 中英双语, typst, agent-skills, cheatsheet]
category: 学习辅助
language: zh-CN
---

我做了一个整理英文开卷考试材料的 AI Skill，适合资料不限页数的开卷考试。它把词表、知识点和习题用编号串起来，记得一个英文术语，就能顺着编号查到原理和例题。

可以先试试 [CS5187 水色合订样张](https://github.com/Y15BeTa/openbook-cheatsheet/blob/main/docs/cs5187-book-color.pdf)。下载后在第一页找到 **pooling（池化）**，点 **K3** 看最大池化和平均池化的区别，点 **P1** 看图解例题和英文解答。例题右上角的 **K3** 还能跳回原理。打印出来或分册装订后，按相同的编号也能找到。样张里的题目和数据都是自拟的。

## Features

- 按考点合并课件、Tutorial、Quiz、作业和往年卷等资料，去重后保留出处和原题号。
- 按需组合单词表、知识点、习题、PPT 精读、英文答题示例、公式表、画图示例和案例库。
- 用 Typst 排成 A4 横版三栏，尽量把题目和答案放在一起。可选水色版或[高对比黑白版](https://github.com/Y15BeTa/openbook-cheatsheet/blob/main/docs/cs5187-book-mono.pdf)。
- 后续补题可保留原编号，更新目录，已经打印的材料也可以单独加补页。
