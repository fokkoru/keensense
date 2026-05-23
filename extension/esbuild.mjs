import { build, context } from 'esbuild';
import { cpSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { resolve, relative, sep } from 'node:path';

const isWatch = process.argv.includes('--watch');

const DASHBOARD_PARTIALS = [
  'shell.css',
  'settings.css',
  'products.css',
  'stores.css',
  'lists.css',
  'logs.css',
];

function assembleDashboardCss(outdir) {
  const chunks = [];
  for (const name of DASHBOARD_PARTIALS) {
    const path = `static/dashboard/${name}`;
    let body;
    try {
      body = readFileSync(path, 'utf8');
    } catch (e) {
      throw new Error(`assembleDashboardCss: missing partial ${path}`);
    }
    chunks.push(`/* === ${name} === */\n${body}`);
  }
  writeFileSync(`${outdir}/dashboard.css`, chunks.join('\n'));
}

function transformThemeForShadow(css) {
  // Drop everything before the first :root (the @font-face blocks use relative
  // URLs that won't resolve from a content-script Shadow DOM injected into a
  // host page; theme.ts ships its own @font-face with chrome.runtime.getURL).
  const fromRoot = css.slice(css.indexOf(':root'));
  return fromRoot
    .replace(/:root\[data-theme='dark'\]/g, ":host([data-page-theme='dark'])")
    .replace(/:root\b/g, ':host');
}

const THEME_CSS_PATH = resolve('static/theme.css');
const THEME_TS_PATTERN = /shared[\\/]theme\.ts$/;

const themeShadowInject = {
  name: 'theme-shadow-inject',
  setup(build) {
    build.onLoad({ filter: THEME_TS_PATTERN }, (args) => {
      const themeTs = readFileSync(args.path, 'utf8');
      const themeCss = readFileSync(THEME_CSS_PATH, 'utf8');
      const contents = themeTs.replace('/* @__SHADOW_THEME__ */', () =>
        transformThemeForShadow(themeCss)
      );
      return { contents, loader: 'ts', watchFiles: [THEME_CSS_PATH] };
    });
  },
};

function mergeManifests(basePath, overlayPath) {
  const base = JSON.parse(readFileSync(basePath, 'utf-8'));
  const overlay = JSON.parse(readFileSync(overlayPath, 'utf-8'));

  const merged = { ...base, ...overlay };

  if (base.permissions && overlay.permissions) {
    merged.permissions = [...base.permissions, ...overlay.permissions];
  }

  return merged;
}

const STATIC_ROOT = resolve('static');

function copyStatic(outdir, browser) {
  cpSync('static', outdir, {
    recursive: true,
    filter: (src) => {
      const rel = relative(STATIC_ROOT, src).split(sep).join('/');
      if (rel === '') return true;
      if (rel.startsWith('manifest.')) return false;
      if (rel === 'dashboard.css') return false;
      if (rel === 'dashboard' || rel.startsWith('dashboard/')) return false;
      if ((browser === 'firefox' || browser === 'safari') && rel.endsWith('offscreen.html'))
        return false;
      return true;
    },
  });
}

async function buildTarget({ browser, outdir, target, backgroundEntry, backgroundFormat }) {
  mkdirSync(outdir, { recursive: true });

  copyStatic(outdir, browser);
  assembleDashboardCss(outdir);

  const manifest = mergeManifests(`static/manifest.base.json`, `static/manifest.${browser}.json`);
  writeFileSync(`${outdir}/manifest.json`, JSON.stringify(manifest, null, 2));

  const shared = {
    bundle: true,
    outdir,
    target,
    minify: !isWatch,
    sourcemap: isWatch ? 'inline' : false,
    entryNames: '[name]',
    jsx: 'automatic',
    jsxImportSource: 'preact',
  };

  const esmEntries = ['src/popup/index.tsx', 'src/dashboard/dashboard-init.tsx'];

  if (browser !== 'firefox' && browser !== 'safari') {
    esmEntries.push('src/offscreen/offscreen.ts');
  }

  const esmOptions = {
    ...shared,
    entryPoints: esmEntries,
    format: 'esm',
  };

  const backgroundOptions = {
    ...shared,
    entryPoints: [backgroundEntry],
    format: backgroundFormat,
  };

  const iifeOptions = {
    ...shared,
    entryPoints: [
      'src/content/content.ts',
      'src/content/detect-probe.ts',
      'src/injected/price-extractor.ts',
    ],
    format: 'iife',
    plugins: [themeShadowInject],
  };

  const cssOptions = {
    entryPoints: ['dashboard-css-watch'],
    bundle: false,
    write: false,
    plugins: [
      {
        name: 'dashboard-css-watch',
        setup(build) {
          build.onResolve({ filter: /^dashboard-css-watch$/ }, () => ({
            path: 'dashboard-css-watch',
            namespace: 'dashboard-css-watch',
          }));
          build.onLoad({ filter: /.*/, namespace: 'dashboard-css-watch' }, () => ({
            contents: '',
            loader: 'js',
            watchFiles: DASHBOARD_PARTIALS.map((p) => resolve(`static/dashboard/${p}`)),
            watchDirs: [resolve('static/dashboard')],
          }));
          build.onEnd((result) => {
            if (result.errors.length === 0) assembleDashboardCss(outdir);
          });
        },
      },
    ],
  };

  if (isWatch) {
    const ctx1 = await context(esmOptions);
    const ctx2 = await context(backgroundOptions);
    const ctx3 = await context(iifeOptions);
    const ctx4 = await context(cssOptions);
    await Promise.all([ctx1.watch(), ctx2.watch(), ctx3.watch(), ctx4.watch()]);
  } else {
    await Promise.all([build(esmOptions), build(backgroundOptions), build(iifeOptions)]);
  }
}

cpSync('node_modules/uplot/dist/uPlot.min.css', 'static/uPlot.min.css');

rmSync('dist', { recursive: true, force: true });

const targets = [
  {
    browser: 'chrome',
    outdir: 'dist/chrome',
    target: 'chrome120',
    backgroundEntry: 'src/background/service-worker.ts',
    backgroundFormat: 'esm',
  },
  {
    browser: 'firefox',
    outdir: 'dist/firefox',
    target: 'firefox140',
    backgroundEntry: 'src/background/background-document.ts',
    backgroundFormat: 'iife',
  },
  {
    browser: 'edge',
    outdir: 'dist/edge',
    target: 'edge120',
    backgroundEntry: 'src/background/service-worker.ts',
    backgroundFormat: 'esm',
  },
  {
    browser: 'safari',
    outdir: 'dist/safari',
    target: 'safari17',
    backgroundEntry: 'src/background/background-document.ts',
    backgroundFormat: 'iife',
  },
];

if (isWatch) {
  const browserArg = process.argv.find((a) => a.startsWith('--browser='));
  const browser = browserArg ? browserArg.split('=')[1] : 'chrome';
  const target = targets.find((t) => t.browser === browser) || targets[0];
  await buildTarget(target);
  console.log(`Watching (${target.browser})...`);
} else {
  for (const target of targets) {
    await buildTarget(target);
  }
  console.log(`Build complete (${targets.map((t) => t.browser).join(' + ')}).`);
}
