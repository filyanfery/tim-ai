// Mengemas aplikasi, memasangnya ke AppData\Local\Programs, lalu membuat pintasan. Jalankan: npm run kemas
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const akar = path.resolve(import.meta.dirname, '..');
const tujuan = path.join(process.env.LOCALAPPDATA, 'Programs', 'Tim AI');
const sementara = mkdtempSync(path.join(tmpdir(), 'tim-ai-kemas-'));
const [hasil] = await packager({
  dir: akar, out: sementara, name: 'Tim AI', platform: 'win32', arch: 'x64', asar: true, icon: path.join(akar, 'desktop', 'ikon.ico'),
  ignore: [/^\/(data|hasil|test)($|\/)/, /__pycache__/, /^\/desktop\/kemas\.mjs$/, /^\/BACA-DULU\.md$/],
  win32metadata: { FileDescription: 'Tim AI', ProductName: 'Tim AI' },
});

// Versi lama disingkirkan dulu; gagal di sini berarti aplikasinya masih terbuka.
const lama = `${tujuan}.lama`;
rmSync(lama, { recursive: true, force: true });
if (existsSync(tujuan)) {
  try { renameSync(tujuan, lama); } catch { console.error('Tim AI masih terbuka. Tutup dulu, lalu ulangi.'); process.exit(1); }
}
cpSync(hasil, tujuan, { recursive: true });
rmSync(lama, { recursive: true, force: true });
rmSync(sementara, { recursive: true, force: true });

const exe = path.join(tujuan, 'Tim AI.exe');
execFileSync('powershell', ['-NoProfile', '-Command', `
  $w = New-Object -ComObject WScript.Shell
  foreach ($d in 'Desktop','Programs') {
    $s = $w.CreateShortcut((Join-Path ([Environment]::GetFolderPath($d)) 'Tim AI.lnk'))
    $s.TargetPath = $env:TIM_EXE; $s.WorkingDirectory = Split-Path $env:TIM_EXE; $s.IconLocation = "$env:TIM_EXE,0"; $s.Description = 'Atur dan jalankan tim agen AI'
    $s.Save()
  }`], { env: { ...process.env, TIM_EXE: exe }, stdio: 'inherit' });
console.log(`Terpasang: ${exe}`);
