import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'OpenCode Workhorse Studio', version: '2.0.0' }, {});

const state = {
  tab: 'profiles',
  loading: true,
  toast: null,
  snapshot: null,
  filterProvider: '',
  filterQuery: '',
  filterFreeOnly: false,
  editingProfile: null,
  quickSaveTarget: null
};

const root = document.getElementById('root');

function setToast(message, isError = false) {
  state.toast = { message, isError };
  render();
  setTimeout(() => {
    if (state.toast && state.toast.message === message) {
      state.toast = null;
      render();
    }
  }, 4000);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'checked') node.checked = Boolean(v);
    else if (k === 'value') node.value = String(v);
    else node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function applyThemeFromContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.setAttribute('data-theme', ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

async function callBackend(name, args = {}) {
  const res = await app.callServerTool({ name, arguments: args });
  if (res?.isError) {
    const errText = res?.content?.[0]?.text || `Tool ${name} failed`;
    throw new Error(errText);
  }
  return res?.structuredContent || null;
}

async function refreshBootstrap() {
  state.loading = true;
  render();
  try {
    const data = await callBackend('opencode_app_bootstrap', {
      include_models: true,
      connected_only: state.snapshot?.config?.preferences?.connectedProvidersOnly ?? true
    });
    if (data) {
      state.snapshot = data;
    }
  } catch (err) {
    setToast(err.message, true);
  } finally {
    state.loading = false;
    render();
  }
}

async function handleSetActive(profileName) {
  try {
    const res = await callBackend('opencode_app_set_active', { name: profileName });
    if (res?.config && state.snapshot) {
      state.snapshot.config = res.config;
      state.snapshot.activeProfile = res.activeProfile;
    }
    setToast(`Active workhorse switched to @${profileName}`);
  } catch (err) {
    setToast(err.message, true);
  }
}

async function handleDeleteProfile(profileName) {
  try {
    const res = await callBackend('opencode_app_delete_profile', { name: profileName });
    if (res?.config && state.snapshot) {
      state.snapshot.config = res.config;
      state.snapshot.activeProfile = res.activeProfile;
    }
    setToast(`Deleted profile @${profileName}`);
  } catch (err) {
    setToast(err.message, true);
  }
}

async function handleSaveProfile(payload) {
  try {
    const res = await callBackend('opencode_app_save_profile', payload);
    if (res?.config && state.snapshot) {
      state.snapshot.config = res.config;
      state.snapshot.activeProfile = res.activeProfile;
    }
    state.editingProfile = null;
    state.quickSaveTarget = null;
    setToast(`Saved profile @${res?.profile?.name || payload.name}`);
  } catch (err) {
    setToast(err.message, true);
  }
}

async function handleServerAction(action) {
  try {
    setToast(`Running daemon action: ${action}...`);
    await callBackend('opencode_app_server_action', { action });
    await refreshBootstrap();
    setToast(`Daemon ${action} completed.`);
  } catch (err) {
    setToast(err.message, true);
  }
}

async function handleUpdatePreferences(updates) {
  try {
    const res = await callBackend('opencode_app_set_preferences', updates);
    if (res?.config && state.snapshot) {
      state.snapshot.config = res.config;
    }
    setToast('Preferences saved.');
  } catch (err) {
    setToast(err.message, true);
  }
}

async function handleAttachProfileToChat(profileName) {
  const caps = app.getHostCapabilities();
  const prof = state.snapshot?.config?.profiles?.[profileName];
  if (!prof) return;
  try {
    if (caps?.updateModelContext) {
      await app.updateModelContext({
        content: [
          {
            type: 'text',
            text: `Use OpenCode workhorse profile "@${profileName}" (${prof.provider}/${prof.model}, effort: ${prof.effort || 'default'}) for the next delegated task.`,
            _meta: {
              'com.google.antigravity/ui': { label: `Workhorse @${profileName}` }
            }
          }
        ]
      });
      setToast(`Attached @${profileName} to your next message.`);
    } else if (caps?.message) {
      await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: `Switch active OpenCode workhorse to @${profileName}.` }]
      });
    }
  } catch (err) {
    setToast(err.message, true);
  }
}

function renderHeader(snap) {
  const running = Boolean(snap?.status?.running);
  const active = snap?.activeProfile;

  return el('header', { class: 'header' }, [
    el('div', { class: 'brand' }, [
      el('div', { class: 'brand-icon', text: 'OC' }),
      el('div', {}, [
        el('div', { class: 'brand-title', text: 'OpenCode Workhorse Studio' }),
        el('div', {
          class: 'brand-sub',
          text: active
            ? `Active: @${active.name} (${active.provider}/${active.model})`
            : 'Multi-provider subagent control center'
        })
      ])
    ]),
    el('div', { class: 'status-bar' }, [
      el('span', { class: `pill ${running ? 'pill-online' : 'pill-offline'}` }, [
        el('span', { class: 'dot' }),
        running ? `Daemon Online :${snap.status.port || ''}` : 'Daemon Offline'
      ]),
      el('button', {
        type: 'button',
        class: 'btn btn-sm',
        text: running ? 'Restart' : 'Start Daemon',
        onClick: () => handleServerAction(running ? 'restart' : 'start')
      }),
      el('button', {
        type: 'button',
        class: 'btn btn-sm',
        text: 'Refresh',
        onClick: () => refreshBootstrap()
      })
    ])
  ]);
}

function renderProfileForm(initial = {}) {
  const efforts = state.snapshot?.validEfforts || ['default', 'none', 'low', 'medium', 'high', 'xhigh', 'max', 'thinking'];
  let nameVal = initial.name || '';
  let provVal = initial.provider || 'opencode';
  let modelVal = initial.model || 'deepseek-v4.1-flash-free';
  let effortVal = initial.effort || 'default';
  let descVal = initial.description || '';
  let setActiveVal = Boolean(initial.setActive);

  const form = el('div', { class: 'card' }, [
    el('div', { class: 'card-row' }, [
      el('strong', { text: initial.isEdit ? `Edit Profile @${initial.name}` : 'Save Workhorse Profile' }),
      el('button', {
        type: 'button',
        class: 'btn btn-sm',
        text: 'Cancel',
        onClick: () => {
          state.editingProfile = null;
          state.quickSaveTarget = null;
          render();
        }
      })
    ]),
    el('div', { class: 'form-grid' }, [
      el('div', { class: 'field' }, [
        el('label', { text: 'Alias (without @)' }),
        el('input', {
          class: 'input',
          placeholder: 'e.g. copilot, fast, coder, deep',
          value: nameVal,
          disabled: initial.isEdit ? 'true' : null,
          onInput: e => { nameVal = e.target.value; }
        })
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Provider ID' }),
        el('input', {
          class: 'input',
          placeholder: 'e.g. opencode, github-copilot, ollama',
          value: provVal,
          onInput: e => { provVal = e.target.value; }
        })
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Model ID' }),
        el('input', {
          class: 'input',
          placeholder: 'e.g. deepseek-v4.1-flash-free',
          value: modelVal,
          onInput: e => { modelVal = e.target.value; }
        })
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: 'Reasoning Effort' }),
        el(
          'select',
          {
            class: 'select',
            value: effortVal,
            onChange: e => { effortVal = e.target.value; }
          },
          efforts.map(ef =>
            el('option', { value: ef, text: ef, selected: ef === effortVal ? 'selected' : null })
          )
        )
      ])
    ]),
    el('div', { class: 'field' }, [
      el('label', { text: 'Description (optional)' }),
      el('input', {
        class: 'input',
        placeholder: 'When should this workhorse be used?',
        value: descVal,
        onInput: e => { descVal = e.target.value; }
      })
    ]),
    el('div', { class: 'card-row' }, [
      el('label', { class: 'checkbox-row' }, [
        el('input', {
          type: 'checkbox',
          checked: setActiveVal,
          onChange: e => { setActiveVal = e.target.checked; }
        }),
        'Set as active default workhorse'
      ]),
      el('button', {
        type: 'button',
        class: 'btn btn-primary',
        text: 'Save Profile',
        onClick: () => handleSaveProfile({
          name: nameVal,
          provider: provVal,
          model: modelVal,
          effort: effortVal,
          description: descVal,
          setActive: setActiveVal
        })
      })
    ])
  ]);

  return form;
}

function renderProfilesTab(snap) {
  const profiles = snap?.config?.profiles || {};
  const activeName = snap?.config?.activeProfile;
  const caps = app.getHostCapabilities();
  const canAttach = Boolean(caps?.updateModelContext || caps?.message);

  const container = el('div', { style: 'display:flex;flex-direction:column;gap:10px;' });

  container.appendChild(
    el('div', { class: 'card-row' }, [
      el('span', { class: 'desc-text', text: 'Use @alias in chat (e.g. "delegate with @copilot") or rely on the active default.' }),
      el('button', {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        text: '+ New Profile',
        onClick: () => {
          state.editingProfile = { name: '', provider: 'opencode', model: '', effort: 'default', setActive: false };
          render();
        }
      })
    ])
  );

  if (state.editingProfile) {
    container.appendChild(renderProfileForm(state.editingProfile));
  }

  const grid = el('div', { class: 'grid-profiles' });
  const entries = Object.entries(profiles);

  for (const [name, p] of entries) {
    const isActive = name === activeName;
    const card = el('div', { class: `card ${isActive ? 'card-active' : ''}` }, [
      el('div', { class: 'card-row' }, [
        el('span', { class: 'alias-name', text: `@${name}` }),
        el('div', { class: 'controls-row' }, [
          isActive ? el('span', { class: 'pill pill-info', text: 'Active Default' }) : null,
          el('span', { class: 'pill', text: `effort: ${p.effort || 'default'}` })
        ])
      ]),
      el('div', { class: 'model-spec', text: `${p.provider} / ${p.model}` }),
      p.description ? el('div', { class: 'desc-text', text: p.description }) : null,
      el('div', { class: 'controls-row' }, [
        !isActive
          ? el('button', {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              text: 'Set Active',
              onClick: () => handleSetActive(name)
            })
          : null,
        canAttach
          ? el('button', {
              type: 'button',
              class: 'btn btn-sm',
              text: 'Use in Chat',
              onClick: () => handleAttachProfileToChat(name)
            })
          : null,
        el('button', {
          type: 'button',
          class: 'btn btn-sm',
          text: 'Edit',
          onClick: () => {
            state.editingProfile = { isEdit: true, name, ...p, setActive: isActive };
            render();
          }
        }),
        entries.length > 1
          ? el('button', {
              type: 'button',
              class: 'btn btn-danger btn-sm',
              text: 'Delete',
              onClick: () => handleDeleteProfile(name)
            })
          : null
      ])
    ]);
    grid.appendChild(card);
  }

  container.appendChild(grid);
  return container;
}

function renderModelsTab(snap) {
  const container = el('div', { style: 'display:flex;flex-direction:column;gap:10px;' });

  if (!snap?.status?.running) {
    container.appendChild(
      el('div', { class: 'empty-state' }, [
        el('div', { text: 'OpenCode daemon is currently offline.' }),
        el('div', { style: 'margin-top:8px;' }, [
          el('button', {
            type: 'button',
            class: 'btn btn-primary',
            text: 'Start Daemon & Load Models',
            onClick: () => handleServerAction('start')
          })
        ])
      ])
    );
    return container;
  }

  if (state.quickSaveTarget) {
    container.appendChild(renderProfileForm(state.quickSaveTarget));
  }

  const providers = snap.providers || [];
  const models = snap.models || [];

  // Search & Free filter row
  container.appendChild(
    el('div', { class: 'controls-row' }, [
      el('input', {
        class: 'input input-grow',
        placeholder: 'Search models (e.g. deepseek, claude, gpt, qwen)...',
        value: state.filterQuery,
        onInput: e => {
          state.filterQuery = e.target.value;
          render();
        }
      }),
      el('label', { class: 'checkbox-row' }, [
        el('input', {
          type: 'checkbox',
          checked: state.filterFreeOnly,
          onChange: e => {
            state.filterFreeOnly = e.target.checked;
            render();
          }
        }),
        'Free only'
      ])
    ])
  );

  // Provider chips
  if (providers.length > 0) {
    const chips = el('div', { class: 'chips' }, [
      el('button', {
        type: 'button',
        class: 'chip',
        'aria-pressed': state.filterProvider === '' ? 'true' : 'false',
        text: `All (${models.length})`,
        onClick: () => {
          state.filterProvider = '';
          render();
        }
      }),
      ...providers.slice(0, 12).map(p =>
        el('button', {
          type: 'button',
          class: 'chip',
          'aria-pressed': state.filterProvider === p.id ? 'true' : 'false',
          text: `${p.id} (${p.modelCount})`,
          onClick: () => {
            state.filterProvider = state.filterProvider === p.id ? '' : p.id;
            render();
          }
        })
      )
    ]);
    container.appendChild(chips);
  }

  const q = state.filterQuery.trim().toLowerCase();
  const filtered = models.filter(m => {
    if (state.filterProvider && m.providerID !== state.filterProvider) return false;
    if (state.filterFreeOnly && !m.isFree) return false;
    if (q) {
      const hay = `${m.providerID} ${m.id} ${m.name}`.toLowerCase();
      return hay.includes(q);
    }
    return true;
  });

  if (filtered.length === 0) {
    container.appendChild(el('div', { class: 'empty-state', text: 'No models match your current filter.' }));
    return container;
  }

  const list = el('div', { class: 'model-list' });
  for (const m of filtered.slice(0, 80)) {
    const suggestedAlias = m.id
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()
      .slice(0, 20);

    list.appendChild(
      el('div', { class: 'model-item' }, [
        el('div', { style: 'min-width:0;' }, [
          el('div', { class: 'controls-row' }, [
            el('strong', { text: m.name || m.id }),
            el('span', { class: `pill ${m.isFree ? 'pill-free' : 'pill-paid'}`, text: m.isFree ? 'Free' : 'Paid' }),
            m.contextLimit ? el('span', { class: 'pill', text: `${Math.round(m.contextLimit / 1024)}k ctx` }) : null
          ]),
          el('div', { class: 'model-spec', text: `${m.providerID} / ${m.id}` })
        ]),
        el('div', { class: 'controls-row' }, [
          el('button', {
            type: 'button',
            class: 'btn btn-sm',
            text: '+ Save Profile',
            onClick: () => {
              state.quickSaveTarget = {
                name: suggestedAlias,
                provider: m.providerID,
                model: m.id,
                effort: 'default',
                description: `${m.providerID} — ${m.name || m.id}`,
                setActive: false
              };
              render();
            }
          }),
          el('button', {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            text: 'Use Now',
            onClick: () => handleSaveProfile({
              name: state.snapshot?.config?.activeProfile || 'active',
              provider: m.providerID,
              model: m.id,
              effort: 'default',
              description: `${m.providerID} — ${m.name || m.id}`,
              setActive: true
            })
          })
        ])
      ])
    );
  }

  container.appendChild(list);
  return container;
}

function renderPreferencesTab(snap) {
  const prefs = snap?.config?.preferences || {
    preferFree: true,
    connectedProvidersOnly: true,
    providerPriority: ['opencode', 'github-copilot', 'ollama', 'openrouter']
  };
  const priority = [...(prefs.providerPriority || [])];
  let newProviderInput = '';

  const move = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= priority.length) return;
    [priority[idx], priority[target]] = [priority[target], priority[idx]];
    handleUpdatePreferences({ providerPriority: priority });
  };

  const remove = (idx) => {
    priority.splice(idx, 1);
    handleUpdatePreferences({ providerPriority: priority });
  };

  return el('div', { style: 'display:flex;flex-direction:column;gap:12px;' }, [
    el('div', { class: 'card' }, [
      el('strong', { text: 'Smart Model Resolution Rules' }),
      el('div', { class: 'desc-text', text: 'When you ask for a model by name without a provider (e.g. "deepseek flash"), OpenCode Bridge uses these rules to pick the right provider automatically.' }),
      el('label', { class: 'checkbox-row' }, [
        el('input', {
          type: 'checkbox',
          checked: prefs.preferFree,
          onChange: e => handleUpdatePreferences({ preferFree: e.target.checked })
        }),
        'Prefer free-tier models when both free and paid versions exist'
      ]),
      el('label', { class: 'checkbox-row' }, [
        el('input', {
          type: 'checkbox',
          checked: prefs.connectedProvidersOnly,
          onChange: e => handleUpdatePreferences({ connectedProvidersOnly: e.target.checked })
        }),
        'Restrict smart resolution to connected/authenticated providers'
      ])
    ]),
    el('div', { class: 'card' }, [
      el('strong', { text: 'Provider Priority Order (Highest First)' }),
      el('div', { class: 'priority-list' }, priority.map((prov, idx) =>
        el('div', { class: 'priority-item' }, [
          el('span', { class: 'alias-name', text: `${idx + 1}. ${prov}` }),
          el('div', { class: 'controls-row' }, [
            el('button', { type: 'button', class: 'btn btn-sm', text: '↑', disabled: idx === 0, onClick: () => move(idx, -1) }),
            el('button', { type: 'button', class: 'btn btn-sm', text: '↓', disabled: idx === priority.length - 1, onClick: () => move(idx, 1) }),
            el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: '×', onClick: () => remove(idx) })
          ])
        ])
      )),
      el('div', { class: 'controls-row' }, [
        el('input', {
          class: 'input input-grow',
          placeholder: 'Add provider ID (e.g. github-copilot, nvidia)...',
          onInput: e => { newProviderInput = e.target.value; }
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          text: 'Add',
          onClick: () => {
            const clean = newProviderInput.trim().toLowerCase();
            if (!clean || priority.includes(clean)) return;
            priority.push(clean);
            handleUpdatePreferences({ providerPriority: priority });
          }
        })
      ])
    ]),
    el('div', { class: 'desc-text', text: `Shared config file: ${snap?.configPath || '~/.opencode-bridge/profiles.json'}` })
  ]);
}

function renderSessionsTab(snap) {
  const sessions = snap?.sessions || [];
  const caps = app.getHostCapabilities();
  const canAttach = Boolean(caps?.updateModelContext);

  if (sessions.length === 0) {
    return el('div', { class: 'empty-state', text: 'No recent OpenCode sessions found.' });
  }

  return el('div', { style: 'display:flex;flex-direction:column;gap:6px;' }, sessions.map(s =>
    el('div', { class: 'card' }, [
      el('div', { class: 'card-row' }, [
        el('strong', { text: s.title || 'Untitled session' }),
        canAttach
          ? el('button', {
              type: 'button',
              class: 'btn btn-sm',
              text: 'Continue in Chat',
              onClick: async () => {
                await app.updateModelContext({
                  content: [{
                    type: 'text',
                    text: `Continue OpenCode subagent session_id: "${s.id}"`,
                    _meta: { 'com.google.antigravity/ui': { label: `Session ${s.id.slice(0, 12)}` } }
                  }]
                });
                setToast(`Attached session ${s.id} to your next message.`);
              }
            })
          : null
      ]),
      el('div', { class: 'model-spec', text: s.id })
    ])
  ));
}

function render() {
  root.replaceChildren();
  const shell = el('div', { class: 'app-shell' });

  if (state.toast) {
    shell.appendChild(
      el('div', { class: `toast ${state.toast.isError ? 'toast-error' : ''}`, text: state.toast.message })
    );
  }

  const snap = state.snapshot;
  shell.appendChild(renderHeader(snap));

  const tabs = [
    { id: 'profiles', label: `Profiles (${Object.keys(snap?.config?.profiles || {}).length})` },
    { id: 'models', label: `Models (${snap?.models?.length || 0})` },
    { id: 'preferences', label: 'Preferences' },
    { id: 'sessions', label: `Sessions (${snap?.sessions?.length || 0})` }
  ];

  shell.appendChild(
    el('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'OpenCode Studio sections' },
      tabs.map(t =>
        el('button', {
          type: 'button',
          role: 'tab',
          class: 'tab-btn',
          'aria-selected': state.tab === t.id ? 'true' : 'false',
          text: t.label,
          onClick: () => {
            state.tab = t.id;
            render();
          }
        })
      )
    )
  );

  if (state.loading && !snap) {
    shell.appendChild(el('div', { class: 'empty-state', text: 'Loading OpenCode Workhorse Studio...' }));
  } else if (state.tab === 'profiles') {
    shell.appendChild(renderProfilesTab(snap));
  } else if (state.tab === 'models') {
    shell.appendChild(renderModelsTab(snap));
  } else if (state.tab === 'preferences') {
    shell.appendChild(renderPreferencesTab(snap));
  } else if (state.tab === 'sessions') {
    shell.appendChild(renderSessionsTab(snap));
  }

  root.appendChild(shell);
}

// Register handlers BEFORE connecting
app.ontoolinput = ({ arguments: args }) => {
  if (args?.tab) state.tab = args.tab;
  render();
};

app.ontoolresult = (result) => {
  if (result?.structuredContent) {
    state.snapshot = result.structuredContent;
    if (result.structuredContent.initialTab) {
      state.tab = result.structuredContent.initialTab;
    }
    state.loading = false;
    render();
  }
};

app.onhostcontextchanged = (ctx) => {
  applyThemeFromContext(ctx);
};

render();

(async () => {
  try {
    await app.connect();
    applyThemeFromContext(app.getHostContext());
    if (!state.snapshot) {
      await refreshBootstrap();
    }
  } catch (err) {
    state.loading = false;
    setToast(`Connection error: ${err.message}`, true);
  }
})();
