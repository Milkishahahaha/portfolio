#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { URL } = require('url');

const ASSET_EXTS = new Set([
  '.html', '.css', '.js', '.mjs', '.json',
  '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp4', '.webm', '.mp3', '.ogg', '.pdf'
]);

function printUsage() {
  console.error('Использование: node audit.js <папка или URL> [--json]');
}

function isHttpUrl(target) {
  return /^https?:\/\//i.test(target);
}

function fetchUrl(targetUrl, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const req = client.get(
      parsed,
      {
        headers: {
          'User-Agent': 'PortfolioAuditCLI/1.0 (+node)',
          'Accept': '*/*'
        }
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && maxRedirects > 0) {
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          res.resume();
          resolve(fetchUrl(nextUrl, maxRedirects - 1));
          return;
        }

        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status,
            headers: res.headers,
            buffer: Buffer.concat(chunks)
          });
        });
      }
    );

    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy(new Error(`Таймаут запроса: ${targetUrl}`));
    });
  });
}

function walkDir(dirPath) {
  const result = [];
  const stack = [dirPath];

  while (stack.length) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        result.push(fullPath);
      }
    }
  }
  return result;
}

function parseAttributes(rawAttrs) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const key = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = value;
  }
  return attrs;
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseHexColor(input) {
  if (!input) return null;
  const s = input.trim().toLowerCase();
  const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = hex.split('').map((c) => c + c).join('');
    }
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16)
    };
  }
  const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgbMatch) {
    return {
      r: Math.min(255, Math.max(0, Number(rgbMatch[1]))),
      g: Math.min(255, Math.max(0, Number(rgbMatch[2]))),
      b: Math.min(255, Math.max(0, Number(rgbMatch[3])))
    };
  }
  return null;
}

function relativeLuminance({ r, g, b }) {
  const toLin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function contrastRatio(c1, c2) {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractAssetsFromHtml(html) {
  const refs = new Set();
  const patterns = [
    /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi,
    /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi,
    /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi,
    /<source\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi
  ];

  for (const re of patterns) {
    let m;
    while ((m = re.exec(html)) !== null) {
      const ref = m[1].trim();
      if (!ref || ref.startsWith('data:') || ref.startsWith('blob:') || ref.startsWith('#')) continue;
      refs.add(ref);
    }
  }
  return Array.from(refs);
}

function auditHtmlAndCss(html, cssList, sourceType) {
  const seo = { checks: [], issues: [] };
  const a11y = { checks: [], issues: [] };
  const security = { checks: [], issues: [] };

  // --- SEO ---
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';
  seo.checks.push({ name: 'title', value: title || null });
  if (!title) {
    seo.issues.push('Отсутствует тег <title>.');
  } else if (title.length < 15 || title.length > 70) {
    seo.issues.push(`Длина <title> (${title.length} симв.) вне рекомендуемого диапазона 15–70.`);
  }

  const metaRegex = /<meta\b([^>]*)>/gi;
  const metas = [];
  let m;
  while ((m = metaRegex.exec(html)) !== null) {
    metas.push(parseAttributes(m[1]));
  }

  const description = metas.find((x) => x.name === 'description')?.content?.trim() || '';
  seo.checks.push({ name: 'meta_description', value: description || null });
  if (!description) {
    seo.issues.push('Отсутствует <meta name="description">.');
  } else if (description.length < 50 || description.length > 165) {
    seo.issues.push(`Длина description (${description.length} симв.) вне диапазона 50–165.`);
  }

  const ogTags = metas.filter((x) => x.property && x.property.startsWith('og:'));
  const ogKeys = ogTags.map((x) => x.property);
  seo.checks.push({ name: 'open_graph', value: ogKeys });
  for (const requiredOg of ['og:title', 'og:description', 'og:image']) {
    if (!ogKeys.includes(requiredOg)) {
      seo.issues.push(`Не хватает Open Graph тега ${requiredOg}.`);
    }
  }

  const h1Matches = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  const h1Count = h1Matches.length;
  seo.checks.push({ name: 'h1_count', value: h1Count });
  if (h1Count === 0) seo.issues.push('На странице нет тега <h1>.');
  if (h1Count > 1) seo.issues.push(`Найдено несколько <h1> (${h1Count}); обычно нужен один.`);

  const imgMatches = [...html.matchAll(/<img\b([^>]*)>/gi)];
  let missingAlt = 0;
  for (const img of imgMatches) {
    const attrs = parseAttributes(img[1]);
    if (!Object.prototype.hasOwnProperty.call(attrs, 'alt')) {
      missingAlt++;
    }
  }
  seo.checks.push({ name: 'imgs_total', value: imgMatches.length });
  seo.checks.push({ name: 'imgs_missing_alt', value: missingAlt });
  if (missingAlt > 0) {
    seo.issues.push(`У ${missingAlt} изображений отсутствует атрибут alt.`);
  }

  // --- A11Y ---
  const htmlMatch = html.match(/<html\b([^>]*)>/i);
  const htmlLang = htmlMatch ? parseAttributes(htmlMatch[1]).lang || '' : '';
  a11y.checks.push({ name: 'html_lang', value: htmlLang || null });
  if (!htmlLang) {
    a11y.issues.push('У <html> не указан атрибут lang.');
  }

  const headings = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)].map((x) => Number(x[1]));
  a11y.checks.push({ name: 'headings_order', value: headings });
  for (let i = 1; i < headings.length; i++) {
    if (headings[i] - headings[i - 1] > 1) {
      a11y.issues.push(`Пропущен уровень заголовка: h${headings[i - 1]} -> h${headings[i]}.`);
    }
  }

  const ariaCount = [...html.matchAll(/\baria-[a-z0-9-]+\s*=/gi)].length;
  a11y.checks.push({ name: 'aria_attributes_count', value: ariaCount });
  if (ariaCount === 0) {
    a11y.issues.push('Не найдено ни одного aria-* атрибута.');
  }

  const inlineContrastWarnings = [];
  const styleAttrMatches = [...html.matchAll(/\bstyle\s*=\s*["']([^"']*)["']/gi)];
  for (const sm of styleAttrMatches) {
    const decls = sm[1];
    const colorM = decls.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
    const bgM = decls.match(/background(?:-color)?\s*:\s*([^;]+)/i);
    if (colorM && bgM) {
      const c1 = parseHexColor(colorM[1]);
      const c2 = parseHexColor(bgM[1]);
      if (c1 && c2) {
        const ratio = contrastRatio(c1, c2);
        if (ratio < 4.5) {
          inlineContrastWarnings.push(`Низкий контраст в inline-стиле: ${ratio.toFixed(2)}:1 (< 4.5:1).`);
        }
      }
    }
  }

  const combinedCss = cssList.join('\n');
  const cssRuleMatches = [...combinedCss.matchAll(/([^{}]+)\{([^{}]+)\}/g)];
  let cssContrastChecks = 0;
  for (const rm of cssRuleMatches) {
    const selector = rm[1].trim();
    const body = rm[2];
    const colorM = body.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
    const bgM = body.match(/background(?:-color)?\s*:\s*([^;]+)/i);
    if (colorM && bgM) {
      const c1 = parseHexColor(colorM[1]);
      const c2 = parseHexColor(bgM[1]);
      if (c1 && c2) {
        cssContrastChecks++;
        const ratio = contrastRatio(c1, c2);
        if (ratio < 4.5) {
          a11y.issues.push(`Низкий контраст в CSS (${selector}): ${ratio.toFixed(2)}:1 (< 4.5:1).`);
        }
      }
    }
  }
  a11y.checks.push({ name: 'css_color_pairs_checked', value: cssContrastChecks });
  a11y.issues.push(...inlineContrastWarnings);

  // --- SECURITY ---
  const anchorMatches = [...html.matchAll(/<a\b([^>]*)>/gi)];
  let unsafeBlank = 0;
  const httpLinks = [];

  for (const am of anchorMatches) {
    const attrs = parseAttributes(am[1]);
    const href = (attrs.href || '').trim();
    const target = (attrs.target || '').trim();
    const rel = (attrs.rel || '').toLowerCase();

    if (target === '_blank' && (!rel.includes('noopener') || !rel.includes('noreferrer'))) {
      unsafeBlank++;
    }
    if (/^http:\/\//i.test(href)) {
      httpLinks.push(href);
    }
  }

  const allUrlMatches = [...html.matchAll(/\b(?:src|href|action)\s*=\s*["'](http:\/\/[^"']+)["']/gi)];
  for (const um of allUrlMatches) {
    if (!httpLinks.includes(um[1])) httpLinks.push(um[1]);
  }

  security.checks.push({ name: 'target_blank_without_noopener', value: unsafeBlank });
  security.checks.push({ name: 'http_links', value: httpLinks });

  if (unsafeBlank > 0) {
    security.issues.push(`Найдено ${unsafeBlank} ссылок с target="_blank" без noopener/noreferrer.`);
  }
  if (httpLinks.length > 0) {
    security.issues.push(`Найдены небезопасные http:// ссылки (${httpLinks.length}): ${httpLinks.slice(0, 5).join(', ')}`);
  }
  if (sourceType === 'url' && !/^https:\/\//i.test(html)) {
    // Плейсхолдер для будущих проверок заголовков ответа
  }

  return { seo, a11y, security };
}

async function runAudit(target) {
  const isUrl = isHttpUrl(target);
  const performance = { requestsCount: 0, totalBytes: 0, largestFiles: [], missingAssets: [] };
  let html = '';
  const cssList = [];
  const fileSizes = [];

  if (isUrl) {
    const mainRes = await fetchUrl(target);
    performance.requestsCount += 1;
    performance.totalBytes += mainRes.buffer.length;
    fileSizes.push({ name: target, bytes: mainRes.buffer.length });
    html = mainRes.buffer.toString('utf8');

    const refs = extractAssetsFromHtml(html);
    for (const ref of refs) {
      let resolvedUrl;
      try {
        resolvedUrl = new URL(ref, target).toString();
      } catch {
        continue;
      }
      try {
        const res = await fetchUrl(resolvedUrl);
        performance.requestsCount += 1;
        performance.totalBytes += res.buffer.length;
        fileSizes.push({ name: resolvedUrl, bytes: res.buffer.length });
        if (res.status >= 400) {
          performance.missingAssets.push(`${resolvedUrl} (HTTP ${res.status})`);
        }
        if (/\.css(\?|$)/i.test(resolvedUrl)) {
          cssList.push(res.buffer.toString('utf8'));
        }
      } catch (err) {
        performance.requestsCount += 1;
        performance.missingAssets.push(`${resolvedUrl} (${err.message})`);
      }
    }
  } else {
    const absTarget = path.resolve(target);
    if (!fs.existsSync(absTarget)) {
      throw new Error(`Путь не найден: ${absTarget}`);
    }

    const stat = fs.statSync(absTarget);
    const files = stat.isDirectory() ? walkDir(absTarget) : [absTarget];

    for (const filePath of files) {
      const ext = path.extname(filePath).toLowerCase();
      if (!ASSET_EXTS.has(ext) && ext !== '.html') continue;
      const buf = fs.readFileSync(filePath);
      const relName = path.relative(absTarget, filePath) || path.basename(filePath);
      performance.requestsCount += 1;
      performance.totalBytes += buf.length;
      fileSizes.push({ name: relName, bytes: buf.length });

      if (ext === '.css') {
        cssList.push(buf.toString('utf8'));
      }
    }

    const indexPath = stat.isDirectory() ? path.join(absTarget, 'index.html') : absTarget;
    if (!fs.existsSync(indexPath)) {
      throw new Error(`Не найден index.html по пути: ${indexPath}`);
    }
    html = fs.readFileSync(indexPath, 'utf8');

    const refs = extractAssetsFromHtml(html);
    for (const ref of refs) {
      if (isHttpUrl(ref) || ref.startsWith('//')) continue;
      const cleanRef = ref.split('?')[0].split('#')[0];
      const candidate = path.resolve(path.dirname(indexPath), cleanRef);
      if (!fs.existsSync(candidate)) {
        performance.missingAssets.push(ref);
      }
    }
  }

  performance.largestFiles = fileSizes
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5);

  const { seo, a11y, security } = auditHtmlAndCss(html, cssList, isUrl ? 'url' : 'local');

  return {
    target,
    mode: isUrl ? 'url' : 'local',
    checkedAt: new Date().toISOString(),
    seo,
    a11y,
    performance,
    security
  };
}

function printReport(report) {
  console.log(`\n=== ОТЧЁТ АУДИТА ПОРТФОЛИО ===`);
  console.log(`Цель: ${report.target} (${report.mode})`);

  console.log(`\n[SEO]`);
  for (const c of report.seo.checks) {
    console.log(`  - ${c.name}: ${Array.isArray(c.value) ? c.value.join(', ') || 'нет' : c.value ?? 'нет'}`);
  }
  for (const issue of report.seo.issues) console.log(`  ! ${issue}`);

  console.log(`\n[Доступность]`);
  for (const c of report.a11y.checks) {
    console.log(`  - ${c.name}: ${Array.isArray(c.value) ? c.value.join(' -> ') || 'нет' : c.value ?? 'нет'}`);
  }
  for (const issue of report.a11y.issues) console.log(`  ! ${issue}`);

  console.log(`\n[Производительность]`);
  console.log(`  - запросов/файлов: ${report.performance.requestsCount}`);
  console.log(`  - суммарный размер: ${formatBytes(report.performance.totalBytes)}`);
  if (report.performance.largestFiles.length) {
    console.log(`  - самые тяжёлые: ${report.performance.largestFiles.map((f) => `${f.name} (${formatBytes(f.bytes)})`).join(', ')}`);
  }
  for (const missing of report.performance.missingAssets) {
    console.log(`  ! битый ресурс: ${missing}`);
  }

  console.log(`\n[Безопасность]`);
  for (const c of report.security.checks) {
    console.log(`  - ${c.name}: ${Array.isArray(c.value) ? c.value.length : c.value}`);
  }
  for (const issue of report.security.issues) console.log(`  ! ${issue}`);
  console.log('');
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const target = args.find((a) => !a.startsWith('--'));

  if (!target) {
    printUsage();
    process.exit(1);
  }

  try {
    const report = await runAudit(target);
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      printReport(report);
    }
  } catch (err) {
    console.error(`Ошибка аудита: ${err.message}`);
    process.exit(1);
  }
}

main();