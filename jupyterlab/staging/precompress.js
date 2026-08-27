// This file is auto-generated from the corresponding file in /dev_mode
/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

/**
 * Generate precompressed (.br and .gz) siblings for the text assets of a
 * built static directory. The Jupyter server serves these siblings with a
 * matching Content-Encoding header when the browser accepts them, so the
 * heavily-compressible application bundles do not travel uncompressed.
 *
 * Usage: node precompress.js [staticDir]
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const {
  Worker,
  isMainThread,
  workerData,
  parentPort
} = require('worker_threads');

// Only compress formats that are not already compressed containers and that
// the browser fetches over the static route. Source maps are excluded: they
// are only downloaded by developer tools.
const EXTENSIONS = new Set(['.js', '.css', '.svg', '.json', '.txt', '.wasm']);
const MIN_SIZE = 1024;

function targets(staticDir) {
  const files = [];
  for (const name of fs.readdirSync(staticDir)) {
    const filePath = path.join(staticDir, name);
    const ext = path.extname(name).toLowerCase();
    if (!EXTENSIONS.has(ext)) {
      continue;
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < MIN_SIZE) {
      continue;
    }
    files.push(filePath);
  }
  return files;
}

function compressFile(filePath) {
  const content = fs.readFileSync(filePath);
  const brotli = zlib.brotliCompressSync(content, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: content.length
    }
  });
  const gzip = zlib.gzipSync(content, { level: 9 });
  // Only keep siblings that actually save bytes.
  if (brotli.length < content.length) {
    fs.writeFileSync(filePath + '.br', brotli);
  }
  if (gzip.length < content.length) {
    fs.writeFileSync(filePath + '.gz', gzip);
  }
}

function defaultStaticDir() {
  // The final asset directory: `staticDir` when the build copies its output
  // there (core mode), otherwise the build directory itself (dev mode).
  const jlab = require('./package.json').jupyterlab || {};
  return jlab.staticDir || jlab.buildDir || 'static';
}

if (isMainThread) {
  const staticDir = path.resolve(
    __dirname,
    process.argv[2] || defaultStaticDir()
  );
  if (!fs.existsSync(staticDir)) {
    console.error(`precompress: no such directory: ${staticDir}`);
    process.exit(1);
  }
  // Remove stale siblings from a previous build.
  for (const name of fs.readdirSync(staticDir)) {
    if (name.endsWith('.br') || name.endsWith('.gz')) {
      fs.unlinkSync(path.join(staticDir, name));
    }
  }
  const files = targets(staticDir);
  const workerCount = Math.min(
    files.length,
    Math.max(1, require('os').cpus().length - 1)
  );
  if (workerCount === 0) {
    process.exit(0);
  }
  const chunks = Array.from({ length: workerCount }, () => []);
  files.forEach((file, i) => chunks[i % workerCount].push(file));
  let done = 0;
  for (const chunk of chunks) {
    const worker = new Worker(__filename, { workerData: chunk });
    worker.on('exit', () => {
      done += 1;
      if (done === workerCount) {
        console.log(`precompress: compressed ${files.length} files`);
      }
    });
  }
} else {
  for (const filePath of workerData) {
    compressFile(filePath);
  }
  parentPort ? parentPort.close() : null;
}
