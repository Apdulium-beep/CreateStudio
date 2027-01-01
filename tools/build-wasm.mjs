import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = 'wasm32-unknown-unknown';
const targetDir = join(root, '.build', 'rust-core');
const manifests = [
  join(root, 'rust-core', 'Cargo.toml'),
  join(root, 'rust-core', 'resources', 'Cargo.toml'),
];
const toolchain = join(root, '.build', 'rust-toolchain');
const cargoHome = join(toolchain, 'cargo');
const cargoBin = join(cargoHome, 'bin');
const localCargo = join(cargoBin, process.platform === 'win32' ? 'cargo.exe' : 'cargo');
const useLocalCargo = existsSync(localCargo);

const env = useLocalCargo ? {
  ...process.env,
  CARGO_HOME: cargoHome,
  RUSTUP_HOME: join(toolchain, 'rustup'),
  PATH: [cargoBin, process.env.PATH].filter(Boolean).join(delimiter),
} : process.env;

for (const manifest of manifests) {
  const result = spawnSync(useLocalCargo ? localCargo : 'cargo', [
    'build', '--locked', '--offline', '--release', '--target', target,
    '--manifest-path', manifest, '--target-dir', targetDir,
  ], { cwd: root, stdio: 'inherit', env });
  if (result.error) {
    console.error(`Не удалось запустить Cargo. Для сборки нужен Rust с целью ${target}.`);
    console.error(result.error.message);
  }
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    break;
  }
}
