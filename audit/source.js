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
          'User-Agent': 'PortfolioAuditCLI/2.0 (+node)',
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

async function loadTarget(target) {
  const isUrl = isHttpUrl(target);
  const performance = {
    requestsCount: 0,
    totalBytes: 0,
    largestFiles: [],
    missingAssets: []
  };
  const fileSizes = [];
  const cssList = [];
  let html = '';

  if (isUrl) {
    const mainRes = await fetchUrl(target);
    performance.requestsCount += 1;
    performance.totalBytes += mainRes.buffer.length;
    fileSizes.push({ name: target, bytes: mainRes.buffer.length });
    html = mainRes.buffer.toString('utf8');

    for (const ref of extractAssetsFromHtml(html)) {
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

    for (const ref of extractAssetsFromHtml(html)) {
      if (isHttpUrl(ref) || ref.startsWith('//')) continue;
      const cleanRef = ref.split('?')[0].split('#')[0];
      const candidate = path.resolve(path.dirname(indexPath), cleanRef);
      if (!fs.existsSync(candidate)) {
        performance.missingAssets.push(ref);
      }
    }
  }

  performance.largestFiles = fileSizes.sort((a, b) => b.bytes - a.bytes).slice(0, 5);

  return {
    target,
    mode: isUrl ? 'url' : 'local',
    html,
    cssList,
    performance
  };
}

module.exports = { loadTarget, isHttpUrl };