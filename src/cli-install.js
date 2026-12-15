#!/usr/bin/env node

/**
 * Multi-Host Installer for OpenCode Bridge MCP v2
 *
 * Supports:
 *   --target agy-plugin      Install as a self-contained Google Antigravity Plugin (~/.gemini/config/plugins/opencode-bridge)
 *   --target agy             Register in Antigravity mcp_config.json + skills + commands
 *   --target claude-code     Register in Claude Code (~/.claude.json)
 *   --target claude-desktop  Register in Claude Desktop (claude_desktop_config.json)
 *   --target codex           Register in OpenAI Codex CLI (~/.codex/config.toml)
 *   --target all             Configure all detected hosts
 *   --dry-run                Show what would be written without modifying disk
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const REPO_ROOT = path.resolve(__dirname, '..');
const SERVER_ENTRY = path.join(REPO_ROOT, 'src', 'index.js');
const VALID_TARGETS = ['agy-plugin', 'agy', 'claude-code', 'claude-desktop', 'codex', 'all'];

function parseArgs(argv) {
  const opts = {
    targets: [],
    dryRun: false,
    help: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--target' || arg === '-t') {
      const val = argv[++i];
      if (val) {
        for (const part of val.split(',')) {
          const clean = part.trim().toLowerCase();
          if (clean) opts.targets.push(clean);
        }
      }
    } else if (arg.startsWith('--target=')) {
      const val = arg.slice('--target='.length);
      for (const part of val.split(',')) {
        const clean = part.trim().toLowerCase();
        if (clean) opts.targets.push(clean);
      }
    }
  }

  if (opts.targets.length === 0) {
    opts.targets = ['all'];
  }

  return opts;
}

function printHelp() {
  console.log(`
OpenCode Bridge MCP v2 — Multi-Host Installer

Usage:
  node src/cli-install.js --target <targets> [--dry-run]
  npm run setup -- --target <targets> [--dry-run]

Targets (comma-separated):
  agy-plugin      Install as a Google Antigravity Plugin (~/.gemini/config/plugins/opencode-bridge)
  agy             Register standalone MCP + Skill + /opencode command in Antigravity
  claude-code     Register MCP server in Claude Code (~/.claude.json)
  claude-desktop  Register MCP server in Claude Desktop (claude_desktop_config.json)
  codex           Register MCP server in OpenAI Codex CLI (~/.codex/config.toml)
  all             Auto-detect and configure all available hosts (default)

Flags:
  --dry-run       Preview target files and changes without writing to disk
  -h, --help      Show this help message
`);
}

function readJsonSafe(filePath, fallback = {}) {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      if (raw.trim()) return JSON.parse(raw);
    }
  } catch {
    // Fall back to empty object
  }
  return fallback;
}

function writeJsonSafe(filePath, data, dryRun) {
  if (dryRun) {
    console.log(`  [DRY-RUN] Would update JSON: ${filePath}`);
    return;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`  [OK] Updated: ${filePath}`);
}

function copyDirRecursive(src, dest, dryRun) {
  if (!fs.existsSync(src)) return;
  if (dryRun) {
    console.log(`  [DRY-RUN] Would copy directory: ${src} -> ${dest}`);
    return;
  }
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath, dryRun);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function getMcpServerEntry() {
  return {
    command: 'node',
    args: [SERVER_ENTRY]
  };
}

function getClaudeDesktopConfigPath() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Claude', 'claude_desktop_config.json');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  return path.join(os.homedir(), '.config', 'Claude', 'claude_desktop_config.json');
}

function installAgyPlugin({ dryRun }) {
  console.log('\n==> Installing Google Antigravity Plugin (opencode-bridge)...');
  const pluginSrc = path.join(REPO_ROOT, 'plugin');
  const pluginDest = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'opencode-bridge');

  if (!fs.existsSync(pluginSrc)) {
    throw new Error(`Plugin source directory missing: ${pluginSrc}`);
  }

  copyDirRecursive(pluginSrc, pluginDest, dryRun);

  // Write mcp_config.json pointing to the absolute repo server entry so it works immediately
  const mcpConfigPath = path.join(pluginDest, 'mcp_config.json');
  const mcpConfig = {
    mcpServers: {
      'opencode-bridge': getMcpServerEntry()
    }
  };
  writeJsonSafe(mcpConfigPath, mcpConfig, dryRun);
  console.log(`  [OK] Antigravity Plugin ready at: ${pluginDest}`);
}

function installAgyStandalone({ dryRun }) {
  console.log('\n==> Configuring Google Antigravity (Standalone MCP + Skill + Command)...');
  const candidates = [
    path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json'),
    path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json')
  ];
  const targetConfig = candidates.find(p => fs.existsSync(p)) || candidates[0];
  const config = readJsonSafe(targetConfig, { mcpServers: {} });
  if (!config.mcpServers || typeof config.mcpServers !== 'object') {
    config.mcpServers = {};
  }
  config.mcpServers['opencode-bridge'] = getMcpServerEntry();
  writeJsonSafe(targetConfig, config, dryRun);

  const skillDest = path.join(os.homedir(), '.gemini', 'config', 'skills', 'opencode-bridge');
  copyDirRecursive(path.join(REPO_ROOT, 'skills', 'opencode-bridge'), skillDest, dryRun);
  if (!dryRun) console.log(`  [OK] Installed skill: ${skillDest}`);

  const cmdDest = path.join(os.homedir(), '.gemini', 'antigravity', 'commands', 'opencode.md');
  if (dryRun) {
    console.log(`  [DRY-RUN] Would copy /opencode command to: ${cmdDest}`);
  } else {
    fs.mkdirSync(path.dirname(cmdDest), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, 'commands', 'opencode.md'), cmdDest);
    console.log(`  [OK] Installed /opencode command: ${cmdDest}`);
  }
}

function installClaudeCode({ dryRun }) {
  console.log('\n==> Configuring Claude Code...');
  const claudeJsonPath = path.join(os.homedir(), '.claude.json');
  const config = readJsonSafe(claudeJsonPath, {});
  if (!config.mcpServers || typeof config.mcpServers !== 'object') {
    config.mcpServers = {};
  }
  config.mcpServers['opencode-bridge'] = {
    type: 'stdio',
    ...getMcpServerEntry()
  };
  writeJsonSafe(claudeJsonPath, config, dryRun);
}

function installClaudeDesktop({ dryRun }) {
  console.log('\n==> Configuring Claude Desktop...');
  const desktopConfigPath = getClaudeDesktopConfigPath();
  const config = readJsonSafe(desktopConfigPath, {});
  if (!config.mcpServers || typeof config.mcpServers !== 'object') {
    config.mcpServers = {};
  }
  config.mcpServers['opencode-bridge'] = getMcpServerEntry();
  writeJsonSafe(desktopConfigPath, config, dryRun);
}

/**
 * Idempotently upserts [mcp_servers.opencode-bridge] in a Codex config.toml file.
 */
function upsertCodexToml(existingToml, serverEntryPath) {
  const escapedPath = serverEntryPath.replace(/\\/g, '\\\\');
  const sectionLines = [
    '[mcp_servers.opencode-bridge]',
    'command = "node"',
    `args = ["${escapedPath}"]`
  ];

  const lines = existingToml ? existingToml.replace(/\r\n/g, '\n').split('\n') : [];
  const headerRe = /^\s*\[mcp_servers\.(?:"opencode-bridge"|opencode-bridge)\]\s*$/;
  const anySectionRe = /^\s*\[.*\]\s*$/;

  const startIdx = lines.findIndex(line => headerRe.test(line));
  if (startIdx !== -1) {
    let endIdx = startIdx + 1;
    while (endIdx < lines.length && !anySectionRe.test(lines[endIdx])) {
      endIdx++;
    }
    const before = lines.slice(0, startIdx);
    const after = lines.slice(endIdx);
    const merged = [...before, ...sectionLines, ...(after.length ? ['', ...after] : [])];
    return merged.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  }

  const trimmed = existingToml.replace(/\r\n/g, '\n').trimEnd();
  return (trimmed ? trimmed + '\n\n' : '') + sectionLines.join('\n') + '\n';
}

function installCodex({ dryRun }) {
  console.log('\n==> Configuring OpenAI Codex CLI...');
  const codexConfigPath = path.join(os.homedir(), '.codex', 'config.toml');
  const existing = fs.existsSync(codexConfigPath) ? fs.readFileSync(codexConfigPath, 'utf8') : '';
  const updated = upsertCodexToml(existing, SERVER_ENTRY);

  if (dryRun) {
    console.log(`  [DRY-RUN] Would update TOML: ${codexConfigPath}`);
    return;
  }
  fs.mkdirSync(path.dirname(codexConfigPath), { recursive: true });
  fs.writeFileSync(codexConfigPath, updated, 'utf8');
  console.log(`  [OK] Updated: ${codexConfigPath}`);
}

function detectAvailableTargets() {
  const detected = [];
  if (fs.existsSync(path.join(os.homedir(), '.gemini'))) {
    detected.push('agy-plugin');
  }
  if (fs.existsSync(path.join(os.homedir(), '.claude.json')) || fs.existsSync(path.join(os.homedir(), '.claude'))) {
    detected.push('claude-code');
  }
  if (fs.existsSync(path.dirname(getClaudeDesktopConfigPath()))) {
    detected.push('claude-desktop');
  }
  if (fs.existsSync(path.join(os.homedir(), '.codex'))) {
    detected.push('codex');
  }
  return detected.length > 0 ? detected : ['agy-plugin', 'claude-code', 'codex'];
}

async function runCliInstaller(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    printHelp();
    return;
  }

  for (const t of opts.targets) {
    if (!VALID_TARGETS.includes(t)) {
      throw new Error(`Unknown target "${t}". Valid targets: ${VALID_TARGETS.join(', ')}`);
    }
  }

  const resolvedTargets = opts.targets.includes('all')
    ? detectAvailableTargets()
    : opts.targets;

  console.log('==========================================================');
  console.log('   OpenCode Bridge MCP v2 — Multi-Host Installer');
  console.log('==========================================================');
  console.log(`Repository : ${REPO_ROOT}`);
  console.log(`Targets    : ${resolvedTargets.join(', ')}`);
  if (opts.dryRun) console.log('Mode       : DRY-RUN (no files will be modified)');

  for (const target of resolvedTargets) {
    switch (target) {
      case 'agy-plugin':
        installAgyPlugin(opts);
        break;
      case 'agy':
        installAgyStandalone(opts);
        break;
      case 'claude-code':
        installClaudeCode(opts);
        break;
      case 'claude-desktop':
        installClaudeDesktop(opts);
        break;
      case 'codex':
        installCodex(opts);
        break;
    }
  }

  console.log('\nDone! Restart or refresh your host MCP server list to activate OpenCode Bridge v2.');
}

if (require.main === module) {
  runCliInstaller().catch((err) => {
    console.error(`Installer error: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  parseArgs,
  upsertCodexToml,
  runCliInstaller
};
