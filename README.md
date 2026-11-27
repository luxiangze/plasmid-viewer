# Plasmid Viewer

在 Orca 的编辑器标签页里只读查看 DNA 图谱、序列和注释。图谱按文件中记录的拓扑显示为环形或线性，多记录 GenBank 文件可切换记录。

| 格式 | 扩展名 |
| --- | --- |
| GenBank | `.gb`、`.gbk` |
| SnapGene | `.dna` |

单击 feature 可选中对应的序列范围。使用 `Cmd+C`（Windows 和 Linux 上为 `Ctrl+C`）复制选中的碱基。右键单击 feature 或序列选区，可在 OVE 的 `Copy` 子菜单里选择 `Copy Reverse Complement` 或 `Copy AA Sequence`。

需要 Orca 桌面版 1.4.248 或更新版本，并开启独立编辑器帧。文件内容由 Orca 提供，最大 64 MiB。图谱和序列在本地渲染。

SnapGene 的 feature 名称、范围、方向和颜色由 `@teselagen/bio-parsers` 解析。该库会略过部分 feature 限定词，例如 `note` 和 `label`，以及独立的 primer 数据块。

## 截图

- 环形 GenBank 图谱，预留 `docs/screenshots/genbank-circular.png`
- 环形 SnapGene 图谱，预留 `docs/screenshots/snapgene-circular.png`

## 本地开发

在插件根目录运行以下命令。`dist/` 保存编辑器入口和所有本地资源，Orca 从同一目录下的 `orca-plugin.json` 读取入口路径。

```sh
pixi exec --spec nodejs=24.14.1 npm ci
pixi exec --spec nodejs=24.14.1 npm run build
orca plugin check .
orca plugin dev watch . --check
```

开发插件加载后，在 Orca 的文件浏览器打开支持的文件。也可以用 `orca plugin open local.plasmid-viewer --editor ./sample.dna` 打开指定文件。

## 许可证

插件采用 GNU 通用公共许可证第 3 版（`GPL-3.0-only`）。完整条款见 [LICENSE](LICENSE)。第三方代码和资源的授权声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和 [构建依赖许可清单](dist/dependency-licenses.md)。
