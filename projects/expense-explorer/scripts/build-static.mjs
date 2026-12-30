import { cp, readFile, rm, writeFile } from 'node:fs/promises';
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

const deployHtml = await readFile(deployHtmlPath, 'utf8');

try {
  await writeFile(deployHtmlPath, await readFile(sourceHtmlPath, 'utf8'));
  await rm(distPath, { recursive: true, force: true });
  run('tsc', ['-b']);
  run('vite', ['build']);
  // Publish what was just built. This script used to restore the old
  // index.html here, which left the checked-in deploy frozen in January
  // while the source moved on.
  await cp(resolve(distPath, 'index.html'), deployHtmlPath);
  await rm(resolve(projectRoot, 'assets'), { recursive: true, force: true });
  await cp(resolve(distPath, 'assets'), resolve(projectRoot, 'assets'), { recursive: true });
  await cp(resolve(distPath, 'vite.svg'), resolve(projectRoot, 'vite.svg'));
} catch (error) {
  await writeFile(deployHtmlPath, deployHtml);
  throw error;
}
