/**
 * Workhorse Profile Manager & Smart Model Resolver
 *
 * Manages named subagent profiles (e.g., @fast, @copilot, @coder, @deep),
 * sticky active defaults, provider priority rules, and smart fuzzy model resolution
 * across all connected OpenCode providers.
 *
 * Config path: ~/.opencode-bridge/profiles.json (shared across AGY, Claude, Codex)
 * Override via OPENCODE_BRIDGE_CONFIG env var.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const VALID_EFFORTS = ['default', 'none', 'low', 'medium', 'high', 'xhigh', 'max', 'thinking'];
const EFFORT_PATTERN = /^[a-z0-9][a-z0-9_.:-]{0,31}$/;

/**
 * Validates and normalizes a model effort/variant identifier.
 * Accepts any safe provider-specific variant (e.g. Copilot's efficiency/balance/intelligence,
 * Gemini's minimal/xhigh, DeepSeek's low/high/max) in addition to "default".
 * @param {string} [effort]
 * @returns {string}
 */
function normalizeEffort(effort) {
  const clean = String(effort || 'default').trim().toLowerCase();
  if (!clean) return 'default';
  if (!EFFORT_PATTERN.test(clean)) {
    throw new Error(
      `Invalid effort "${effort}". Use 1-32 lowercase letters, numbers, hyphens, underscores, colons, or dots (e.g. "default", "low", "high", "efficiency", "balance", "intelligence").`
    );
  }
  return clean;
}

const DEFAULT_CONFIG = {
  version: 2,
  activeProfile: 'fast',
  preferences: {
    preferFree: true,
    providerPriority: [
      'opencode',
      'github-copilot',
      'ollama',
      'openrouter',
      'nvidia',
      'anthropic',
      'openai',
      'google'
    ],
    connectedProvidersOnly: true
  },
  profiles: {
    fast: {
      provider: 'opencode',
      model: 'deepseek-v4.1-flash-free',
      effort: 'default',
      description: 'Free fast workhorse (OpenCode native DeepSeek V4.1 Flash Free)'
    }
  }
};

/**
 * Returns the path to the shared profiles configuration file.
 * @returns {string}
 */
function getConfigPath() {
  if (process.env.OPENCODE_BRIDGE_CONFIG) {
    return path.resolve(process.env.OPENCODE_BRIDGE_CONFIG);
  }
  return path.join(os.homedir(), '.opencode-bridge', 'profiles.json');
}

/**
 * Normalizes a profile alias name (strips leading '@', trims, lowercases).
 * @param {string} name
 * @returns {string}
 */
function normalizeProfileName(name) {
  if (typeof name !== 'string') return '';
  return name.trim().replace(/^@+/, '').toLowerCase();
}

/**
 * Validates a normalized profile alias name.
 * @param {string} name
 * @returns {string}
 */
function assertValidProfileName(name) {
  const normalized = normalizeProfileName(name);
  if (!normalized || !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(normalized)) {
    throw new Error(
      `Invalid profile name "${name}". Use 1-32 lowercase letters, numbers, hyphens, or underscores (e.g. "fast", "copilot", "deep-think").`
    );
  }
  return normalized;
}

/**
 * Deep-clones the default config.
 * @returns {object}
 */
function cloneDefaultConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}

/**
 * Loads the user's profiles configuration, merging safely with defaults.
 * @returns {object}
 */
function loadConfig() {
  const configPath = getConfigPath();
  const base = cloneDefaultConfig();

  if (!fs.existsSync(configPath)) {
    return base;
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);

    const profiles = (parsed.profiles && typeof parsed.profiles === 'object' && Object.keys(parsed.profiles).length > 0)
      ? parsed.profiles
      : base.profiles;

    const preferences = {
      ...base.preferences,
      ...(parsed.preferences && typeof parsed.preferences === 'object' ? parsed.preferences : {})
    };

    if (!Array.isArray(preferences.providerPriority)) {
      preferences.providerPriority = base.preferences.providerPriority;
    }

    let activeProfile = normalizeProfileName(parsed.activeProfile || '');
    if (!activeProfile || !profiles[activeProfile]) {
      activeProfile = Object.keys(profiles)[0];
    }

    return {
      version: 2,
      activeProfile,
      preferences,
      profiles
    };
  } catch {
    return base;
  }
}

/**
 * Atomically persists configuration to disk so concurrent MCP hosts never corrupt it.
 * @param {object} config
 * @returns {object}
 */
function saveConfig(config) {
  const configPath = getConfigPath();
  const dir = path.dirname(configPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, configPath);
  return config;
}

/**
 * Returns the active profile object with its name included.
 * @param {object} [config]
 * @returns {{ name: string, provider: string, model: string, effort: string, description?: string }}
 */
function getActiveProfile(config = loadConfig()) {
  const name = config.activeProfile && config.profiles[config.activeProfile]
    ? config.activeProfile
    : Object.keys(config.profiles)[0];
  const prof = config.profiles[name];
  return {
    name,
    provider: prof.provider,
    model: prof.model,
    effort: prof.effort || 'default',
    description: prof.description || ''
  };
}

/**
 * Switches the sticky active default profile.
 * @param {string} name
 * @returns {object} Updated config
 */
function setActiveProfile(name) {
  const normalized = assertValidProfileName(name);
  const config = loadConfig();
  if (!config.profiles[normalized]) {
    const available = Object.keys(config.profiles).map(p => `@${p}`).join(', ');
    throw new Error(`Profile "@${normalized}" not found. Available profiles: ${available}`);
  }
  config.activeProfile = normalized;
  return saveConfig(config);
}

/**
 * Creates, updates, or renames a named workhorse profile.
 * @param {string} name
 * @param {object} data
 * @param {string} data.provider
 * @param {string} data.model
 * @param {string} [data.effort='default']
 * @param {string} [data.description='']
 * @param {boolean} [data.setActive=false]
 * @param {string} [data.renameFrom] Previous alias when renaming an existing profile
 * @returns {{ config: object, profile: object, renamedFrom?: string }}
 */
function upsertProfile(name, { provider, model, effort = 'default', description = '', setActive = false, renameFrom = '' }) {
  const normalized = assertValidProfileName(name);
  if (!provider || typeof provider !== 'string' || !provider.trim()) {
    throw new Error('Profile requires a non-empty "provider" (e.g. "opencode", "github-copilot").');
  }
  if (!model || typeof model !== 'string' || !model.trim()) {
    throw new Error('Profile requires a non-empty "model" (e.g. "deepseek-v4.1-flash-free").');
  }

  const normalizedEffort = normalizeEffort(effort);

  const config = loadConfig();
  const normalizedOld = renameFrom ? normalizeProfileName(renameFrom) : '';
  const isRename = Boolean(normalizedOld && normalizedOld !== normalized);

  if (isRename) {
    if (!config.profiles[normalizedOld]) {
      throw new Error(`Original profile "@${normalizedOld}" does not exist.`);
    }
    if (config.profiles[normalized]) {
      throw new Error(`Profile "@${normalized}" already exists. Choose a different alias.`);
    }
  }

  const existing = (isRename ? config.profiles[normalizedOld] : config.profiles[normalized]) || {};
  const nextEntry = {
    provider: provider.trim(),
    model: model.trim(),
    effort: normalizedEffort,
    description: typeof description === 'string' && description.trim()
      ? description.trim()
      : (existing.description || `${provider.trim()} / ${model.trim()}`)
  };

  if (isRename) {
    // Preserve profile key ordering when renaming
    const reordered = {};
    for (const [k, v] of Object.entries(config.profiles)) {
      if (k === normalizedOld) {
        reordered[normalized] = nextEntry;
      } else {
        reordered[k] = v;
      }
    }
    config.profiles = reordered;
    if (config.activeProfile === normalizedOld) {
      config.activeProfile = normalized;
    }
  } else {
    config.profiles[normalized] = nextEntry;
  }

  if (setActive) {
    config.activeProfile = normalized;
  }

  saveConfig(config);
  return {
    config,
    profile: { name: normalized, ...config.profiles[normalized] },
    ...(isRename ? { renamedFrom: normalizedOld } : {})
  };
}

/**
 * Deletes a named profile. Prevents deleting the final remaining profile.
 * @param {string} name
 * @returns {object} Updated config
 */
function deleteProfile(name) {
  const normalized = assertValidProfileName(name);
  const config = loadConfig();

  if (!config.profiles[normalized]) {
    throw new Error(`Profile "@${normalized}" does not exist.`);
  }
  const keys = Object.keys(config.profiles);
  if (keys.length <= 1) {
    throw new Error('Cannot delete the last remaining workhorse profile. Create another profile first.');
  }

  delete config.profiles[normalized];
  if (config.activeProfile === normalized) {
    config.activeProfile = Object.keys(config.profiles)[0];
  }
  return saveConfig(config);
}

/**
 * Updates provider priority & free-tier preferences.
 * @param {object} updates
 * @returns {object} Updated config
 */
function updatePreferences({ preferFree, providerPriority, connectedProvidersOnly } = {}) {
  const config = loadConfig();

  if (typeof preferFree === 'boolean') {
    config.preferences.preferFree = preferFree;
  }
  if (typeof connectedProvidersOnly === 'boolean') {
    config.preferences.connectedProvidersOnly = connectedProvidersOnly;
  }
  if (Array.isArray(providerPriority)) {
    config.preferences.providerPriority = providerPriority
      .map(p => String(p).trim().toLowerCase())
      .filter(Boolean);
  }

  return saveConfig(config);
}

/**
 * Scores a live model candidate against a user query & preferences.
 * Higher score = better match.
 */
function scoreCandidate(candidate, { query, provider, preferences, wantsPaid, wantsFree }) {
  const idLower = (candidate.id || '').toLowerCase();
  const nameLower = (candidate.name || '').toLowerCase();
  const provLower = (candidate.providerID || '').toLowerCase();
  const qLower = (query || '').trim().toLowerCase();

  let matchScore = 0;

  if (qLower) {
    if (idLower === qLower) {
      matchScore = 1000;
    } else if (nameLower === qLower) {
      matchScore = 900;
    } else if (idLower.startsWith(qLower)) {
      matchScore = 800;
    } else if (idLower.includes(qLower) || nameLower.includes(qLower)) {
      matchScore = 700;
    } else {
      const tokens = qLower.split(/[\s/_-]+/).filter(Boolean);
      const haystack = `${provLower} ${idLower} ${nameLower}`;
      const matchedTokens = tokens.filter(t => haystack.includes(t));
      if (matchedTokens.length === tokens.length && tokens.length > 0) {
        matchScore = 650;
      } else if (matchedTokens.length > 0) {
        matchScore = Math.round((matchedTokens.length / tokens.length) * 400);
      } else {
        return -1; // No match
      }
    }
  } else {
    matchScore = 500;
  }

  // Provider exact filter
  if (provider && provLower !== provider.toLowerCase()) {
    return -1;
  }

  // Priority bonus (0..200)
  const priorityList = (preferences?.providerPriority || []).map(p => p.toLowerCase());
  const priorityIndex = priorityList.indexOf(provLower);
  const priorityScore = priorityIndex >= 0 ? (200 - priorityIndex * 15) : 0;

  // Free vs Paid preference bonus
  let costScore = 0;
  if (wantsFree) {
    costScore = candidate.isFree ? 120 : -80;
  } else if (wantsPaid) {
    costScore = candidate.isFree ? -80 : 120;
  } else if (preferences?.preferFree) {
    costScore = candidate.isFree ? 60 : 0;
  }

  return matchScore + priorityScore + costScore;
}

/**
 * Resolves the final (provider, model, effort) target from any combination of:
 * - named profile ("@copilot" / "fast")
 * - sticky active default (when no model/provider/profile given)
 * - explicit provider + model
 * - shorthand "provider/model"
 * - fuzzy model query ("deepseek flash") resolved via preferences & live OpenCode models
 *
 * @param {object} input
 * @param {string} [input.profile]
 * @param {string} [input.provider]
 * @param {string} [input.model]
 * @param {string} [input.effort]
 * @param {Array} [input.liveModels] Live models from OpenCode (optional)
 * @param {object} [input.config] Loaded config (optional)
 * @returns {{
 *   resolved: boolean,
 *   ambiguous?: boolean,
 *   provider?: string,
 *   model?: string,
 *   effort?: string,
 *   profileName?: string|null,
 *   source: string,
 *   candidates?: Array
 * }}
 */
function resolveTarget({ profile, provider, model, effort, liveModels = [], config = loadConfig() } = {}) {
  // 1. Named Profile
  if (profile) {
    const profName = normalizeProfileName(profile);
    const prof = config.profiles[profName];
    if (!prof) {
      const available = Object.keys(config.profiles).map(p => `@${p}`).join(', ');
      throw new Error(`Workhorse profile "@${profName}" not found. Available profiles: ${available}`);
    }
    return {
      resolved: true,
      provider: provider || prof.provider,
      model: model || prof.model,
      effort: effort || prof.effort || 'default',
      profileName: profName,
      source: `profile:@${profName}`
    };
  }

  // Check if user passed "@alias" inside the model parameter by convenience
  if (model && model.trim().startsWith('@')) {
    const alias = normalizeProfileName(model);
    if (config.profiles[alias]) {
      const prof = config.profiles[alias];
      return {
        resolved: true,
        provider: provider || prof.provider,
        model: prof.model,
        effort: effort || prof.effort || 'default',
        profileName: alias,
        source: `profile:@${alias}`
      };
    }
  }

  // 2. Sticky Active Default (no provider and no model provided)
  if (!provider && !model) {
    const active = getActiveProfile(config);
    return {
      resolved: true,
      provider: active.provider,
      model: active.model,
      effort: effort || active.effort || 'default',
      profileName: active.name,
      source: `active_default:@${active.name}`
    };
  }

  // 3. Handle "provider/model" shorthand when provider is omitted
  let targetProvider = provider ? provider.trim() : null;
  let targetModel = model ? model.trim() : null;

  if (!targetProvider && targetModel && targetModel.includes('/')) {
    const slashIdx = targetModel.indexOf('/');
    const possibleProv = targetModel.slice(0, slashIdx);
    const possibleModel = targetModel.slice(slashIdx + 1);

    const knownProviders = new Set([
      ...(config.preferences.providerPriority || []).map(p => p.toLowerCase()),
      ...liveModels.map(m => (m.providerID || '').toLowerCase())
    ]);

    // Only split if the exact string isn't already a model ID on a known provider
    const exactFullIdMatch = liveModels.some(m => (m.id || '').toLowerCase() === targetModel.toLowerCase());
    if (!exactFullIdMatch && knownProviders.has(possibleProv.toLowerCase()) && possibleModel) {
      targetProvider = possibleProv;
      targetModel = possibleModel;
    }
  }

  // 4. Explicit provider + model with no live ambiguity check needed if exact match exists
  if (targetProvider && targetModel) {
    if (liveModels.length > 0) {
      const exact = liveModels.find(
        m => (m.providerID || '').toLowerCase() === targetProvider.toLowerCase() &&
             (m.id || '').toLowerCase() === targetModel.toLowerCase()
      );
      if (exact) {
        return {
          resolved: true,
          provider: exact.providerID,
          model: exact.id,
          effort: effort || 'default',
          profileName: null,
          source: 'explicit_exact'
        };
      }
    } else {
      return {
        resolved: true,
        provider: targetProvider,
        model: targetModel,
        effort: effort || 'default',
        profileName: null,
        source: 'explicit_direct'
      };
    }
  }

  // 5. Smart Fuzzy Resolution against live OpenCode models
  if (liveModels.length > 0) {
    const qLower = (targetModel || '').toLowerCase();
    const wantsFree = /\bfree\b/.test(qLower);
    const wantsPaid = /\bpaid\b/.test(qLower);
    const cleanedQuery = (targetModel || '').replace(/\b(paid)\b/gi, '').trim();

    const scored = liveModels
      .map(m => ({
        model: m,
        score: scoreCandidate(m, {
          query: cleanedQuery,
          provider: targetProvider,
          preferences: config.preferences,
          wantsPaid,
          wantsFree
        })
      }))
      .filter(item => item.score >= 300)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 1) {
      const win = scored[0].model;
      return {
        resolved: true,
        provider: win.providerID,
        model: win.id,
        effort: effort || 'default',
        profileName: null,
        source: 'smart_unique_match'
      };
    }

    if (scored.length > 1) {
      const top = scored[0];
      const second = scored[1];

      // Clear winner by score margin (e.g. exact match or higher priority provider or free-tier preference)
      if (top.score - second.score >= 15) {
        return {
          resolved: true,
          provider: top.model.providerID,
          model: top.model.id,
          effort: effort || 'default',
          profileName: null,
          source: 'smart_priority_match',
          candidates: scored.slice(0, 5).map(s => ({
            provider: s.model.providerID,
            model: s.model.id,
            name: s.model.name,
            isFree: s.model.isFree,
            variants: s.model.variants
          }))
        };
      }

      // Genuinely ambiguous tie: return concise top candidates for user selection
      return {
        resolved: false,
        ambiguous: true,
        source: 'ambiguous_candidates',
        candidates: scored.slice(0, 5).map(s => ({
          provider: s.model.providerID,
          model: s.model.id,
          name: s.model.name,
          isFree: s.model.isFree,
          variants: s.model.variants
        }))
      };
    }
  }

  // Fallback if caller gave explicit provider + model not found in live list (e.g. custom/local model)
  if (targetProvider && targetModel) {
    return {
      resolved: true,
      provider: targetProvider,
      model: targetModel,
      effort: effort || 'default',
      profileName: null,
      source: 'explicit_unverified'
    };
  }

  // If only provider was given, pick top model from that provider or error
  if (targetProvider && !targetModel) {
    throw new Error(`Provider "${targetProvider}" was specified without a model. Use opencode_list_models(provider: "${targetProvider}") or specify a profile.`);
  }

  throw new Error(
    `Could not resolve model "${model}" across connected OpenCode providers. Run opencode_list_models(query: "${model}") to see available IDs.`
  );
}

module.exports = {
  VALID_EFFORTS,
  DEFAULT_CONFIG,
  getConfigPath,
  normalizeProfileName,
  normalizeEffort,
  loadConfig,
  saveConfig,
  getActiveProfile,
  setActiveProfile,
  upsertProfile,
  deleteProfile,
  updatePreferences,
  resolveTarget
};
