'use strict';

function parseAttributes(rawAttrs) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const key = match[1].toLowerCase();
    attrs[key] = match[2] ?? match[3] ?? match[4] ?? '';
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

function checkStructureAndSeo(html) {
  const seo = { checks: [], issues: [] };
  const security = { checks: [], issues: [] };

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';
  seo.checks.push({ name: 'title', value: title || null });
  if (!title) {
    seo.issues.push('Отсутствует тег <title>.');
  } else if (title.length < 15 || title.length > 70) {
    seo.issues.push(`Длина <title> (${title.length} симв.) вне диапазона 15–70.`);
  }

  const metas = [];
  for (const m of html.matchAll(/<meta\b([^>]*)>/gi)) {
    metas.push(parseAttributes(m[1]));
  }

  const description = metas.find((x) => x.name === 'description')?.content?.trim() || '';
  seo.checks.push({ name: 'meta_description', value: description || null });
  if (!description) {
    seo.issues.push('Отсутствует <meta name="description">.');
  } else if (description.length < 50 || description.length > 165) {
    seo.issues.push(`Длина description (${description.length} симв.) вне диапазона 50–165.`);
  }

  const ogKeys = metas
    .filter((x) => x.property && x.property.startsWith('og:'))
    .map((x) => x.property);
  seo.checks.push({ name: 'open_graph', value: ogKeys });
  for (const reqOg of ['og:title', 'og:description', 'og:image']) {
    if (!ogKeys.includes(reqOg)) {
      seo.issues.push(`Не хватает Open Graph тега ${reqOg}.`);
    }
  }

  const h1Count = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].length;
  seo.checks.push({ name: 'h1_count', value: h1Count });
  if (h1Count === 0) seo.issues.push('На странице нет тега <h1>.');
  if (h1Count > 1) seo.issues.push(`Найдено несколько <h1> (${h1Count}).`);

  const imgs = [...html.matchAll(/<img\b([^>]*)>/gi)].map((m) => parseAttributes(m[1]));
  const missingAlt = imgs.filter((attrs) => !Object.prototype.hasOwnProperty.call(attrs, 'alt')).length;
  seo.checks.push({ name: 'imgs_total', value: imgs.length });
  seo.checks.push({ name: 'imgs_missing_alt', value: missingAlt });
  if (missingAlt > 0) seo.issues.push(`У ${missingAlt} изображений отсутствует атрибут alt.`);

  let unsafeBlank = 0;
  const httpLinks = [];
  for (const m of html.matchAll(/<a\b([^>]*)>/gi)) {
    const attrs = parseAttributes(m[1]);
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

  for (const m of html.matchAll(/\b(?:src|href|action)\s*=\s*["'](http:\/\/[^"']+)["']/gi)) {
    if (!httpLinks.includes(m[1])) httpLinks.push(m[1]);
  }

  security.checks.push({ name: 'target_blank_without_noopener', value: unsafeBlank });
  security.checks.push({ name: 'http_links', value: httpLinks });

  if (unsafeBlank > 0) {
    security.issues.push(`Найдено ${unsafeBlank} ссылок с target="_blank" без noopener/noreferrer.`);
  }
  if (httpLinks.length > 0) {
    security.issues.push(`Найдены http:// ссылки (${httpLinks.length}): ${httpLinks.slice(0, 5).join(', ')}`);
  }

  return { seo, security };
}

module.exports = { checkStructureAndSeo, parseAttributes };