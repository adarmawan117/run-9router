/**
 * auto-mitm.js
 * Otomatisasi toggle Start/Stop 9Router, bypass password, MITM Proxy Antigravity,
 * dan pergantian ikon shortcut Desktop secara otomatis.
 */

const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec, execFileSync } = require('child_process');

const ROUTER_PORT = 20128;
const ROUTER_HOST = '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.join(process.env.APPDATA || '', '9router');
const ICON_NORMAL = path.join(__dirname, 'icon.ico');
const ICON_STOP = path.join(__dirname, 'icon-stop.ico');
const LAUNCHER_CMD = path.join(__dirname, '9Router.cmd');

function getCliToken() {
  try {
    const machineIdFile = path.join(DATA_DIR, 'machine-id');
    const cliSecretFile = path.join(DATA_DIR, 'auth', 'cli-secret');
    if (!fs.existsSync(machineIdFile) || !fs.existsSync(cliSecretFile)) {
      return '';
    }
    const raw = fs.readFileSync(machineIdFile, 'utf8').trim();
    const secret = fs.readFileSync(cliSecretFile, 'utf8').trim();
    if (!raw || !secret) return '';
    return crypto.createHash('sha256').update(raw + '9r-cli-auth' + secret).digest('hex').substring(0, 16);
  } catch (e) {
    return '';
  }
}

function request(method, reqPath, body = null) {
  return new Promise((resolve, reject) => {
    const token = getCliToken();
    const req = http.request({
      hostname: ROUTER_HOST,
      port: ROUTER_PORT,
      path: reqPath,
      method: method,
      headers: {
        'Content-Type': 'application/json',
        'x-9r-cli-token': token
      },
      timeout: 10000
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = data ? JSON.parse(data) : {};
          resolve({ status: res.statusCode, data: parsed });
        } catch (err) {
          resolve({ status: res.statusCode, raw: data });
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Timeout menghubungi ${reqPath}`));
    });

    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

function isPortInUse(port, host = ROUTER_HOST, timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const finish = (inUse) => {
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

async function isRouterReady() {
  try {
    const res = await request('GET', '/api/version');
    return res.status === 200;
  } catch (e) {
    return false;
  }
}

async function getMitmStatus() {
  try {
    const res = await request('GET', '/api/cli-tools/antigravity-mitm');
    return res.status === 200 ? (res.data || {}) : null;
  } catch (e) {
    return null;
  }
}

async function launch9Router() {
  return new Promise((resolve) => {
    exec('powershell -WindowStyle Hidden -Command "Start-Process 9router.cmd -ArgumentList \'--tray\' -WindowStyle Hidden"', {
      windowsHide: true
    }, (error) => {
      resolve(!error);
    });
  });
}

function normalizeExeName(name) {
  return String(name || '').trim().toLowerCase().replace(/\.exe$/, '');
}

function isPidMatchingExe(pid, expectedExe) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 3000
    });
    const match = out.match(/^"([^"]+)","(\d+)"/m);
    if (!match || Number(match[2]) !== pid) return false;
    return !expectedExe || normalizeExeName(path.basename(match[1])) === normalizeExeName(expectedExe);
  } catch (e) {
    return false;
  }
}

function killPidTree(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 5000
    });
    return true;
  } catch (e) {
    return false;
  }
}

function readLauncherPidRecord() {
  try {
    const pidFile = path.join(DATA_DIR, 'launcher.pid');
    if (!fs.existsSync(pidFile)) return null;
    const parsed = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const cliPid = Number.isSafeInteger(parsed.cliPid) && parsed.cliPid > 0 ? parsed.cliPid : null;
    const serverPid = Number.isSafeInteger(parsed.serverPid) && parsed.serverPid > 0 ? parsed.serverPid : null;
    if (!cliPid || typeof parsed.exe !== 'string' || !parsed.exe) return null;
    return { cliPid, serverPid, exe: parsed.exe, pidFile };
  } catch (e) {
    return null;
  }
}

function find9RouterProcessPids() {
  const pids = new Set();
  try {
    const psScript = [
      "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" |",
      "Where-Object { $_.CommandLine -and (",
      "  ($_.CommandLine -match '(?i)9router(\\\\|/)cli\\.js') -or",
      "  ($_.CommandLine -match '(?i)9router' -and $_.CommandLine -match '(?i)next-server|custom-server|server\\.js')",
      ") } | Select-Object -ExpandProperty ProcessId"
    ].join(' ');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000
    });
    for (const line of out.split(/\r?\n/)) {
      const pid = parseInt(line.trim(), 10);
      if (Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid) {
        pids.add(pid);
      }
    }
  } catch (e) {}

  try {
    const netstatOut = execFileSync('netstat', ['-ano', '-p', 'TCP'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 4000
    });
    for (const line of netstatOut.split(/\r?\n/)) {
      if (!line.includes(`:${ROUTER_PORT}`) || !line.includes('LISTENING')) continue;
      const parts = line.trim().split(/\s+/);
      const pid = parseInt(parts[parts.length - 1], 10);
      if (Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid && isPidMatchingExe(pid, 'node')) {
        pids.add(pid);
      }
    }
  } catch (e) {}

  return Array.from(pids);
}

/**
 * Updates Desktop shortcuts targeting 9Router.cmd to the requested .ico file
 * and triggers Shell change notifications so Explorer redraws immediately.
 */
function updateDesktopShortcutIcon(iconPath) {
  if (!fs.existsSync(iconPath)) return [];

  const psScript = `
$targetCmd = [System.IO.Path]::GetFullPath($env:TARGET_CMD)
$targetIcon = "$($env:TARGET_ICON),0"
$desktopDirs = @(
  [Environment]::GetFolderPath('Desktop'),
  [Environment]::GetFolderPath('CommonDesktopDirectory')
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique

$shell = New-Object -ComObject WScript.Shell
$updated = @()

foreach ($dir in $desktopDirs) {
  Get-ChildItem -LiteralPath $dir -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $lnk = $shell.CreateShortcut($_.FullName)
      $lnkTarget = $lnk.TargetPath
      $isMatch = $false
      if ($lnkTarget) {
        try {
          if ([System.IO.Path]::GetFullPath($lnkTarget) -ieq $targetCmd) { $isMatch = $true }
        } catch {}
      }
      if (-not $isMatch -and $_.Name -ieq '9Router.lnk' -and $lnkTarget -like '*9Router.cmd*') {
        $isMatch = $true
      }
      if ($isMatch) {
        if ($lnk.IconLocation -ne $targetIcon) {
          $lnk.IconLocation = $targetIcon
          $lnk.Save()
        }
        $updated += $_.FullName
      }
    } catch {}
  }
}

if ($updated.Count -gt 0) {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellIconHelper {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@
  foreach ($p in $updated) {
    $ptr = [System.Runtime.InteropServices.Marshal]::StringToHGlobalUni($p)
    try {
      [ShellIconHelper]::SHChangeNotify(0x00002000, 0x0005, $ptr, [IntPtr]::Zero)
    } finally {
      [System.Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
    }
  }
  foreach ($dir in $desktopDirs) {
    $dirPtr = [System.Runtime.InteropServices.Marshal]::StringToHGlobalUni($dir)
    try {
      [ShellIconHelper]::SHChangeNotify(0x00001000, 0x0005, $dirPtr, [IntPtr]::Zero)
    } finally {
      [System.Runtime.InteropServices.Marshal]::FreeHGlobal($dirPtr)
    }
  }
  [ShellIconHelper]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
}
if ($updated.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($updated) -Compress }
`;

  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', psScript],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10000,
        env: {
          ...process.env,
          TARGET_CMD: LAUNCHER_CMD,
          TARGET_ICON: iconPath
        }
      }
    ).trim();
    return out ? JSON.parse(out) : [];
  } catch (e) {
    return [];
  }
}

async function runStartFlow(initialReady) {
  let ready = initialReady;

  if (!ready) {
    console.log('\n      -> 9Router belum aktif. Menjalankan di latar belakang (--tray)...');
    await launch9Router();

    const maxWaitMs = 30000;
    const start = Date.now();
    let connected = false;

    while (Date.now() - start < maxWaitMs) {
      await sleep(1000);
      if (await isRouterReady()) {
        connected = true;
        break;
      }
    }

    if (!connected) {
      console.log('\n[GAGAL] 9Router tidak merespon dalam 30 detik.');
      updateDesktopShortcutIcon(ICON_NORMAL);
      process.exit(1);
    }
    console.log('\n      -> 9Router web server aktif!');
  } else {
    console.log('AKTIF (Port 20128)');
  }

  // 2. Bypass Password (requireLogin: false)
  process.stdout.write('[2/4] Mengatur bypass password (requireLogin: false)... ');
  try {
    await request('PATCH', '/api/settings', { requireLogin: false });
    console.log('SUKSES');
    console.log('      -> Login dashboard dinonaktifkan (bebas buka web tanpa password).');
  } catch (err) {
    console.log('LEWATI (' + err.message + ')');
  }

  // 3. Memeriksa & Menghidupkan MITM Proxy + DNS Antigravity
  process.stdout.write('[3/4] Menyiapkan MITM Proxy untuk Antigravity... ');
  try {
    let data = (await getMitmStatus()) || {};

    if (!data.running) {
      console.log('\n      -> Memulai MITM Server (Port 443)...');
      let apiKey = 'sk_9router';
      try {
        const keysRes = await request('GET', '/api/keys');
        if (keysRes.data?.keys?.length > 0) {
          apiKey = keysRes.data.keys[0].key;
        }
      } catch (e) {}

      await request('POST', '/api/cli-tools/antigravity-mitm', {
        apiKey: apiKey,
        forceKillPort443: true
      });
      data = (await getMitmStatus()) || data;
    } else {
      console.log('SERVER SEDANG BERJALAN');
    }

    if (data.certTrusted === false) {
      console.log('      -> Memasang sertifikat Root CA...');
      await request('PATCH', '/api/cli-tools/antigravity-mitm', {
        tool: 'antigravity',
        action: 'trust-cert'
      });
    }

    if (!data.dnsStatus?.antigravity) {
      console.log('      -> Mengaktifkan DNS redirection untuk Antigravity...');
      await request('PATCH', '/api/cli-tools/antigravity-mitm', {
        tool: 'antigravity',
        action: 'enable'
      });
    }
  } catch (err) {
    console.log('\n[PERINGATAN] Gagal inisialisasi MITM: ' + err.message);
  }

  // 4. Verifikasi status akhir MITM & ubah icon Desktop ke STOP
  process.stdout.write('[4/4] Memverifikasi status akhir MITM Proxy... ');
  const verifyStart = Date.now();
  let mitmReady = false;
  let lastData = null;

  while (Date.now() - verifyStart < 15000) {
    try {
      lastData = await getMitmStatus();
      if (lastData && lastData.running && lastData.dnsStatus?.antigravity) {
        mitmReady = true;
        break;
      }
    } catch (e) {}
    await sleep(800);
    process.stdout.write('.');
  }

  if (mitmReady) {
    console.log(' SIAP!');
    console.log(`      -> Status: MITM Server Running (PID: ${lastData.pid})`);
    console.log('      -> Antigravity DNS: AKTIF (cloudcode-pa redirected ke 127.0.0.1)');
    const updatedShortcuts = updateDesktopShortcutIcon(ICON_STOP);
    if (updatedShortcuts.length > 0) {
      console.log('      -> Icon Desktop: Diubah ke mode STOP (klik lagi untuk stop)');
    } else {
      console.log('      -> Icon Desktop: Shortcut tidak ditemukan di Desktop');
    }
    console.log('====================================================');
    console.log('[SUKSES] Antigravity & 9Router siap digunakan!');
    console.log('Jendela ini akan menutup otomatis dalam 3 detik...');
    console.log('====================================================');
    await sleep(3000);
    process.exit(0);
  } else {
    updateDesktopShortcutIcon(ICON_NORMAL);
    console.log('\n[PERINGATAN] MITM belum terkonfirmasi aktif sepenuhnya.');
    console.log('Detail status saat ini:', JSON.stringify(lastData, null, 2));
    console.log('Tekan Ctrl+C untuk menutup atau periksa dashboard 9Router.');
    await sleep(5000);
    process.exit(1);
  }
}

async function runStopFlow(mitmData) {
  console.log('AKTIF (Port 20128)');
  console.log(`      -> MITM Proxy terdeteksi aktif (PID: ${mitmData.pid || '-'}). Mode: STOP.`);

  // 2. Nonaktifkan DNS Antigravity & hentikan MITM Proxy
  process.stdout.write('[2/4] Menonaktifkan DNS & MITM Proxy Antigravity... ');
  try {
    if (mitmData.dnsStatus?.antigravity) {
      await request('PATCH', '/api/cli-tools/antigravity-mitm', {
        tool: 'antigravity',
        action: 'disable'
      });
    }
    await request('DELETE', '/api/cli-tools/antigravity-mitm');

    const stopWaitStart = Date.now();
    while (Date.now() - stopWaitStart < 4000) {
      const check = await getMitmStatus();
      if (!check || !check.running) break;
      await sleep(300);
    }

    // Fallback: bersihkan PID MITM jika masih tertinggal
    const mitmPidFile = path.join(DATA_DIR, 'mitm', '.mitm.pid');
    if (fs.existsSync(mitmPidFile)) {
      const pid = parseInt(fs.readFileSync(mitmPidFile, 'utf8').trim(), 10);
      if (isPidMatchingExe(pid, 'node')) {
        killPidTree(pid);
      }
      try { fs.unlinkSync(mitmPidFile); } catch (e) {}
    }

    console.log('SUKSES');
    console.log('      -> Antigravity DNS dinonaktifkan & Port 443 dibebaskan.');
  } catch (err) {
    console.log('PERINGATAN (' + err.message + ')');
  }

  // 3. Matikan proses 9Router (server + tray CLI)
  process.stdout.write('[3/4] Mematikan proses background 9Router... ');
  try {
    const record = readLauncherPidRecord();
    if (record) {
      if (record.serverPid && isPidMatchingExe(record.serverPid, record.exe)) {
        killPidTree(record.serverPid);
      }
      if (record.cliPid && isPidMatchingExe(record.cliPid, record.exe)) {
        killPidTree(record.cliPid);
      }
      try { fs.unlinkSync(record.pidFile); } catch (e) {}
    }

    if (await isPortInUse(ROUTER_PORT)) {
      for (const pid of find9RouterProcessPids()) {
        killPidTree(pid);
      }
    }

    const freeStart = Date.now();
    let portFree = false;
    while (Date.now() - freeStart < 4000) {
      if (!(await isPortInUse(ROUTER_PORT))) {
        portFree = true;
        break;
      }
      await sleep(250);
    }

    if (portFree) {
      console.log('SUKSES');
      console.log('      -> Proses 9Router web server & tray berhasil dihentikan.');
    } else {
      console.log('PERINGATAN');
      console.log(`      -> Port ${ROUTER_PORT} masih merespon, periksa Task Manager.`);
    }
  } catch (err) {
    console.log('GAGAL (' + err.message + ')');
  }

  // 4. Kembalikan icon shortcut Desktop ke normal
  process.stdout.write('[4/4] Mengembalikan icon shortcut Desktop... ');
  const restoredShortcuts = updateDesktopShortcutIcon(ICON_NORMAL);
  if (restoredShortcuts.length > 0) {
    console.log('SUKSES');
    console.log('      -> Icon Desktop: Kembali ke mode normal (siap dijalankan lagi)');
  } else {
    console.log('LEWATI');
    console.log('      -> Icon Desktop: Shortcut tidak ditemukan di Desktop');
  }

  console.log('====================================================');
  console.log('[SUKSES] 9Router & MITM Proxy berhasil dimatikan!');
  console.log('Jendela ini akan menutup otomatis dalam 3 detik...');
  console.log('====================================================');
  await sleep(3000);
  process.exit(0);
}

async function main() {
  console.log('====================================================');
  console.log('        9ROUTER & ANTIGRAVITY AUTO-STARTER          ');
  console.log('====================================================');

  // 1. Memeriksa status 9Router & MITM untuk menentukan Start / Stop
  process.stdout.write('[1/4] Memeriksa status 9Router... ');
  const ready = await isRouterReady();

  if (ready) {
    const mitmData = await getMitmStatus();
    if (mitmData && mitmData.running) {
      await runStopFlow(mitmData);
      return;
    }
  }

  await runStartFlow(ready);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('\n[FATAL ERROR]', err);
    process.exit(1);
  });
}

module.exports = {
  updateDesktopShortcutIcon,
  isRouterReady,
  getMitmStatus,
  find9RouterProcessPids
};
