import { readdir, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { defineConfig } from 'vite'

const dependencyLicenseFile = 'dependency-licenses.md'

function orcaCompatibleOve() {
  const ove = /[/\\]node_modules[/\\]@teselagen[/\\]ove[/\\]/
  const teselagenBundle = /[/\\]node_modules[/\\]@teselagen[/\\][^/\\]+[/\\]index(?:\.es)?\.js$/

  return {
    name: 'orca-compatible-ove',
    enforce: 'pre',
    transform(code, id) {
      if (ove.test(id) && id.endsWith('/ove.css')) {
        return code.replace(/@font-face\s*\{[^}]*\}/g, (rule) => {
          // Blueprint provides WOFF. Use system monospace for OVE's Menlo and Monaco.
          const family = /font-family:\s*"([^"]+)"/.exec(rule)?.[1]
          if (family === 'Menlo' || family === 'Monaco') return ''
          const woff = /url\([^)]*\)\s*format\("woff"\)/.exec(rule)?.[0]
          return woff ? `@font-face { font-family: "${family}"; src: ${woff}; }` : rule
        })
      }

      if (/[/\\]lodash[/\\]_root\.js$/.test(id)) {
        return code.replace(/Function\((['"])return this\1\)\(\)/g, 'globalThis')
      }
      if (!teselagenBundle.test(id)) return
      const browserCode = code.replaceAll('Function("return this")()', 'globalThis')
      if (ove.test(id)) {
        // These legacy polyfills ship inside OVE. Chromium already provides native bind.
        return browserCode
          .replace(
            /bound = Function\("binder", [^\n]+\n/,
            'bound = function() { return binder.apply(this, arguments); };\n',
          )
          .replace(
            `return $Function('"use strict"; return (' + expressionSyntax + ").constructor;")();`,
            `switch (expressionSyntax) {
              case "async function () {}": return (async function () {}).constructor;
              case "function* () {}": return (function* () {}).constructor;
              case "async function* () {}": return (async function* () {}).constructor;
            }`,
          )
          .replace(
            '"function" != typeof e4 && (e4 = new Function("" + e4));',
            'if (typeof e4 !== "function") throw new TypeError("Expected a function");',
          )
          // OVE can render a row axis before its panel has a measured width.
          .replace(
            /(className: "veRowViewAxis veAxis",\s*height: annotationHeight,\s*)width,/,
            '$1width: Math.max(0, width),',
          )
          // Missing preferences use the default without attempting to parse an empty string.
          .replace(
            'const item = localStorage.getItem(key);',
            'const item = localStorage.getItem(key); if (item === null) return defaultValue2;',
          )
      }
      return browserCode
    },
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue
        asset.source = String(asset.source).replace(
          /(@font-face\{font-family:["']?(Icons16|Icons20)["']?;src:)url\(["']?data:font\/woff;base64,([^)"']+)["']?\)/gi,
          (_match, prefix, family, data) => {
            const filename = `${family.toLowerCase()}.woff`
            this.emitFile({
              type: 'asset',
              fileName: `assets/${filename}`,
              source: Buffer.from(data, 'base64'),
            })
            return `${prefix}url(./${filename})`
          },
        )
      }
    },
    async writeBundle({ dir }, bundle) {
      // Keep the current entry available to Orca while Vite publishes its replacement.
      const assets = join(dir, 'assets')
      const previousFiles = await readdir(assets)
      await Promise.all(previousFiles
        .filter((file) => /^(index|html2canvas\.esm)-[\w-]+\.(js|css)$/.test(file))
        .filter((file) => !bundle[`assets/${file}`])
        .map((file) => unlink(join(assets, file))))
    },
  }
}

function normalizeLicenseLineEndings() {
  return {
    name: 'normalize-license-line-endings',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const license = bundle[dependencyLicenseFile]
        if (license?.type === 'asset') {
          license.source = String(license.source).replaceAll('\r\n', '\n')
        }
      },
    },
  }
}

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [orcaCompatibleOve(), normalizeLicenseLineEndings()],
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    target: 'es2022',
    license: { fileName: dependencyLicenseFile },
    emptyOutDir: false,
    assetsInlineLimit: 0,
    modulePreload: false,
    rollupOptions: { input: resolve(import.meta.dirname, 'index.html') },
  },
})
