# Plasmid Viewer

English | [简体中文](README.zh-CN.md)

GenBank and SnapGene plasmid viewer & feature editor for Orca Desktop editor tabs, featuring a synchronized sequence-and-map split layout with base-level zoom.

![Plasmid Viewer showing the circular pUC19 map and double-stranded sequence](images/cover.png)

## Installation

- **Install from the Orca Community Directory**: [Open in Orca](https://orca.dev/plugins/luxiangze.plasmid-viewer?catalog=community)
- **Install via Orca CLI**:

```sh
orca plugin install luxiangze/plasmid-viewer@v0.2.2
```

> This plugin runs inside a `sandboxed-ui` isolated editor frame and requests no extra host capabilities (`capabilities: []`). Confirm the one-time approval prompt in Orca when installing or enabling it.

## Supported Formats

| Format | Extensions | Content Mode |
| --- | --- | --- |
| GenBank | `.gb`, `.gbk` | Text parsing (multi-record supported) |
| SnapGene | `.dna` | Binary bytes parsing |

## Features

- **Side-by-side split view**: Displays the double-stranded DNA sequence and feature tracks on the left and a circular or linear vector map on the right in a clean high-contrast light interface, automatically switching map topology from the file record.
- **Geneious-inspired vector rendering**: Preserves original feature colors and strand arrowheads, adaptive tick marks, curved internal labels, collision-free external callouts, and an interactive hover feature inspector.
- **Feature filtering & right-click hide**: Right-click any feature on the sequence or map to hide that annotation, hide all annotations of the same type, or restore hidden annotations; manage visibility from the header `Features` drawer (search, type filter chips, default-on full-length `source` hiding, and one-click restore).
- **Double-click feature & DNA editing**: Double-click any feature label or arrow (on the circular/linear map, sequence view, or `Features` drawer) or click `Edit` in the right-click menu / detail inspector to update its name, type, coordinates, strand direction, color, note, or `5'→3'` DNA sequence (with automatic coordinate synchronization across the plasmid), saving directly back to `.gb` / `.gbk` and `.dna` files.
- **Direct DNA sequence editing & Undo/Redo**: Type (`A/T/G/C/N`), paste raw DNA or FASTA, cut, or delete (`Backspace`/`Delete`) directly inside the Sequence panel, or use the header `Edit Seq` dialog and right-click sequence actions (`Edit / Replace Sequence…`, `Insert Sequence Here…`, `Reverse Complement Selection`, `Delete Selected Sequence`) with live bp/GC%/feature-impact preview and multi-step `⌘Z` / `⇧⌘Z` Undo/Redo.
- **Feature detail inspector**: Inspect all parsed GenBank qualifiers (`/product`, `/note`, `/gene`, `/protein_id`, etc.), GC%/Tm metrics, and protein translation (annotated or computed), with one-click copy for DNA, reverse complement, and protein sequence.
- **Biological overlay layers**: Toggle **Unique Restriction Sites** (rendered in both the sequence view and circular/linear maps), **CDS Translations**, **ORFs**, and **Primers** from the header `Layers` popover.
- **Live GC%/Tm metrics & coordinate jump**: View real-time selection span, GC%, and estimated oligo Tm (8–60 bp) in the header, and jump to any 1-based position (`1500`) or range (`1046..1906`) directly.
- **Smooth base-level zoom & navigation**: Zoom smoothly down to base-pair resolution via the zoom slider or `Bases` / `Full` toggle, rotate or pan via trackpad/drag, and jump across regions using the zoomed minimap.
- **Multi-record & bilingual local rendering**: Switch between records in multi-record GenBank files from the header dropdown. Automatically adapts UI text between English and Simplified Chinese using Orca's `orca.locale`, and renders 100% offline with zero network requests (up to 64 MiB per file).

## Screenshots

### SnapGene Multi-Track Circular Map

![SnapGene multi-track circular plasmid map](images/snapgene-circular.png)

### Linear DNA Topology View

![Linear DNA topology map and sequence](images/linear-map.png)

### Multi-Record GenBank Switcher

![Multi-record GenBank switcher view](images/genbank-multi-record.png)

## Requirements & Parser Notes

- Requires **Orca Desktop `>=1.4.248`** with isolated editor frames enabled (`frame: "isolated"`).
- SnapGene feature names, ranges, strands, and colors are parsed by `@teselagen/bio-parsers`, which omits certain feature qualifiers (such as `note` and `label`) as well as standalone primer blocks.

## Local Development

Run the following commands from the plugin root. `dist/` holds the editor entry and bundled local assets referenced by `orca-plugin.json`:

```sh
pixi exec --spec nodejs=24.14.1 npm ci
pixi exec --spec nodejs=24.14.1 npm run build
orca plugin validate .
orca plugin check .
orca plugin dev watch . --check
```

Once the development plugin is loaded, open any `.gb`, `.gbk`, or `.dna` file from Orca's file explorer, or open the sample file directly:

```sh
orca plugin open local.plasmid-viewer --editor ./sample.gb
```

## License

Licensed under the GNU General Public License v3.0 (`GPL-3.0-only`). See [LICENSE](LICENSE) for full terms, and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [dist/dependency-licenses.md](dist/dependency-licenses.md) for third-party attributions.
