import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractFile } from '@electron/asar';
import { packager } from '@electron/packager';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const dist = path.join(root, 'dist');
const current = path.join(dist, 'current');
const appDirectory = 'Create Studio-win32-x64';
const executable = path.join(appDirectory, 'Create Studio.exe');
const appArchive = path.join(appDirectory, 'resources', 'app.asar');
const wasmDirectory = path.join(root, '.build', 'rust-core', 'wasm32-unknown-unknown', 'release');
const wasmArtifact = path.join(wasmDirectory, 'create_studio_core.wasm');
const resourceWasmName = 'create_studio_resources.wasm';

const files = [
  'index.html',
  'renderer.bundle.js',
  'src/ui/app.js',
  'src/ui/library-ui.js',
  'src/ui/controls-ui.js',
  'src/ui/transport-ui.js',
  'src/ui/processing-ui.js',
  'src/ui/block-ui.js',
  'src/ui/flow-ui.js',
  'src/ui/recipe-ui.js',
  'src/ui/review-ui.js',
  'src/ui/loading.js',
  'src/styles/style.css',
  'src/styles/steampunk.css',
  'src/styles/workshop.css',
  'src/styles/engineering.css',
  'assets/app-icon.png',
  'assets/app-icon.ico',
  'desktop/main.cjs',
  'desktop/preload.cjs',
  'desktop/resources.cjs',
  'desktop/project-folders.cjs',
  'licenses/three-MIT.txt',
  'THIRD_PARTY_NOTICES.md',
];

function packagedVersion(directory) {
  const manifest = extractFile(path.join(directory, appArchive), 'package.json');
  return JSON.parse(manifest.toString('utf8')).version;
}

async function verifyEmbeddedWasm(directory) {
  const wasm = await fs.readFile(wasmArtifact);
  if (!wasm.length) throw new Error(`The Rust/Wasm artifact is empty: ${wasmArtifact}`);

  const bundle = extractFile(path.join(directory, appArchive), 'renderer.bundle.js').toString('utf8');
  if (!bundle.includes(wasm.toString('base64'))) {
    throw new Error('The prepared renderer does not embed the current Rust/Wasm artifact; refusing to publish a JS-only or stale package');
  }

  const resourceWasm = await fs.readFile(path.join(wasmDirectory, resourceWasmName));
  const workerWasm = await fs.readFile(path.join(directory, appDirectory, 'resources', 'resources', resourceWasmName));
  if (!resourceWasm.length || !workerWasm.equals(resourceWasm)) {
    throw new Error('The resource worker does not have the current Rust/Wasm artifact');
  }
}

async function archiveCurrent() {
  try {
    await fs.lstat(current);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  let version = 'unknown';
  try {
    const installedVersion = packagedVersion(current);
    if (typeof installedVersion === 'string' && /^[0-9][0-9A-Za-z.+-]*$/.test(installedVersion)) {
      version = `v${installedVersion}`;
    }
  } catch {
    // Keep an incomplete previous package too, even if it has no readable version.
  }

  const archive = path.join(dist, 'archive');
  await fs.mkdir(archive, { recursive: true });
  const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  const destination = path.join(archive, `${version}-${timestamp}-${randomUUID().slice(0, 8)}`);
  await fs.rename(current, destination);
  return destination;
}

async function publish(output) {
  // Serialize the short publication step while allowing packaging in isolated directories.
  const lock = path.join(dist, '.publish-lock');
  await fs.mkdir(lock);
  try {
    const archived = await archiveCurrent();
    try {
      await fs.rename(output, current);
    } catch (error) {
      if (archived) {
        try {
          await fs.rename(archived, current);
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            `Could not publish the package or restore the previous build from ${archived}`,
          );
        }
      }
      throw error;
    }
  } finally {
    await fs.rmdir(lock);
  }
}

await fs.mkdir(dist, { recursive: true });
const work = await fs.mkdtemp(path.join(dist, '.package-'));
try {
  const stage = path.join(work, 'stage');
  const resourceStage = path.join(work, 'resources');
  const output = path.join(work, 'output');
  for (const name of files) {
    const destination = path.join(stage, name);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(path.join(root, name), destination);
  }
  await fs.cp(path.join(root, 'resources'), resourceStage, { recursive: true });
  await fs.copyFile(path.join(wasmDirectory, resourceWasmName), path.join(resourceStage, resourceWasmName));
  await fs.writeFile(path.join(stage, 'package.json'), JSON.stringify({
    name: 'create-studio',
    productName: 'Create Studio',
    version: pkg.version,
    description: pkg.description,
    main: 'desktop/main.cjs',
    author: 'Create Studio',
    private: true,
  }, null, 2));

  const electronVersion = pkg.devDependencies.electron.replace(/^[^\d]*/, '');
  const apps = await packager({
    dir: stage,
    out: output,
    name: 'Create Studio',
    platform: 'win32',
    arch: 'x64',
    electronVersion,
    electronZipDir: process.env.CREATE_STUDIO_ELECTRON_ZIP_DIR || undefined,
    icon: path.join(root, 'assets/app-icon.ico'),
    extraResource: [resourceStage],
    asar: true,
    prune: false,
    win32metadata: {
      CompanyName: 'Create Studio',
      FileDescription: 'Create Studio — инженерная мастерская',
      ProductName: 'Create Studio',
      InternalName: 'CreateStudio',
    },
    appVersion: pkg.version,
    buildVersion: pkg.version,
  });
  const app = await fs.stat(path.join(output, executable));
  if (apps.length !== 1 || !app.isFile() || app.size === 0 || packagedVersion(output) !== pkg.version) {
    throw new Error('The packaged application is incomplete or has an unexpected version');
  }
  await verifyEmbeddedWasm(output);

  await publish(output);
  console.log(path.join(current, executable));
} finally {
  await fs.rm(work, { recursive: true, force: true });
}
