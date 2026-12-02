# Plasmid Viewer

[English](README.md) | 简体中文

在 Orca 桌面版的编辑器标签页中查看与标注 GenBank 和 SnapGene 质粒图谱、注释与双链序列，提供左序列右图谱的同步浏览体验、双击特征编辑和碱基级平滑缩放。

![Plasmid Viewer - pUC19 环形质粒图谱与双链序列](images/cover.png)

## 安装

- **从 Orca 社区插件目录安装**：[在 Orca 中打开](https://orca.dev/plugins/luxiangze.plasmid-viewer?catalog=community)
- **通过 Orca CLI 安装**：

```sh
orca plugin install luxiangze/plasmid-viewer@v0.2.2
```

> 本插件运行于 `sandboxed-ui` 沙箱编辑器帧内且不申请额外主机能力（`capabilities: []`），首次安装或启用时按 Orca 提示确认一次性授权即可。

## 支持格式

| 格式 | 扩展名 | 读取方式 |
| --- | --- | --- |
| GenBank | `.gb`、`.gbk` | 文本解析（支持多记录文件） |
| SnapGene | `.dna` | 二进制字节解析 |

## 主要特性

- **左右分栏同步视图**：左侧展示双链 DNA 序列与特征条带，右侧渲染环形或线性矢量图谱；采用高对比度浅色界面，并依据文件中的拓扑标记自动切换环形或线性视图。
- **Geneious 风格图谱渲染**：保留特征原有配色与方向箭头，提供自适应刻度尺、弧内文字、防碰撞外引标签以及鼠标悬停特征详情浮窗。
- **注释管理与右键隐藏**：在序列或图谱上右键单击任意注释，即可隐藏当前注释、隐藏同类型注释或恢复隐藏；通过顶部「注释」抽屉按关键词与类型筛选、一键切换“隐藏全长 `source` 注释”并随时单独或全部恢复。
- **双击特征与序列同步编辑**：双击图谱标注标签、特征箭头、序列区特征条或「注释」列表条目（也可从右键菜单或详情弹窗进入），即可编辑特征名称、类型、起止坐标、方向、颜色、备注以及对应的 `5'→3'` DNA 序列（同步自动更新全质粒与注释坐标），并直接写回 `.gb` / `.gbk` 与 `.dna` 文件。
- **直接编辑 DNA 序列与撤销/重做**：可在左侧序列视图内直接键盘输入碱基（`A/T/G/C/N`）、粘贴（支持纯碱基与 FASTA）、剪切与退格/删除（`Backspace`/`Delete`），也可通过顶栏「编辑序列」弹窗或右键菜单执行区间替换、指定位置插入、反向互补与删除；编辑前实时预览长度/GC%/注释影响，并支持多步 `⌘Z` / `⇧⌘Z` 撤销与重做。
- **注释详情检查器**：查看完整限定词（`/product`、`/note`、`/gene`、`/protein_id` 等）、GC%/Tm 指标及蛋白翻译序列（文件注释或实时翻译），支持一键复制 DNA、反向互补序列与蛋白序列。
- **生物学图层叠加**：通过顶部「图层」弹窗自由开关 **单一酶切位点**（同步显示在序列与环形/线性图谱中）、**CDS 翻译**、**开放阅读框（ORF）** 与 **引物（Primers）**。
- **选区 GC%/Tm 实时指标与坐标跳转**：选中任意序列范围时在顶栏实时显示长度、GC% 与短片段估算 Tm（8–60 bp），支持在顶栏直接输入坐标（如 `1500`）或范围（如 `1046..1906`）回车定位。
- **碱基级平滑缩放与导航**：支持右下角缩放滑块、`碱基` / `全貌` 一键切换、环形视角旋转、横向滚轮与拖拽平移，以及放大后的右上角小地图快速定位。
- **多记录与中英双语界面**：多记录 GenBank 文件可通过顶部下拉框切换记录；界面根据 Orca 语言设置（`orca.locale`）自动在英文与简体中文间切换，全部渲染在本地离线完成（无外部网络请求，单文件最大 64 MiB）。

## 界面截图

### SnapGene 多轨环形图谱

![SnapGene 多轨环形质粒图谱](images/snapgene-circular.png)

### 线性 DNA 拓扑视图

![线性 DNA 拓扑图谱与序列](images/linear-map.png)

### 多记录 GenBank 切换

![多记录 GenBank 下拉切换视图](images/genbank-multi-record.png)

## 运行要求与解析说明

- 需要 **Orca 桌面版 `>=1.4.248`**，并开启独立编辑器帧（`frame: "isolated"`）。
- SnapGene 的 feature 名称、范围、方向和颜色由 `@teselagen/bio-parsers` 解析。该库会略过部分 feature 限定词（例如 `note` 和 `label`）以及独立的 primer 数据块。

## 本地开发

在插件根目录运行以下命令。`dist/` 保存编辑器入口和所有本地资源，Orca 从同一目录下的 `orca-plugin.json` 读取入口路径：

```sh
pixi exec --spec nodejs=24.14.1 npm ci
pixi exec --spec nodejs=24.14.1 npm run build
orca plugin validate .
orca plugin check .
orca plugin dev watch . --check
```

开发插件加载后，可在 Orca 文件浏览器中直接打开支持的 `.gb`、`.gbk` 或 `.dna` 文件，也可以通过命令打开示例文件：

```sh
orca plugin open local.plasmid-viewer --editor ./sample.gb
```

## 许可证

本插件采用 GNU 通用公共许可证第 3 版（`GPL-3.0-only`），完整条款见 [LICENSE](LICENSE)。第三方代码与资源的授权声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和 [构建依赖许可清单](dist/dependency-licenses.md)。
