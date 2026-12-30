import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDir, '..');
const sourceHtmlPath = resolve(projectRoot, 'index.html.source');
const deployHtmlPath = resolve(projectRoot, 'index.html');
const distPath = resolve(projectRoot, 'dist');

const run = (command, args) => {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) throw new Error(command + ' exited with ' + result.status);
};

const assets = resolve(projectRoot, 'assets');
const deployHtml = await readFile(deployHtmlPath, 'utf8');

try {
  await writeFile(deployHtmlPath, await readFile(sourceHtmlPath, 'utf8'));
  await rm(distPath, { recursive: true, force: true });
  run('tsc', ['-b']);
  run('vite', ['build']);
  // Keep the previous hashed bundles usable until the new HTML is in place.
  await cp(resolve(distPath, 'assets'), assets, { recursive: true, force: false });
  await cp(resolve(distPath, 'vite.svg'), resolve(projectRoot, 'vite.svg'));
  await cp(resolve(distPath, 'index.html'), deployHtmlPath);
} catch (error) {
  await writeFile(deployHtmlPath, deployHtml);
  throw error;
}

const current = await readdir(resolve(distPath, 'assets'));
for (const name of await readdir(assets)) {
  if (!current.includes(name) && deployHtml.includes('assets/' + name)) await rm(resolve(assets, name));
}
