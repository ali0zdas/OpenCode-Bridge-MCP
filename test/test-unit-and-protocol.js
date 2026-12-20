/**
 * OpenCode Bridge MCP v2.0 — Automated Unit, Protocol & Plugin Verification Suite
 *
 * Runs completely offline and deterministically (uses an isolated temp profiles.json).
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-bridge-test-'));
const tmpConfigPath = path.join(tmpDir, 'profiles.json');
process.env.OPENCODE_BRIDGE_CONFIG = tmpConfigPath;

const profileStore = require('../src/profiles');
const { TOOL_DEFINITIONS, UI_RESOURCES, DASHBOARD_APP_URI, TASK_CARD_APP_URI } = require('../src/tools');
const { upsertCodexToml } = require('../src/cli-install');

const MOCK_LIVE_MODELS = [
  { id: 'deepseek-v4.1-flash-free', providerID: 'opencode', name: 'DeepSeek V4.1 Flash (Free)', isFree: true, variants: ['low', 'high'] },
  { id: 'deepseek-v4.1-flash', providerID: 'opencode', name: 'DeepSeek V4.1 Flash', isFree: false, variants: ['low', 'high'] },
  { id: 'deepseek/deepseek-v4.1-flash', providerID: 'openrouter', name: 'DeepSeek V4.1 Flash', isFree: false, variants: [] },
  { id: 'deepseek-v4.1-flash', providerID: 'nvidia', name: 'DeepSeek V4.1 Flash', isFree: false, variants: [] },
  { id: 'claude-sonnet-4.5', providerID: 'github-copilot', name: 'Claude Sonnet 4.5', isFree: false, variants: ['default', 'high'] },
  { id: 'custom-model-x', providerID: 'alpha-provider', name: 'Custom Model X', isFree: false, variants: [] },
  { id: 'custom-model-x', providerID: 'beta-provider', name: 'Custom Model X', isFree: false, variants: [] }
];

function testProfilesAndSmartResolver() {
  console.log('1. Testing Workhorse Profiles & Smart Model Resolution...');

  const initial = profileStore.loadConfig();
  assert.strictEqual(initial.activeProfile, 'fast');
  assert.strictEqual(initial.profiles.fast.provider, 'opencode');
  assert.strictEqual(initial.profiles.fast.model, 'deepseek-v4.1-flash-free');

  // Upsert @copilot and set active
  profileStore.upsertProfile('@copilot', {
    provider: 'github-copilot',
    model: 'claude-sonnet-4.5',
    effort: 'high',
    description: 'GitHub Pro Copilot workhorse',
    setActive: true
  });

  const active = profileStore.getActiveProfile();
  assert.strictEqual(active.name, 'copilot');
  assert.strictEqual(active.provider, 'github-copilot');
  assert.strictEqual(active.effort, 'high');

  // Sticky active default when no args given
  const sticky = profileStore.resolveTarget({});
  assert.strictEqual(sticky.resolved, true);
  assert.strictEqual(sticky.provider, 'github-copilot');
  assert.strictEqual(sticky.model, 'claude-sonnet-4.5');
  assert.strictEqual(sticky.effort, 'high');
  assert.strictEqual(sticky.source, 'active_default:@copilot');

  // Named profile override with effort override
  const byProfile = profileStore.resolveTarget({ profile: '@fast', effort: 'low' });
  assert.strictEqual(byProfile.resolved, true);
  assert.strictEqual(byProfile.provider, 'opencode');
  assert.strictEqual(byProfile.model, 'deepseek-v4.1-flash-free');
  assert.strictEqual(byProfile.effort, 'low');

  // @alias inside model field
  const byModelAlias = profileStore.resolveTarget({ model: '@fast' });
  assert.strictEqual(byModelAlias.resolved, true);
  assert.strictEqual(byModelAlias.provider, 'opencode');

  // Fuzzy resolution: "deepseek flash" across 4 providers -> prefers opencode + free
  const fuzzyFree = profileStore.resolveTarget({
    model: 'deepseek flash',
    liveModels: MOCK_LIVE_MODELS
  });
  assert.strictEqual(fuzzyFree.resolved, true);
  assert.strictEqual(fuzzyFree.provider, 'opencode');
  assert.strictEqual(fuzzyFree.model, 'deepseek-v4.1-flash-free');

  // Fuzzy resolution: explicit "paid" picks paid opencode version
  const fuzzyPaid = profileStore.resolveTarget({
    model: 'deepseek flash paid',
    liveModels: MOCK_LIVE_MODELS
  });
  assert.strictEqual(fuzzyPaid.resolved, true);
  assert.strictEqual(fuzzyPaid.provider, 'opencode');
  assert.strictEqual(fuzzyPaid.model, 'deepseek-v4.1-flash');

  // Shorthand provider/model
  const shorthand = profileStore.resolveTarget({
    model: 'github-copilot/claude-sonnet-4.5',
    liveModels: MOCK_LIVE_MODELS
  });
  assert.strictEqual(shorthand.resolved, true);
  assert.strictEqual(shorthand.provider, 'github-copilot');
  assert.strictEqual(shorthand.model, 'claude-sonnet-4.5');

  // Ambiguous tie between two unprioritized providers
  const ambiguous = profileStore.resolveTarget({
    model: 'custom-model-x',
    liveModels: MOCK_LIVE_MODELS
  });
  assert.strictEqual(ambiguous.resolved, false);
  assert.strictEqual(ambiguous.ambiguous, true);
  assert.strictEqual(ambiguous.candidates.length, 2);

  // Rename active profile (@copilot -> @pro) and verify activeProfile follows + order preserved
  const renamed = profileStore.upsertProfile('@pro', {
    provider: 'github-copilot',
    model: 'claude-sonnet-4.5',
    effort: 'high',
    description: 'Renamed GitHub Pro Copilot workhorse',
    renameFrom: 'copilot'
  });
  assert.strictEqual(renamed.renamedFrom, 'copilot');
  assert.strictEqual(renamed.profile.name, 'pro');
  assert.strictEqual(profileStore.getActiveProfile().name, 'pro');
  assert.strictEqual(renamed.config.profiles.copilot, undefined);
  assert(renamed.config.profiles.pro, 'Renamed profile @pro must exist');

  // Provider-specific custom effort/variant names (e.g. GitHub Copilot auto: efficiency/balance/intelligence)
  const copilotAuto = profileStore.upsertProfile('@copilot-auto', {
    provider: 'github-copilot',
    model: 'auto',
    effort: 'balance',
    description: 'GitHub Copilot Auto balanced mode'
  });
  assert.strictEqual(copilotAuto.profile.effort, 'balance');
  assert.strictEqual(profileStore.normalizeEffort('Intelligence'), 'intelligence');
  assert.strictEqual(profileStore.normalizeEffort('efficiency'), 'efficiency');
  assert.strictEqual(profileStore.normalizeEffort('minimal'), 'minimal');
  assert.throws(() => profileStore.upsertProfile('bad-effort', {
    provider: 'github-copilot',
    model: 'auto',
    effort: 'not valid!!'
  }), /Invalid effort/);
  profileStore.deleteProfile('copilot-auto');

  // Guard against renaming onto an already existing alias
  assert.throws(() => profileStore.upsertProfile('fast', {
    provider: 'github-copilot',
    model: 'claude-sonnet-4.5',
    renameFrom: 'pro'
  }), /already exists/);

  // Delete profile switches active back cleanly
  profileStore.deleteProfile('pro');
  assert.strictEqual(profileStore.getActiveProfile().name, 'fast');

  // Guard against deleting last profile
  assert.throws(() => profileStore.deleteProfile('fast'), /last remaining/);

  console.log('   [OK] Profiles & smart resolution passed.');
}

function testToolSchemasAndPluginManifest() {
  console.log('2. Testing MCP Tool Schemas, Annotations & AGY Plugin Manifest...');

  const publicTools = ['opencode_delegate_task', 'opencode_manage_profiles', 'opencode_list_models', 'opencode_server_control', 'opencode_open_dashboard'];
  for (const name of publicTools) {
    const def = TOOL_DEFINITIONS.find(t => t.name === name);
    assert(def, `Missing public tool: ${name}`);
    assert(def.annotations, `Missing annotations on ${name}`);
    for (const key of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
      assert.strictEqual(typeof def.annotations[key], 'boolean', `${name}.annotations.${key} must be boolean`);
    }
  }

  const dashTool = TOOL_DEFINITIONS.find(t => t.name === 'opencode_open_dashboard');
  assert.strictEqual(dashTool._meta.ui.resourceUri, DASHBOARD_APP_URI);
  assert(Array.isArray(dashTool._meta['com.google.antigravity/ui'].entrypoints));

  const delegateTool = TOOL_DEFINITIONS.find(t => t.name === 'opencode_delegate_task');
  assert.strictEqual(delegateTool._meta.ui.resourceUri, TASK_CARD_APP_URI);
  assert.strictEqual(delegateTool.inputSchema.properties.effort.enum, undefined, 'delegate effort must accept model-specific variants');

  const manageTool = TOOL_DEFINITIONS.find(t => t.name === 'opencode_manage_profiles');
  assert.strictEqual(manageTool.inputSchema.properties.effort.enum, undefined, 'manage_profiles effort must accept model-specific variants');

  // Verify plugin.json adheres strictly to allowed top-level fields
  const pluginDir = path.resolve(__dirname, '..', 'plugin');
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  const allowedFields = new Set([
    'name', 'displayName', 'version', 'description', 'logo',
    'suggestedPrompts', 'author', 'homepage', 'repository', 'disabled'
  ]);
  for (const key of Object.keys(manifest)) {
    assert(allowedFields.has(key), `Unknown top-level field in plugin.json: "${key}"`);
  }
  assert.strictEqual(manifest.name, 'opencode-bridge');
  assert(fs.existsSync(path.join(pluginDir, manifest.logo)), 'Plugin logo file missing');
  assert(Array.isArray(manifest.suggestedPrompts) && manifest.suggestedPrompts.length <= 3);
  assert(fs.existsSync(path.join(pluginDir, 'skills', 'opencode-bridge', 'SKILL.md')));
  assert(fs.existsSync(path.join(pluginDir, 'rules', 'AGENTS.md')));
  const rulesText = fs.readFileSync(path.join(pluginDir, 'rules', 'AGENTS.md'), 'utf8');
  assert(!rulesText.trimStart().startsWith('---'), 'plugin/rules/AGENTS.md must not have YAML frontmatter');

  // Verify Codex TOML idempotency
  const sampleToml = '[model]\nprovider = "openai"\n';
  const once = upsertCodexToml(sampleToml, 'C:\\repo\\src\\index.js');
  const twice = upsertCodexToml(once, 'C:\\repo\\src\\index.js');
  assert.strictEqual(once, twice, 'Codex TOML upsert must be idempotent');
  assert(once.includes('[mcp_servers.opencode-bridge]'));

  console.log('   [OK] Tool schemas, plugin manifest & Codex TOML passed.');
}

function testMcpStdioProtocol() {
  console.log('3. Testing Live MCP Stdio JSON-RPC Protocol & MCP App Resources...');

  return new Promise((resolve, reject) => {
    const serverPath = path.resolve(__dirname, '..', 'src', 'index.js');
    const child = spawn(process.execPath, [serverPath], {
      env: { ...process.env, OPENCODE_BRIDGE_CONFIG: tmpConfigPath },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const responses = new Map();
    let buffer = '';

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        if (msg.id !== undefined) {
          responses.set(msg.id, msg);
        }
      }
      checkDone();
    });

    child.on('error', reject);

    const requests = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'resources/list' },
      { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: DASHBOARD_APP_URI } },
      { jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri: TASK_CARD_APP_URI } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'opencode_manage_profiles', arguments: { action: 'list' } } }
    ];

    function checkDone() {
      if (responses.size < requests.length) return;
      try {
        // 1. initialize
        const init = responses.get(1);
        assert(init.result.capabilities.tools, 'Missing tools capability');
        assert(init.result.capabilities.resources, 'Missing resources capability');

        // 2. tools/list
        const tools = responses.get(2).result.tools;
        assert(tools.length >= 10, 'Expected public + app-only tools');

        // 3. resources/list
        const resources = responses.get(3).result.resources;
        assert.strictEqual(resources.length, UI_RESOURCES.length);
        assert.strictEqual(resources[0].mimeType, 'text/html;profile=mcp-app');

        // 4 & 5. resources/read HTML bundles
        for (const reqId of [4, 5]) {
          const content = responses.get(reqId).result.contents[0];
          assert.strictEqual(content.mimeType, 'text/html;profile=mcp-app');
          assert(content.text.includes('<!DOCTYPE html>'), 'Expected valid HTML');
          assert(Buffer.byteLength(content.text, 'utf8') < 10 * 1024 * 1024, 'HTML exceeds 10 MiB limit');
        }

        // 6. tools/call structuredContent + text
        const callRes = responses.get(6).result;
        assert.strictEqual(callRes.isError, false);
        assert(callRes.content[0].text.includes('OpenCode Workhorse Profiles'));
        assert(callRes.structuredContent && callRes.structuredContent.activeProfile);

        child.kill();
        console.log('   [OK] MCP stdio JSON-RPC & MCP App resource tests passed.');
        resolve();
      } catch (err) {
        child.kill();
        reject(err);
      }
    }

    for (const req of requests) {
      child.stdin.write(JSON.stringify(req) + '\n');
    }

    setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out waiting for MCP stdio responses (got ${responses.size}/${requests.length})`));
    }, 8000);
  });
}

async function main() {
  try {
    console.log('====================================================');
    console.log('🧪 OpenCode Bridge MCP v2.0 — Test Suite');
    console.log('====================================================');
    testProfilesAndSmartResolver();
    testToolSchemasAndPluginManifest();
    await testMcpStdioProtocol();
    console.log('\n🎉 ALL v2.0 UNIT, PROTOCOL & PLUGIN TESTS PASSED!');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\n❌ Test failed:', err);
  process.exit(1);
});
