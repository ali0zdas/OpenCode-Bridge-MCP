/**
 * MCP Tool Definitions and Handlers for OpenCode Bridge v2
 *
 * Host-agnostic MCP tools supporting Google Antigravity, Claude Code / Desktop,
 * OpenAI Codex CLI, and any MCP-compatible host.
 *
 * Includes:
 * - Named Workhorse Profiles (@fast, @copilot, @deep, etc.) & sticky active default
 * - Smart fuzzy model resolution with provider priority & free-tier preference
 * - MCP App (SEP-1865) UI metadata & app-only backend tools (gracefully ignored by CLI hosts)
 */

const opencodeClient = require('./opencode-client');
const profileStore = require('./profiles');

const DASHBOARD_APP_URI = 'ui://opencode-bridge/dashboard.html';
const TASK_CARD_APP_URI = 'ui://opencode-bridge/task-card.html';

const UI_RESOURCES = [
  {
    uri: DASHBOARD_APP_URI,
    name: 'OpenCode Workhorse Studio',
    description: 'Interactive side-pane and full-page control center for OpenCode workhorse profiles, connected providers, model explorer, and daemon status.',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false
      }
    }
  },
  {
    uri: TASK_CARD_APP_URI,
    name: 'OpenCode Subagent Result Card',
    description: 'Interactive inline result card for OpenCode subagent executions with collapsible reasoning, tool calls, token metrics, and session continuation.',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false
      }
    }
  }
];

const APP_ONLY_META = {
  ui: {
    visibility: ['app']
  }
};

const TOOL_DEFINITIONS = [
  {
    name: 'opencode_delegate_task',
    title: 'Delegate Task to OpenCode Subagent',
    description:
      "Delegate a coding, refactoring, debugging, research, or reasoning task to an OpenCode subagent. Supports named workhorse profiles (e.g. profile: 'copilot' or '@fast'), sticky active defaults (when no model/profile is given, uses the active profile immediately without asking), explicit provider/model, or fuzzy model queries resolved via user preferences.",
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'Detailed task instructions, file paths, and acceptance criteria for the subagent.'
        },
        profile: {
          type: 'string',
          description: "Named workhorse profile alias (e.g. 'fast', '@copilot', 'coder', 'deep'). Overrides active default."
        },
        provider: {
          type: 'string',
          description: "Optional explicit provider ID override (e.g. 'opencode', 'github-copilot', 'openrouter', 'ollama')."
        },
        model: {
          type: 'string',
          description: "Optional model ID, 'provider/model' shorthand, '@profile' alias, or fuzzy query (e.g. 'deepseek flash')."
        },
        effort: {
          type: 'string',
          description: "Optional reasoning effort / model variant override (e.g. 'default', 'low', 'medium', 'high', 'xhigh', 'max', 'thinking', or provider-specific variants like Copilot's 'efficiency', 'balance', 'intelligence')."
        },
        session_id: {
          type: 'string',
          description: 'Existing OpenCode session ID to continue a multi-turn conversation or task.'
        },
        directory: {
          type: 'string',
          description: 'Target project workspace directory path.'
        },
        title: {
          type: 'string',
          description: 'Short descriptive title for the session.'
        }
      },
      required: ['prompt']
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true
    },
    _meta: {
      ui: {
        resourceUri: TASK_CARD_APP_URI
      }
    }
  },
  {
    name: 'opencode_manage_profiles',
    title: 'Manage OpenCode Workhorse Profiles',
    description:
      "Manage named workhorse profiles (@fast, @copilot, @deep, etc.), switch the sticky active default workhorse, configure provider priority and free-tier preferences, or test smart model resolution.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: "Action: 'list', 'get_active', 'set_active', 'upsert', 'delete', 'set_preferences', or 'resolve'.",
          enum: ['list', 'get_active', 'set_active', 'upsert', 'delete', 'set_preferences', 'resolve'],
          default: 'list'
        },
        name: {
          type: 'string',
          description: "Profile alias name (e.g. 'copilot', 'fast', 'deep'). Used by 'set_active', 'upsert', 'delete'."
        },
        provider: {
          type: 'string',
          description: "Provider ID for 'upsert' or 'resolve' (e.g. 'opencode', 'github-copilot', 'ollama')."
        },
        model: {
          type: 'string',
          description: "Model ID or query for 'upsert' or 'resolve'."
        },
        effort: {
          type: 'string',
          description: "Default reasoning effort / model variant for 'upsert' (e.g. 'default', 'low', 'high', 'max', 'efficiency', 'balance', 'intelligence')."
        },
        description: {
          type: 'string',
          description: "Optional human-readable note for 'upsert'."
        },
        set_active: {
          type: 'boolean',
          description: "If true during 'upsert', also sets this profile as the sticky active default.",
          default: false
        },
        rename_from: {
          type: 'string',
          description: "Optional previous profile alias when renaming an existing profile during 'upsert'."
        },
        prefer_free: {
          type: 'boolean',
          description: "For 'set_preferences': prefer free models when resolving ambiguous model queries."
        },
        connected_providers_only: {
          type: 'boolean',
          description: "For 'set_preferences': restrict smart resolution to connected/authenticated providers."
        },
        provider_priority: {
          type: 'array',
          items: { type: 'string' },
          description: "For 'set_preferences': ordered list of preferred provider IDs (highest priority first)."
        }
      }
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  },
  {
    name: 'opencode_list_models',
    title: 'List OpenCode Models & Providers',
    description:
      "List available models, connected providers, and supported reasoning effort variants in OpenCode. Supports filtering by provider, keyword query, or free-only models.",
    inputSchema: {
      type: 'object',
      properties: {
        provider: {
          type: 'string',
          description: "Filter models by provider ID (e.g. 'opencode', 'github-copilot', 'openrouter', 'ollama')."
        },
        query: {
          type: 'string',
          description: "Search keyword matching model id, name, or family (e.g. 'deepseek', 'claude', 'gpt', 'free')."
        },
        free_only: {
          type: 'boolean',
          description: 'If true, only returns models with zero input and output cost.',
          default: false
        },
        connected_only: {
          type: 'boolean',
          description: 'If true, filters to providers currently connected/authenticated in OpenCode.',
          default: true
        }
      }
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  },
  {
    name: 'opencode_server_control',
    title: 'Control OpenCode Background Daemon',
    description:
      "Manage the local background 'opencode serve' daemon. Supports 'status', 'start' (auto-spawns if stopped), 'restart', and 'stop'.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: "The lifecycle action to perform ('status', 'start', 'restart', 'stop').",
          enum: ['status', 'start', 'restart', 'stop'],
          default: 'status'
        }
      }
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false
    }
  },
  {
    name: 'opencode_open_dashboard',
    title: 'OpenCode Studio',
    description:
      'Open the interactive OpenCode Workhorse Studio panel to visually manage saved subagent profiles, switch the active default workhorse, browse connected providers & models, configure provider priority, and monitor the OpenCode daemon.',
    inputSchema: {
      type: 'object',
      properties: {
        tab: {
          type: 'string',
          description: "Optional initial tab ('profiles', 'models', 'preferences', 'sessions').",
          enum: ['profiles', 'models', 'preferences', 'sessions']
        }
      }
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    _meta: {
      ui: {
        resourceUri: DASHBOARD_APP_URI
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'OpenCode Studio' },
          { type: 'global', title: 'OpenCode Studio' }
        ]
      }
    }
  },

  // -------------------------------------------------------------------------
  // App-Only Tools (hidden from LLM; invoked directly by the MCP App iframe)
  // -------------------------------------------------------------------------
  {
    name: 'opencode_app_bootstrap',
    title: 'App Bootstrap Data',
    description: 'Internal app-only tool: loads daemon status, saved profiles, preferences, providers, models, and recent sessions.',
    inputSchema: {
      type: 'object',
      properties: {
        include_models: { type: 'boolean', default: true },
        query: { type: 'string' },
        provider: { type: 'string' },
        free_only: { type: 'boolean', default: false },
        connected_only: { type: 'boolean', default: true }
      }
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'opencode_app_save_profile',
    title: 'App Save Profile',
    description: 'Internal app-only tool: creates or updates a workhorse profile.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        provider: { type: 'string' },
        model: { type: 'string' },
        effort: { type: 'string' },
        description: { type: 'string' },
        setActive: { type: 'boolean' },
        renameFrom: { type: 'string' }
      },
      required: ['name', 'provider', 'model']
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'opencode_app_delete_profile',
    title: 'App Delete Profile',
    description: 'Internal app-only tool: deletes a workhorse profile.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' }
      },
      required: ['name']
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'opencode_app_set_active',
    title: 'App Set Active Profile',
    description: 'Internal app-only tool: switches the sticky active workhorse profile.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' }
      },
      required: ['name']
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'opencode_app_set_preferences',
    title: 'App Update Preferences',
    description: 'Internal app-only tool: updates provider priority and free-tier preferences.',
    inputSchema: {
      type: 'object',
      properties: {
        preferFree: { type: 'boolean' },
        connectedProvidersOnly: { type: 'boolean' },
        providerPriority: {
          type: 'array',
          items: { type: 'string' }
        }
      }
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'opencode_app_server_action',
    title: 'App Server Action',
    description: 'Internal app-only tool: runs status, start, restart, or stop on the OpenCode daemon.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'start', 'restart', 'stop']
        }
      }
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false
    },
    _meta: APP_ONLY_META
  }
];

/**
 * Formats profiles configuration into clean markdown for text-only/CLI hosts.
 */
function formatProfilesMarkdown(config) {
  const active = profileStore.getActiveProfile(config);
  const lines = [
    `### 🎛️ OpenCode Workhorse Profiles`,
    `- **Active Default:** \`@${active.name}\` → \`${active.provider}/${active.model}\` (Effort: \`${active.effort}\`)`,
    `- **Prefer Free:** ${config.preferences.preferFree ? 'Yes' : 'No'} | **Connected Providers Only:** ${config.preferences.connectedProvidersOnly ? 'Yes' : 'No'}`,
    `- **Provider Priority:** ${config.preferences.providerPriority.map(p => `\`${p}\``).join(' → ')}`,
    `- **Config Path:** \`${profileStore.getConfigPath()}\``,
    '',
    '| Alias | Active | Provider | Model | Effort | Description |',
    '|---|---|---|---|---|---|'
  ];

  for (const [name, p] of Object.entries(config.profiles)) {
    const badge = name === config.activeProfile ? '⭐ Active' : '';
    lines.push(
      `| \`@${name}\` | ${badge} | \`${p.provider}\` | \`${p.model}\` | \`${p.effort || 'default'}\` | ${p.description || ''} |`
    );
  }

  return lines.join('\n');
}

/**
 * Loads live models filtered optionally by connected providers.
 */
async function fetchScopedModels({ provider, query, free_only, connected_only } = {}) {
  const [models, providers] = await Promise.all([
    opencodeClient.listModels({ provider, query, free_only }),
    opencodeClient.listProviders().catch(() => [])
  ]);

  let filteredModels = models;
  if (connected_only && providers.length > 0 && !provider) {
    const connectedIds = new Set(providers.filter(p => p.connected).map(p => p.id.toLowerCase()));
    if (connectedIds.size > 0) {
      filteredModels = models.filter(m => connectedIds.has((m.providerID || '').toLowerCase()));
    }
  }

  return { models: filteredModels, providers };
}

/**
 * Loads live models with short retry backoff for freshly started daemons
 * whose provider/model registry may still be warming up right after /api/info becomes healthy.
 */
async function fetchScopedModelsWithRetry(options = {}, { maxAttempts = 1, baseDelayMs = 400 } = {}) {
  let lastResult = { models: [], providers: [] };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchScopedModels(options);
      lastResult = res;
      if (res.models.length > 0 || attempt === maxAttempts) {
        return res;
      }
    } catch {
      if (attempt === maxAttempts) {
        return lastResult;
      }
    }
    await new Promise(resolve => setTimeout(resolve, baseDelayMs * attempt));
  }
  return lastResult;
}

/**
 * Builds the dashboard bootstrap snapshot.
 */
async function buildDashboardSnapshot({
  include_models = true,
  query,
  provider,
  free_only = false,
  connected_only,
  initialTab = 'profiles',
  waitForModels = false
} = {}) {
  const config = profileStore.loadConfig();
  const effectiveConnectedOnly = typeof connected_only === 'boolean'
    ? connected_only
    : (config.preferences?.connectedProvidersOnly ?? true);
  const activeProfile = profileStore.getActiveProfile(config);
  const status = await opencodeClient.getServerStatus();

  let providers = [];
  let models = [];
  let profileMeta = {};
  let totalModelsAvailable = 0;
  let totalModelsAllProviders = 0;
  let sessions = [];

  if (status.running) {
    const modelRetryOpts = waitForModels
      ? { maxAttempts: 5, baseDelayMs: 450 }
      : { maxAttempts: 2, baseDelayMs: 350 };

    const [scoped, sessionList] = await Promise.all([
      include_models
        ? fetchScopedModelsWithRetry({ query, provider, free_only, connected_only: effectiveConnectedOnly }, modelRetryOpts)
        : opencodeClient.listProviders().then(p => ({ models: [], providers: p })).catch(() => ({ models: [], providers: [] })),
      opencodeClient.listSessions({ limit: 15 }).catch(() => [])
    ]);
    providers = scoped.providers;
    const hasConnected = providers.some(p => p.connected);
    const scopedProviders = (effectiveConnectedOnly && hasConnected)
      ? providers.filter(p => p.connected)
      : providers;
    totalModelsAllProviders = scopedProviders.reduce((sum, p) => sum + (p.modelCount || 0), 0) || scoped.models.length;
    totalModelsAvailable = scoped.models.length;
    for (const p of Object.values(config.profiles || {})) {
      const provLower = (p.provider || '').toLowerCase();
      const modelLower = (p.model || '').toLowerCase();
      const key = `${provLower}/${modelLower}`;
      if (!provLower || !modelLower || profileMeta[key]) continue;
      const match = scoped.models.find(
        m => (m.providerID || '').toLowerCase() === provLower && (m.id || '').toLowerCase() === modelLower
      );
      if (match) {
        profileMeta[key] = {
          contextLimit: match.contextLimit || 0,
          variants: Array.isArray(match.variants) ? match.variants : []
        };
      }
    }
    // Cap payload to keep MCP result well under 1 MiB trajectory cap
    models = scoped.models.slice(0, 180);
    sessions = sessionList;
  }

  return {
    initialTab,
    configPath: profileStore.getConfigPath(),
    status,
    config,
    activeProfile,
    providers,
    models,
    profileMeta,
    totalModelsAvailable,
    totalModelsAllProviders,
    totalModelsReturned: models.length,
    sessions,
    validEfforts: profileStore.VALID_EFFORTS
  };
}

/**
 * Executes an MCP tool and returns both human-readable text (`content`) and
 * rich `structuredContent` for MCP App hosts.
 *
 * @param {string} name Tool name
 * @param {object} args Arguments passed to the tool
 * @returns {Promise<{ text: string, structuredContent?: object }>}
 */
async function executeToolDetailed(name, args = {}) {
  switch (name) {
    case 'opencode_delegate_task': {
      if (!args.prompt) {
        throw new Error("Missing required parameter: 'prompt'");
      }

      const config = profileStore.loadConfig();
      const needsLiveResolution = !args.profile && Boolean(args.model) && !args.model.trim().startsWith('@');
      let liveModels = [];

      if (needsLiveResolution) {
        try {
          const scoped = await fetchScopedModels({
            provider: args.provider,
            connected_only: config.preferences.connectedProvidersOnly
          });
          liveModels = scoped.models;
        } catch {
          liveModels = [];
        }
      }

      const resolution = profileStore.resolveTarget({
        profile: args.profile,
        provider: args.provider,
        model: args.model,
        effort: args.effort,
        liveModels,
        config
      });

      if (!resolution.resolved && resolution.ambiguous) {
        const candidateLines = resolution.candidates.map((c, idx) =>
          `${idx + 1}. \`${c.provider}/${c.model}\` — ${c.name} (${c.isFree ? 'Free' : 'Paid'})`
        );
        const text = [
          `### 🔀 Multiple Matching Models Found`,
          `Your query \`${args.model}\` matches multiple providers with equal priority. Pick one (or save a profile via \`opencode_manage_profiles\`):`,
          '',
          ...candidateLines
        ].join('\n');

        return {
          text,
          structuredContent: {
            status: 'ambiguous',
            query: args.model,
            candidates: resolution.candidates,
            activeProfile: profileStore.getActiveProfile(config)
          }
        };
      }

      const result = await opencodeClient.runSubagentPrompt({
        prompt: args.prompt,
        providerID: resolution.provider,
        modelID: resolution.model,
        effort: resolution.effort || 'default',
        sessionID: args.session_id || null,
        title: args.title || 'opencode-subagent-task',
        directory: args.directory || null
      });

      const sections = [];
      sections.push(`### 🤖 OpenCode Subagent Response`);
      if (resolution.profileName) {
        sections.push(`- **Profile:** \`@${resolution.profileName}\` (${resolution.source})`);
      }
      sections.push(`- **Session ID:** \`${result.sessionID}\``);
      sections.push(`- **Model:** \`${result.model.providerID}/${result.model.modelID}\` (Effort: \`${result.model.effort}\`)`);

      const tokenParts = [];
      if (result.tokens) {
        if (result.tokens.input) tokenParts.push(`Input: ${result.tokens.input}`);
        if (result.tokens.output) tokenParts.push(`Output: ${result.tokens.output}`);
        if (result.tokens.reasoning) tokenParts.push(`Reasoning: ${result.tokens.reasoning}`);
        if (result.tokens.cache?.read) tokenParts.push(`Cache Read: ${result.tokens.cache.read}`);
      }
      sections.push(`- **Tokens:** ${tokenParts.length > 0 ? tokenParts.join(', ') : 'N/A'}`);
      sections.push(`- **Cost:** $${Number(result.cost || 0).toFixed(4)}`);

      if (result.reasoningText && result.reasoningText.trim().length > 0) {
        sections.push(`\n#### 🧠 Reasoning Process:\n${result.reasoningText.trim()}`);
      }

      sections.push(`\n#### 💬 Final Output:\n${result.responseText || '_No textual output returned._'}`);

      if (result.toolCalls && result.toolCalls.length > 0) {
        sections.push(`\n#### 🛠️ Tool Invocations (${result.toolCalls.length}):`);
        sections.push('```json\n' + JSON.stringify(result.toolCalls, null, 2) + '\n```');
      }

      return {
        text: sections.join('\n'),
        structuredContent: {
          status: 'completed',
          profileName: resolution.profileName || null,
          resolutionSource: resolution.source,
          sessionID: result.sessionID,
          model: result.model,
          tokens: result.tokens,
          cost: result.cost,
          responseText: result.responseText || '',
          reasoningText: result.reasoningText || '',
          toolCalls: result.toolCalls || []
        }
      };
    }

    case 'opencode_manage_profiles': {
      const action = (args.action || 'list').toLowerCase();

      if (action === 'list') {
        const config = profileStore.loadConfig();
        return {
          text: formatProfilesMarkdown(config),
          structuredContent: { config, activeProfile: profileStore.getActiveProfile(config) }
        };
      }

      if (action === 'get_active') {
        const config = profileStore.loadConfig();
        const active = profileStore.getActiveProfile(config);
        return {
          text: `⭐ Active workhorse profile: \`@${active.name}\` → \`${active.provider}/${active.model}\` (Effort: \`${active.effort}\`)`,
          structuredContent: { activeProfile: active, config }
        };
      }

      if (action === 'set_active') {
        if (!args.name) throw new Error("Missing required parameter: 'name'");
        const config = profileStore.setActiveProfile(args.name);
        const active = profileStore.getActiveProfile(config);
        return {
          text: `✅ Active default workhorse switched to \`@${active.name}\` (\`${active.provider}/${active.model}\`, effort: \`${active.effort}\`).`,
          structuredContent: { activeProfile: active, config }
        };
      }

      if (action === 'upsert') {
        if (!args.name) throw new Error("Missing required parameter: 'name'");
        const { config, profile, renamedFrom } = profileStore.upsertProfile(args.name, {
          provider: args.provider,
          model: args.model,
          effort: args.effort || 'default',
          description: args.description || '',
          setActive: Boolean(args.set_active),
          renameFrom: args.rename_from || ''
        });
        const renameNote = renamedFrom ? ` (renamed from \`@${renamedFrom}\`)` : '';
        return {
          text: `✅ Saved workhorse profile \`@${profile.name}\`${renameNote} → \`${profile.provider}/${profile.model}\` (Effort: \`${profile.effort}\`)${config.activeProfile === profile.name ? ' — set as active default.' : '.'}`,
          structuredContent: { profile, renamedFrom: renamedFrom || null, config, activeProfile: profileStore.getActiveProfile(config) }
        };
      }

      if (action === 'delete') {
        if (!args.name) throw new Error("Missing required parameter: 'name'");
        const config = profileStore.deleteProfile(args.name);
        return {
          text: `🗑️ Deleted profile \`@${profileStore.normalizeProfileName(args.name)}\`. Active default is now \`@${config.activeProfile}\`.`,
          structuredContent: { config, activeProfile: profileStore.getActiveProfile(config) }
        };
      }

      if (action === 'set_preferences') {
        const config = profileStore.updatePreferences({
          preferFree: args.prefer_free,
          connectedProvidersOnly: args.connected_providers_only,
          providerPriority: args.provider_priority
        });
        return {
          text: `✅ Updated preferences.\n\n${formatProfilesMarkdown(config)}`,
          structuredContent: { config }
        };
      }

      if (action === 'resolve') {
        const config = profileStore.loadConfig();
        let liveModels = [];
        try {
          const scoped = await fetchScopedModels({
            provider: args.provider,
            connected_only: config.preferences.connectedProvidersOnly
          });
          liveModels = scoped.models;
        } catch {
          liveModels = [];
        }
        const resolved = profileStore.resolveTarget({
          profile: args.name,
          provider: args.provider,
          model: args.model,
          effort: args.effort,
          liveModels,
          config
        });
        const text = resolved.resolved
          ? `✅ Resolved → \`${resolved.provider}/${resolved.model}\` (Effort: \`${resolved.effort}\`, Source: \`${resolved.source}\`)`
          : `🔀 Ambiguous match for \`${args.model}\`. Top candidates:\n` +
            resolved.candidates.map((c, i) => `${i + 1}. \`${c.provider}/${c.model}\` (${c.isFree ? 'Free' : 'Paid'})`).join('\n');
        return { text, structuredContent: resolved };
      }

      throw new Error(`Unsupported action "${action}" for opencode_manage_profiles.`);
    }

    case 'opencode_list_models': {
      const { models, providers } = await fetchScopedModels({
        provider: args.provider,
        query: args.query,
        free_only: args.free_only,
        connected_only: args.connected_only !== false
      });

      if (models.length === 0) {
        return {
          text: `No models matched the specified criteria (Provider: ${args.provider || 'any'}, Query: "${args.query || ''}", Free Only: ${!!args.free_only}, Connected Only: ${args.connected_only !== false}).`,
          structuredContent: { models: [], providers }
        };
      }

      const lines = [
        `### 📋 Available Models (${models.length} found)`,
        '',
        '| Provider | Model ID | Name | Free | Context Limit | Reasoning Variants |',
        '|---|---|---|---|---|---|'
      ];

      for (const m of models) {
        const variantsStr = (m.variants && m.variants.length > 0) ? m.variants.join(', ') : 'none';
        const freeBadge = m.isFree ? '✅ Free' : 'Paid';
        const contextStr = m.contextLimit ? `${Math.round(m.contextLimit / 1024)}k` : 'N/A';
        lines.push(`| \`${m.providerID}\` | \`${m.id}\` | ${m.name} | ${freeBadge} | ${contextStr} | ${variantsStr} |`);
      }

      return {
        text: lines.join('\n'),
        structuredContent: {
          models: models.slice(0, 200),
          providers
        }
      };
    }

    case 'opencode_server_control': {
      const action = (args.action || 'status').toLowerCase();

      if (action === 'status') {
        const status = await opencodeClient.getServerStatus();
        return {
          text: [
            `### 🖥️ OpenCode Server Status`,
            `- **Running:** ${status.running ? '🟢 Online' : '🔴 Offline'}`,
            `- **URL:** ${status.url ? `\`${status.url}\`` : 'N/A'}`,
            `- **Port:** ${status.port || 'N/A'}`,
            `- **PID:** ${status.pid || 'N/A'}`,
            `- **Version:** ${status.version || 'Unknown'}`,
            `- **Auto-Managed Daemon:** ${status.autoManaged ? 'Yes' : 'No'}`
          ].join('\n'),
          structuredContent: status
        };
      }

      if (action === 'start') {
        const server = await opencodeClient.ensureServer();
        return {
          text: [
            `### 🚀 OpenCode Server Started / Verified`,
            `- **Status:** 🟢 Online`,
            `- **URL:** \`${server.url}\``,
            `- **Port:** ${server.port}`,
            `- **PID:** ${server.pid || 'N/A'}`,
            `- **Version:** ${server.version || 'Unknown'}`,
            `- **Auto-Managed Daemon:** ${server.autoManaged ? 'Yes' : 'No'}`
          ].join('\n'),
          structuredContent: { running: true, ...server }
        };
      }

      if (action === 'stop') {
        const stopResult = await opencodeClient.stopServer();
        return {
          text: [
            `### 🛑 OpenCode Server Stop`,
            `- **Message:** ${stopResult.message}`,
            `- **Process Terminated:** ${stopResult.killed ? 'Yes' : 'No'}`
          ].join('\n'),
          structuredContent: { running: false, ...stopResult }
        };
      }

      if (action === 'restart') {
        await opencodeClient.stopServer();
        const server = await opencodeClient.ensureServer();
        return {
          text: [
            `### 🔄 OpenCode Server Restarted`,
            `- **Status:** 🟢 Online`,
            `- **URL:** \`${server.url}\``,
            `- **Port:** ${server.port}`,
            `- **PID:** ${server.pid || 'N/A'}`,
            `- **Version:** ${server.version || 'Unknown'}`,
            `- **Auto-Managed Daemon:** ${server.autoManaged ? 'Yes' : 'No'}`
          ].join('\n'),
          structuredContent: { running: true, ...server }
        };
      }

      throw new Error(`Unsupported server control action: "${action}". Valid actions: 'status', 'start', 'restart', 'stop'.`);
    }

    case 'opencode_open_dashboard': {
      const snapshot = await buildDashboardSnapshot({
        include_models: true,
        initialTab: args.tab || 'profiles'
      });
      const active = snapshot.activeProfile;
      const text = [
        `### 🎛️ OpenCode Workhorse Studio`,
        `- **Daemon:** ${snapshot.status.running ? `🟢 Online (${snapshot.status.url})` : '🔴 Offline (will auto-start on demand)'}`,
        `- **Active Workhorse:** \`@${active.name}\` → \`${active.provider}/${active.model}\` (Effort: \`${active.effort}\`)`,
        `- **Saved Profiles:** ${Object.keys(snapshot.config.profiles).map(p => `\`@${p}\``).join(', ')}`
      ].join('\n');

      return {
        text,
        structuredContent: snapshot
      };
    }

    // App-only backend tools
    case 'opencode_app_bootstrap': {
      const snapshot = await buildDashboardSnapshot({
        include_models: args.include_models !== false,
        query: args.query,
        provider: args.provider,
        free_only: Boolean(args.free_only),
        connected_only: args.connected_only !== false
      });
      return {
        text: 'Bootstrap snapshot loaded.',
        structuredContent: snapshot
      };
    }

    case 'opencode_app_save_profile': {
      const { config, profile, renamedFrom } = profileStore.upsertProfile(args.name, {
        provider: args.provider,
        model: args.model,
        effort: args.effort || 'default',
        description: args.description || '',
        setActive: Boolean(args.setActive),
        renameFrom: args.renameFrom || ''
      });
      return {
        text: renamedFrom ? `Renamed @${renamedFrom} to @${profile.name}` : `Saved @${profile.name}`,
        structuredContent: { config, profile, renamedFrom: renamedFrom || null, activeProfile: profileStore.getActiveProfile(config) }
      };
    }

    case 'opencode_app_delete_profile': {
      const config = profileStore.deleteProfile(args.name);
      return {
        text: `Deleted @${args.name}`,
        structuredContent: { config, activeProfile: profileStore.getActiveProfile(config) }
      };
    }

    case 'opencode_app_set_active': {
      const config = profileStore.setActiveProfile(args.name);
      return {
        text: `Active profile set to @${config.activeProfile}`,
        structuredContent: { config, activeProfile: profileStore.getActiveProfile(config) }
      };
    }

    case 'opencode_app_set_preferences': {
      const config = profileStore.updatePreferences({
        preferFree: args.preferFree,
        connectedProvidersOnly: args.connectedProvidersOnly,
        providerPriority: args.providerPriority
      });
      return {
        text: 'Preferences updated.',
        structuredContent: { config, activeProfile: profileStore.getActiveProfile(config) }
      };
    }

    case 'opencode_app_server_action': {
      const action = (args.action || 'status').toLowerCase();
      const actionRes = await executeToolDetailed('opencode_server_control', { action });
      const config = profileStore.loadConfig();
      const snapshot = await buildDashboardSnapshot({
        include_models: action !== 'stop',
        connected_only: config.preferences?.connectedProvidersOnly ?? true,
        waitForModels: action === 'start' || action === 'restart'
      });
      return {
        text: actionRes.text,
        structuredContent: {
          ...actionRes.structuredContent,
          snapshot
        }
      };
    }

    default:
      throw new Error(`Unknown tool: "${name}"`);
  }
}

/**
 * Backward-compatible wrapper returning only the formatted string output.
 */
async function executeTool(name, args = {}) {
  const result = await executeToolDetailed(name, args);
  return result.text;
}

module.exports = {
  DASHBOARD_APP_URI,
  TASK_CARD_APP_URI,
  UI_RESOURCES,
  TOOL_DEFINITIONS,
  executeTool,
  executeToolDetailed
};
