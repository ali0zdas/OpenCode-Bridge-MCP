import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'OpenCode Workhorse Studio', version: '2.0.0' }, {});

const ALIAS_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;

const state = {
  tab: 'profiles',
  loading: true,
  daemonBusy: null, // 'start' | 'restart' | 'stop' | null
  savingProfile: false,
  snapshot: null,
  filterProvider: '',
  filterQuery: '',
  filterFreeOnly: false,
  modelsLoading: false,
  modelQuerySeq: 0,
  modelResults: null,
  modelVariantsCache: new Map(),
  modelMetaSeq: 0,
  editingProfile: null,
  quickSaveTarget: null,
  confirmDeleteName: null,
  formError: null,
  pendingFormFocus: false
};

const root = document.getElementById('root');
let toastTimer = null;
let modelSearchTimer = null;
let modelMetaTimer = null;

// Dedicated persistent toast container so showing/hiding toasts never re-renders forms
const toastRegion = document.createElement('div');
toastRegion.className = 'toast-region';
toastRegion.setAttribute('role', 'status');
toastRegion.setAttribute('aria-live', 'polite');

const mainRegion = document.createElement('div');
mainRegion.className = 'app-shell';

root.appendChild(toastRegion);
root.appendChild(mainRegion);

function setToast(message, isError = false) {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  toastRegion.replaceChildren();
  if (!message) return;

  toastRegion.setAttribute('role', isError ? 'alert' : 'status');
  toastRegion.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  const item = el('div', { class: `toast ${isError ? 'toast-error' : ''}`, text: message });
  toastRegion.appendChild(item);

  toastTimer = setTimeout(() => {
    toastRegion.replaceChildren();
    toastTimer = null;
  }, 4200);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  let deferredValue;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'checked') node.checked = Boolean(v);
    else if (k === 'disabled') node.disabled = Boolean(v);
    else if (k === 'value') deferredValue = String(v);
    else node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  if (deferredValue !== undefined) {
    node.value = deferredValue;
  }
  return node;
}

function createBrandLogoSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '28');
  svg.setAttribute('height', '28');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'brand-logo-svg');

  const block = (x, y, width, height, fill, rx) => {
    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', x);
    rect.setAttribute('y', y);
    rect.setAttribute('width', width);
    rect.setAttribute('height', height);
    if (rx) rect.setAttribute('rx', rx);
    rect.setAttribute('fill', fill);
    return rect;
  };

  // Block bridge (F3): dark tile, white beam + outer legs, grey center pier.
  svg.append(
    block('2', '2', '60', '60', '#131010', '12'),
    block('11', '18', '42', '9', '#FFFFFF'),
    block('11', '27', '9', '20', '#FFFFFF'),
    block('44', '27', '9', '20', '#FFFFFF'),
    block('27.5', '27', '9', '20', '#9B9797'),
  );
  return svg;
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

async function copyText(text, label = 'Copied to clipboard.') {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setToast(label);
  } catch {
    setToast('Could not copy to clipboard.', true);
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

function getScopedProviders(snap) {
  const providers = snap?.providers || [];
  if (providers.length === 0) {
    // Fallback if server only returned models without provider summaries
    const counts = new Map();
    for (const m of snap?.models || []) {
      const pid = m.providerID || 'unknown';
      counts.set(pid, (counts.get(pid) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([id, modelCount]) => ({ id, name: id, connected: true, modelCount }))
      .sort((a, b) => b.modelCount - a.modelCount);
  }
  const connectedOnly = snap?.config?.preferences?.connectedProvidersOnly ?? true;
  const hasConnected = providers.some(p => p.connected);
  const scoped = (connectedOnly && hasConnected)
    ? providers.filter(p => p.connected)
    : providers;
  return [...scoped].sort((a, b) => {
    if (a.connected !== b.connected) return a.connected ? -1 : 1;
    if ((b.modelCount || 0) !== (a.modelCount || 0)) return (b.modelCount || 0) - (a.modelCount || 0);
    return (a.id || '').localeCompare(b.id || '');
  });
}

function getTotalCatalogCount(snap) {
  if (typeof snap?.totalModelsAllProviders === 'number' && snap.totalModelsAllProviders > 0) {
    return snap.totalModelsAllProviders;
  }
  const scoped = getScopedProviders(snap);
  const sum = scoped.reduce((acc, p) => acc + (p.modelCount || 0), 0);
  if (sum > 0) return sum;
  if (typeof snap?.totalModelsAvailable === 'number' && snap.totalModelsAvailable > 0) {
    return snap.totalModelsAvailable;
  }
  return snap?.models?.length || 0;
}

async function fetchModelsFromServer({ updateResultsOnlyFn = null } = {}) {
  const provider = state.filterProvider || undefined;
  const query = state.filterQuery.trim() || undefined;
  const freeOnly = Boolean(state.filterFreeOnly);
  const connectedOnly = state.snapshot?.config?.preferences?.connectedProvidersOnly ?? true;

  if (!provider && !query && !freeOnly) {
    state.modelQuerySeq += 1;
    state.modelResults = null;
    state.modelsLoading = false;
    if (updateResultsOnlyFn) updateResultsOnlyFn();
    else render();
    return;
  }

  const seq = ++state.modelQuerySeq;
  state.modelsLoading = true;
  if (updateResultsOnlyFn) updateResultsOnlyFn();
  else render();

  try {
    const data = await callBackend('opencode_app_bootstrap', {
      include_models: true,
      provider,
      query,
      free_only: freeOnly,
      connected_only: connectedOnly
    });
    if (seq !== state.modelQuerySeq) return;
    if (data) {
      if (state.snapshot && Array.isArray(data.providers) && data.providers.length > 0) {
        state.snapshot.providers = data.providers;
      }
      if (state.snapshot && typeof data.totalModelsAllProviders === 'number') {
        state.snapshot.totalModelsAllProviders = data.totalModelsAllProviders;
      }
      state.modelResults = {
        models: data.models || [],
        totalModelsAvailable: typeof data.totalModelsAvailable === 'number'
          ? data.totalModelsAvailable
          : (data.models || []).length
      };
    }
  } catch (err) {
    if (seq === state.modelQuerySeq) {
      setToast(err.message, true);
    }
  } finally {
    if (seq === state.modelQuerySeq) {
      state.modelsLoading = false;
      if (updateResultsOnlyFn) updateResultsOnlyFn();
      else render();
    }
  }
}

function scheduleServerModelSearch(updateResultsOnlyFn) {
  if (modelSearchTimer) {
    clearTimeout(modelSearchTimer);
    modelSearchTimer = null;
  }
  const hasFilters = Boolean(state.filterQuery.trim() || state.filterProvider || state.filterFreeOnly);
  if (!hasFilters) {
    state.modelQuerySeq += 1;
    state.modelResults = null;
    state.modelsLoading = false;
    updateResultsOnlyFn();
    return;
  }
  modelSearchTimer = setTimeout(() => {
    modelSearchTimer = null;
    fetchModelsFromServer({ updateResultsOnlyFn });
  }, 220);
}

async function refreshBootstrap({ silent = false } = {}) {
  state.loading = true;
  if (!silent) render();
  try {
    const data = await callBackend('opencode_app_bootstrap', {
      include_models: true,
      connected_only: state.snapshot?.config?.preferences?.connectedProvidersOnly ?? true
    });
    if (data) {
      state.snapshot = data;
      state.modelVariantsCache.clear();
      const validProviders = getScopedProviders(data);
      if (state.filterProvider && !validProviders.some(p => p.id === state.filterProvider)) {
        state.filterProvider = '';
      }
      if (state.filterProvider || state.filterQuery.trim() || state.filterFreeOnly) {
        await fetchModelsFromServer();
      } else {
        state.modelResults = null;
      }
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
    render();
    setToast(`Active workhorse switched to @${profileName}.`);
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
    state.confirmDeleteName = null;
    if (state.editingProfile?.originalName === profileName) {
      state.editingProfile = null;
    }
    render();
    setToast(`Deleted profile @${profileName}.`);
  } catch (err) {
    setToast(err.message, true);
  }
}

async function handleSaveProfile(payload) {
  const cleanName = (payload.name || '').trim().replace(/^@+/, '').toLowerCase();
  const cleanProvider = (payload.provider || '').trim();
  const cleanModel = (payload.model || '').trim();

  if (!cleanName || !ALIAS_PATTERN.test(cleanName)) {
    state.formError = 'Alias must be 1-32 lowercase letters, numbers, hyphens, or underscores (e.g. "fast", "copilot").';
    render();
    document.getElementById('prof-alias')?.focus();
    return;
  }
  if (!cleanProvider) {
    state.formError = 'Provider ID is required (e.g. "opencode", "github-copilot").';
    render();
    document.getElementById('prof-provider')?.focus();
    return;
  }
  if (!cleanModel) {
    state.formError = 'Model ID is required.';
    render();
    document.getElementById('prof-model')?.focus();
    return;
  }

  state.formError = null;
  state.savingProfile = true;
  render();

  try {
    const res = await callBackend('opencode_app_save_profile', {
      name: cleanName,
      provider: cleanProvider,
      model: cleanModel,
      effort: payload.effort || 'default',
      description: payload.description || '',
      setActive: Boolean(payload.setActive),
      renameFrom: payload.renameFrom || undefined
    });
    if (res?.config && state.snapshot) {
      state.snapshot.config = res.config;
      state.snapshot.activeProfile = res.activeProfile;
    }
    state.editingProfile = null;
    state.quickSaveTarget = null;
    state.savingProfile = false;
    render();
    if (res?.renamedFrom) {
      setToast(`Renamed @${res.renamedFrom} → @${res.profile?.name || cleanName}.`);
    } else {
      setToast(`Saved profile @${res?.profile?.name || cleanName}.`);
    }
  } catch (err) {
    state.savingProfile = false;
    state.formError = err.message;
    render();
    setToast(err.message, true);
  }
}

async function handleServerAction(action) {
  if (state.daemonBusy) return;
  state.daemonBusy = action;
  render();
  try {
    const verb = action === 'start' ? 'Starting' : action === 'restart' ? 'Restarting' : 'Stopping';
    setToast(`${verb} OpenCode daemon...`);
    const res = await callBackend('opencode_app_server_action', { action });
    if (res?.snapshot) {
      state.snapshot = res.snapshot;
      // If daemon just started/restarted and models are still warming up, do one extra refresh
      if ((action === 'start' || action === 'restart') && res.snapshot.status?.running && (res.snapshot.models || []).length === 0) {
        await new Promise(r => setTimeout(r, 800));
        await refreshBootstrap({ silent: true });
      }
    } else {
      await refreshBootstrap({ silent: true });
    }
    const modelCount = state.snapshot?.models?.length || 0;
    if (action === 'stop') {
      setToast('OpenCode daemon stopped.');
    } else {
      setToast(`Daemon ${action === 'start' ? 'started' : 'restarted'} (${modelCount} models loaded).`);
    }
  } catch (err) {
    setToast(err.message, true);
  } finally {
    state.daemonBusy = null;
    render();
  }
}

async function handleUpdatePreferences(updates) {
  try {
    const res = await callBackend('opencode_app_set_preferences', updates);
    if (res?.config && state.snapshot) {
      state.snapshot.config = res.config;
    }
    render();
    setToast('Preferences saved.');
    // If connectedProvidersOnly changed, reload models so the Models tab reflects the new scope immediately
    if (typeof updates.connectedProvidersOnly === 'boolean' && state.snapshot?.status?.running) {
      await refreshBootstrap({ silent: true });
    }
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
  const busy = Boolean(state.daemonBusy);
  const busyLabel =
    state.daemonBusy === 'start' ? 'Starting...' :
    state.daemonBusy === 'restart' ? 'Restarting...' :
    state.daemonBusy === 'stop' ? 'Stopping...' : null;

  return el('header', { class: 'header' }, [
    el('div', { class: 'brand' }, [
      el('div', { class: 'brand-icon' }, [createBrandLogoSvg()]),
      el('div', { class: 'brand-text' }, [
        el('h1', { class: 'brand-title', text: 'OpenCode Workhorse Studio' }),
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
        el('span', { class: 'dot', 'aria-hidden': 'true' }),
        running ? `Online :${snap.status.port || ''}` : 'Offline'
      ]),
      running
        ? el('button', {
            type: 'button',
            class: 'btn btn-sm',
            disabled: busy,
            text: state.daemonBusy === 'restart' ? 'Restarting...' : 'Restart',
            onClick: () => handleServerAction('restart')
          })
        : el('button', {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            disabled: busy,
            text: busyLabel || 'Start Daemon',
            onClick: () => handleServerAction('start')
          }),
      running
        ? el('button', {
            type: 'button',
            class: 'btn btn-sm',
            disabled: busy,
            text: state.daemonBusy === 'stop' ? 'Stopping...' : 'Stop',
            onClick: () => handleServerAction('stop')
          })
        : null,
      el('button', {
        type: 'button',
        class: 'btn btn-sm',
        disabled: busy || state.loading,
        text: state.loading ? 'Loading...' : 'Refresh',
        onClick: () => refreshBootstrap()
      })
    ])
  ]);
}

function getKnownProviders(snap) {
  const set = new Set();
  for (const p of snap?.config?.preferences?.providerPriority || []) set.add(p);
  for (const p of snap?.providers || []) if (p.id) set.add(p.id);
  for (const m of snap?.models || []) if (m.providerID) set.add(m.providerID);
  return Array.from(set);
}

function formatContextLimit(limit) {
  if (!limit || limit <= 0) return '';
  if (limit >= 1000000) {
    const m = limit / (1024 * 1024);
    const rounded = Math.round(m * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}M context`;
  }
  return `${Math.round(limit / 1024)}k context`;
}

function makeModelKey(providerID, modelID) {
  return `${String(providerID || '').trim().toLowerCase()}/${String(modelID || '').trim().toLowerCase()}`;
}

function getKnownModelEntry(providerID, modelID) {
  const prov = String(providerID || '').trim().toLowerCase();
  const model = String(modelID || '').trim().toLowerCase();
  if (!prov || !model) return null;

  const sources = [state.modelResults?.models, state.snapshot?.models];
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    const hit = list.find(
      m => (m.providerID || '').toLowerCase() === prov && (m.id || '').toLowerCase() === model
    );
    if (hit) {
      const variants = Array.isArray(hit.variants)
        ? hit.variants.map(v => String(v).trim().toLowerCase()).filter(Boolean)
        : [];
      return { found: true, variants, contextLimit: hit.contextLimit || 0 };
    }
  }

  const key = makeModelKey(prov, model);
  const profMeta = state.snapshot?.profileMeta?.[key];
  if (profMeta) {
    const variants = Array.isArray(profMeta.variants)
      ? profMeta.variants.map(v => String(v).trim().toLowerCase()).filter(Boolean)
      : [];
    return { found: true, variants, contextLimit: profMeta.contextLimit || 0 };
  }

  const cached = state.modelVariantsCache.get(key);
  if (cached) return cached;
  return null;
}

function buildEffortOptions(snap, providerID, modelID, currentEffort) {
  const fallbackEfforts = snap?.validEfforts || ['default', 'none', 'low', 'medium', 'high', 'xhigh', 'max', 'thinking'];
  const entry = getKnownModelEntry(providerID, modelID);
  const current = String(currentEffort || 'default').trim().toLowerCase() || 'default';

  let baseList;
  let source;
  let hint = '';

  if (entry?.found) {
    const unique = new Set(['default']);
    for (const v of entry.variants) {
      const clean = String(v).trim().toLowerCase();
      if (clean) unique.add(clean);
    }
    baseList = Array.from(unique);
    source = 'model';
    hint = entry.variants.length > 0
      ? `Supported: ${entry.variants.join(', ')}`
      : 'No custom variants for this model (uses default).';
  } else {
    baseList = fallbackEfforts;
    source = 'fallback';
  }

  const options = baseList.map(v => ({ value: v, label: v }));
  if (current && !baseList.includes(current)) {
    options.push({
      value: current,
      label: source === 'model' ? `${current} (custom / unsupported)` : current
    });
  }

  return { options, source, hint };
}

function scheduleModelMetaLookup(providerID, modelID, onResolved) {
  if (modelMetaTimer) {
    clearTimeout(modelMetaTimer);
    modelMetaTimer = null;
  }
  const prov = String(providerID || '').trim();
  const model = String(modelID || '').trim();
  if (!prov || !model || !state.snapshot?.status?.running) return;
  if (getKnownModelEntry(prov, model)) return;

  const seq = ++state.modelMetaSeq;
  modelMetaTimer = setTimeout(async () => {
    modelMetaTimer = null;
    try {
      const data = await callBackend('opencode_app_bootstrap', {
        include_models: true,
        provider: prov,
        query: model,
        connected_only: false
      });
      if (seq !== state.modelMetaSeq) return;
      const models = data?.models || [];
      const exact = models.find(
        m => (m.providerID || '').toLowerCase() === prov.toLowerCase() &&
             (m.id || '').toLowerCase() === model.toLowerCase()
      );
      if (exact) {
        const variants = Array.isArray(exact.variants)
          ? exact.variants.map(v => String(v).trim().toLowerCase()).filter(Boolean)
          : [];
        state.modelVariantsCache.set(makeModelKey(prov, model), {
          found: true,
          variants,
          contextLimit: exact.contextLimit || 0
        });
      } else {
        state.modelVariantsCache.set(makeModelKey(prov, model), { found: false, variants: [], contextLimit: 0 });
      }
      if (typeof onResolved === 'function') onResolved();
    } catch {
      // Silently ignore lookup errors and keep fallback efforts
    }
  }, 260);
}

function renderProfileForm(draft) {
  const snap = state.snapshot;
  const knownProviders = getKnownProviders(snap);
  const allModels = state.modelResults?.models || snap?.models || [];

  const modelDatalist = el('datalist', { id: 'prof-model-list' });
  const populateModelSuggestions = (provFilter) => {
    modelDatalist.replaceChildren();
    const provLower = (provFilter || '').trim().toLowerCase();
    const matching = provLower
      ? allModels.filter(m => (m.providerID || '').toLowerCase() === provLower)
      : allModels;
    for (const m of matching.slice(0, 100)) {
      modelDatalist.appendChild(el('option', { value: m.id, label: m.name || m.id }));
    }
  };
  populateModelSuggestions(draft.provider);

  const effortSelect = el('select', {
    id: 'prof-effort',
    name: 'effort',
    class: 'select',
    'aria-describedby': 'prof-effort-hint',
    onChange: e => { draft.effort = e.target.value; }
  });
  const effortHint = el('span', { id: 'prof-effort-hint', class: 'field-hint' });

  const syncEffortOptions = ({ fetchIfMissing = false } = {}) => {
    const current = draft.effort || 'default';
    const { options, hint } = buildEffortOptions(snap, draft.provider, draft.model, current);
    effortSelect.replaceChildren();
    for (const opt of options) {
      effortSelect.appendChild(el('option', { value: opt.value, text: opt.label }));
    }
    effortSelect.value = current;
    effortHint.textContent = hint;
    if (fetchIfMissing) {
      scheduleModelMetaLookup(draft.provider, draft.model, () => {
        if (effortSelect.isConnected) {
          syncEffortOptions({ fetchIfMissing: false });
        }
      });
    }
  };
  syncEffortOptions({ fetchIfMissing: true });

  const providerDatalist = el(
    'datalist',
    { id: 'prof-provider-list' },
    knownProviders.map(p => el('option', { value: p }))
  );

  const headingText = draft.isEdit
    ? `Edit Profile @${draft.originalName || draft.name}`
    : 'Save Workhorse Profile';

  const form = el(
    'form',
    {
      class: 'card form-card',
      id: 'profile-editor-form',
      novalidate: 'true',
      onSubmit: (e) => {
        e.preventDefault();
        handleSaveProfile({
          name: draft.name,
          provider: draft.provider,
          model: draft.model,
          effort: draft.effort,
          description: draft.description,
          setActive: draft.setActive,
          renameFrom: draft.isEdit ? draft.originalName : undefined
        });
      }
    },
    [
      el('div', { class: 'card-row' }, [
        el('strong', { text: headingText }),
        el('button', {
          type: 'button',
          class: 'btn btn-sm',
          text: 'Cancel',
          onClick: () => {
            state.editingProfile = null;
            state.quickSaveTarget = null;
            state.formError = null;
            render();
          }
        })
      ]),
      state.formError
        ? el('div', { class: 'form-error', role: 'alert', text: state.formError })
        : null,
      el('div', { class: 'form-grid' }, [
        el('div', { class: 'field' }, [
          el('label', { for: 'prof-alias', text: 'Alias (without @) *' }),
          el('input', {
            id: 'prof-alias',
            name: 'alias',
            class: 'input',
            placeholder: 'e.g. copilot, fast, coder, deep',
            value: draft.name || '',
            required: 'true',
            autocorrect: 'off',
            autocapitalize: 'none',
            spellcheck: 'false',
            'aria-describedby': 'prof-alias-hint',
            onInput: e => {
              draft.name = e.target.value;
              if (state.formError) {
                state.formError = null;
                document.querySelector('.form-error')?.remove();
              }
            }
          }),
          el('span', {
            id: 'prof-alias-hint',
            class: 'field-hint',
            text: draft.isEdit
              ? 'Change alias to rename this profile.'
              : 'Lowercase letters, numbers, - or _'
          })
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'prof-provider', text: 'Provider ID *' }),
          el('input', {
            id: 'prof-provider',
            name: 'provider',
            class: 'input',
            list: 'prof-provider-list',
            placeholder: 'e.g. opencode, github-copilot, ollama',
            value: draft.provider || '',
            required: 'true',
            autocorrect: 'off',
            autocapitalize: 'none',
            spellcheck: 'false',
            onInput: e => {
              draft.provider = e.target.value;
              populateModelSuggestions(draft.provider);
              syncEffortOptions({ fetchIfMissing: true });
            }
          }),
          providerDatalist
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'prof-model', text: 'Model ID *' }),
          el('input', {
            id: 'prof-model',
            name: 'model',
            class: 'input',
            list: 'prof-model-list',
            placeholder: 'e.g. deepseek-v4.1-flash-free',
            value: draft.model || '',
            required: 'true',
            autocorrect: 'off',
            autocapitalize: 'none',
            spellcheck: 'false',
            onInput: e => {
              draft.model = e.target.value;
              syncEffortOptions({ fetchIfMissing: true });
            }
          }),
          modelDatalist
        ]),
        el('div', { class: 'field' }, [
          el('label', { for: 'prof-effort', text: 'Reasoning Effort' }),
          effortSelect,
          effortHint
        ])
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 'prof-desc', text: 'Description (optional)' }),
        el('input', {
          id: 'prof-desc',
          name: 'description',
          class: 'input',
          placeholder: 'When should this workhorse be used?',
          value: draft.description || '',
          onInput: e => { draft.description = e.target.value; }
        })
      ]),
      el('div', { class: 'card-row' }, [
        el('label', { class: 'checkbox-row', for: 'prof-active' }, [
          el('input', {
            id: 'prof-active',
            type: 'checkbox',
            checked: Boolean(draft.setActive),
            onChange: e => { draft.setActive = e.target.checked; }
          }),
          'Set as active default workhorse'
        ]),
        el('button', {
          type: 'submit',
          class: 'btn btn-primary',
          disabled: state.savingProfile,
          text: state.savingProfile ? 'Saving...' : (draft.isEdit ? 'Save Changes' : 'Save Profile')
        })
      ])
    ]
  );

  return form;
}

function renderProfilesTab(snap) {
  const profiles = snap?.config?.profiles || {};
  const activeName = snap?.config?.activeProfile;
  const caps = app.getHostCapabilities();
  const canAttach = Boolean(caps?.updateModelContext || caps?.message);

  const container = el('div', { class: 'stack' });

  container.appendChild(
    el('div', { class: 'card-row' }, [
      el('span', { class: 'desc-text', text: 'Use @alias in chat (e.g. "delegate with @copilot") or rely on the active default.' }),
      el('button', {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        text: '+ New Profile',
        onClick: () => {
          state.formError = null;
          state.confirmDeleteName = null;
          state.editingProfile = {
            isEdit: false,
            name: '',
            provider: 'opencode',
            model: '',
            effort: 'default',
            description: '',
            setActive: false
          };
          state.pendingFormFocus = true;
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
    const isConfirmingDelete = state.confirmDeleteName === name;
    const modelMeta = getKnownModelEntry(p.provider, p.model);

    const card = el('div', { class: `card ${isActive ? 'card-active' : ''}` }, [
      el('div', { class: 'card-row' }, [
        el('span', { class: 'alias-name', text: `@${name}` }),
        el('div', { class: 'controls-row' }, [
          isActive ? el('span', { class: 'pill pill-info', text: 'Active Default' }) : null,
          modelMeta?.contextLimit
            ? el('span', { class: 'pill', text: formatContextLimit(modelMeta.contextLimit) })
            : null,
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
              'aria-label': `Set @${name} as active default`,
              text: 'Set Active',
              onClick: () => handleSetActive(name)
            })
          : null,
        canAttach
          ? el('button', {
              type: 'button',
              class: 'btn btn-sm',
              'aria-label': `Use @${name} in chat`,
              text: 'Use in Chat',
              onClick: () => handleAttachProfileToChat(name)
            })
          : null,
        el('button', {
          type: 'button',
          class: 'btn btn-sm',
          'aria-label': `Edit profile @${name}`,
          text: 'Edit',
          onClick: () => {
            state.formError = null;
            state.confirmDeleteName = null;
            state.editingProfile = {
              isEdit: true,
              originalName: name,
              name,
              provider: p.provider,
              model: p.model,
              effort: p.effort || 'default',
              description: p.description || '',
              setActive: isActive
            };
            state.pendingFormFocus = true;
            render();
          }
        }),
        entries.length > 1
          ? (isConfirmingDelete
              ? el('div', { class: 'controls-row' }, [
                  el('button', {
                    type: 'button',
                    class: 'btn btn-danger btn-sm',
                    'aria-label': `Confirm deleting profile @${name}`,
                    text: 'Confirm Delete',
                    onClick: () => handleDeleteProfile(name)
                  }),
                  el('button', {
                    type: 'button',
                    class: 'btn btn-sm',
                    text: 'Cancel',
                    onClick: () => {
                      state.confirmDeleteName = null;
                      render();
                    }
                  })
                ])
              : el('button', {
                  type: 'button',
                  class: 'btn btn-danger btn-sm',
                  'aria-label': `Delete profile @${name}`,
                  text: 'Delete',
                  onClick: () => {
                    state.confirmDeleteName = name;
                    render();
                  }
                }))
          : null
      ])
    ]);
    grid.appendChild(card);
  }

  container.appendChild(grid);
  return container;
}

function findMatchingProfile(snap, providerID, modelID) {
  const profiles = snap?.config?.profiles || {};
  const provLower = (providerID || '').toLowerCase();
  const modelLower = (modelID || '').toLowerCase();
  for (const [name, p] of Object.entries(profiles)) {
    if ((p.provider || '').toLowerCase() === provLower && (p.model || '').toLowerCase() === modelLower) {
      return name;
    }
  }
  return null;
}

function buildModelsResultsNodes(snap) {
  const sourceModels = state.modelResults ? state.modelResults.models : (snap?.models || []);
  const sourceTotalAvailable = state.modelResults
    ? state.modelResults.totalModelsAvailable
    : (snap?.totalModelsAvailable || sourceModels.length);
  const totalCatalog = getTotalCatalogCount(snap);
  const activeName = snap?.config?.activeProfile;
  const profiles = snap?.config?.profiles || {};
  const q = state.filterQuery.trim().toLowerCase();

  const filtered = sourceModels.filter(m => {
    if (state.filterProvider && m.providerID !== state.filterProvider) return false;
    if (state.filterFreeOnly && !m.isFree) return false;
    if (q) {
      const hay = `${m.providerID} ${m.id} ${m.name || ''}`.toLowerCase();
      return hay.includes(q);
    }
    return true;
  });

  if (filtered.length === 0) {
    if (state.modelsLoading) {
      return el('div', { class: 'empty-state', text: `Searching all ${totalCatalog} models...` });
    }
    const hasFilters = Boolean(q || state.filterProvider || state.filterFreeOnly);
    return el('div', { class: 'empty-state' }, [
      el('div', {
        text: totalCatalog === 0
          ? 'No models loaded from OpenCode yet.'
          : 'No models match your current filter.'
      }),
      el('div', { style: 'margin-top:8px;' }, [
        hasFilters
          ? el('button', {
              type: 'button',
              class: 'btn btn-sm',
              text: 'Clear Filters',
              onClick: () => {
                if (modelSearchTimer) {
                  clearTimeout(modelSearchTimer);
                  modelSearchTimer = null;
                }
                state.modelQuerySeq += 1;
                state.filterQuery = '';
                state.filterProvider = '';
                state.filterFreeOnly = false;
                state.modelResults = null;
                state.modelsLoading = false;
                render();
              }
            })
          : el('button', {
              type: 'button',
              class: 'btn btn-sm',
              text: 'Refresh Models',
              onClick: () => refreshBootstrap()
            })
      ])
    ]);
  }

  const wrapper = el('div', { class: 'stack' });
  const list = el('div', { class: 'model-list' });
  const displaySlice = filtered.slice(0, 80);

  for (const m of displaySlice) {
    const suggestedAlias = m.id
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()
      .slice(0, 20) || 'workhorse';

    const matchedProfileName = findMatchingProfile(snap, m.providerID, m.id);
    const isAlreadyActive = matchedProfileName && matchedProfileName === activeName;

    const openQuickSave = (setActive) => {
      state.formError = null;
      state.quickSaveTarget = {
        isEdit: false,
        name: suggestedAlias,
        provider: m.providerID,
        model: m.id,
        effort: 'default',
        description: `${m.providerID} — ${m.name || m.id}`,
        setActive
      };
      state.pendingFormFocus = true;
      render();
    };

    const handleUseNow = () => {
      if (matchedProfileName) {
        if (!isAlreadyActive) {
          handleSetActive(matchedProfileName);
        }
        return;
      }
      // Never silently overwrite an existing profile with a different model
      if (profiles[suggestedAlias]) {
        openQuickSave(true);
        setToast(`Alias @${suggestedAlias} already exists — pick an alias to activate this model.`);
        return;
      }
      handleSaveProfile({
        name: suggestedAlias,
        provider: m.providerID,
        model: m.id,
        effort: 'default',
        description: `${m.providerID} — ${m.name || m.id}`,
        setActive: true
      });
    };

    list.appendChild(
      el('div', { class: 'model-item' }, [
        el('div', { style: 'min-width:0;' }, [
          el('div', { class: 'controls-row' }, [
            el('strong', { text: m.name || m.id }),
            el('span', { class: `pill ${m.isFree ? 'pill-free' : 'pill-paid'}`, text: m.isFree ? 'Free' : 'Paid' }),
            m.contextLimit ? el('span', { class: 'pill', text: formatContextLimit(m.contextLimit) }) : null,
            Array.isArray(m.variants) && m.variants.length > 0
              ? el('span', {
                  class: 'pill',
                  title: `Supported efforts: ${m.variants.join(', ')}`,
                  text: m.variants.length <= 3 ? m.variants.join(' / ') : `${m.variants.length} efforts`
                })
              : null,
            matchedProfileName
              ? el('span', {
                  class: `pill ${isAlreadyActive ? 'pill-info' : ''}`,
                  text: isAlreadyActive ? `@${matchedProfileName} (Active)` : `@${matchedProfileName}`
                })
              : null
          ]),
          el('div', { class: 'model-spec', text: `${m.providerID} / ${m.id}` })
        ]),
        el('div', { class: 'controls-row' }, [
          el('button', {
            type: 'button',
            class: 'btn btn-sm',
            text: '+ Save Profile',
            onClick: () => openQuickSave(false)
          }),
          isAlreadyActive
            ? el('span', { class: 'pill pill-info', text: 'Active' })
            : el('button', {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                text: matchedProfileName ? `Activate @${matchedProfileName}` : 'Use Now',
                onClick: handleUseNow
              })
        ])
      ])
    );
  }

  wrapper.appendChild(list);

  const notes = [];
  if (state.modelsLoading) {
    notes.push(`Searching all ${totalCatalog} models...`);
  }
  if (filtered.length > displaySlice.length) {
    notes.push(`Showing ${displaySlice.length} of ${filtered.length} matching models — refine search to narrow down.`);
  }
  if (sourceTotalAvailable > sourceModels.length) {
    notes.push(`Showing from ${sourceModels.length} of ${sourceTotalAvailable} matching models — search or filter by provider to browse all.`);
  } else if (!state.modelResults && totalCatalog > sourceModels.length) {
    notes.push(`Loaded ${sourceModels.length} of ${totalCatalog} total models — search or pick a provider chip to browse all.`);
  }
  if (notes.length > 0) {
    wrapper.appendChild(el('div', { class: 'desc-text', text: notes.join(' ') }));
  }

  return wrapper;
}

function renderModelsTab(snap) {
  const container = el('div', { class: 'stack' });

  if (!snap?.status?.running) {
    const starting = state.daemonBusy === 'start';
    container.appendChild(
      el('div', { class: 'empty-state' }, [
        el('div', { text: 'OpenCode daemon is currently offline.' }),
        el('div', { style: 'margin-top:8px;' }, [
          el('button', {
            type: 'button',
            class: 'btn btn-primary',
            disabled: Boolean(state.daemonBusy),
            text: starting ? 'Starting Daemon & Loading Models...' : 'Start Daemon & Load Models',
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

  // Derive provider chips from the full provider summary so smaller providers are always visible
  const activeProviders = getScopedProviders(snap);
  const totalCatalog = getTotalCatalogCount(snap);

  const resultsRegion = el('div', { id: 'models-results-region' });
  const updateResultsOnly = () => {
    resultsRegion.replaceChildren(buildModelsResultsNodes(snap));
  };

  // Search & Free filter row wrapped in semantic <search>
  const searchRow = el('search', { class: 'controls-row' }, [
    el('input', {
      type: 'search',
      class: 'input input-grow',
      'aria-label': 'Search models',
      placeholder: 'Search all models or providers (e.g. copilot, auto, deepseek)...',
      value: state.filterQuery,
      autocorrect: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      onInput: e => {
        state.filterQuery = e.target.value;
        updateResultsOnly();
        scheduleServerModelSearch(updateResultsOnly);
      }
    }),
    el('label', { class: 'checkbox-row', for: 'models-free-only' }, [
      el('input', {
        id: 'models-free-only',
        type: 'checkbox',
        checked: state.filterFreeOnly,
        onChange: e => {
          state.filterFreeOnly = e.target.checked;
          fetchModelsFromServer({ updateResultsOnlyFn: updateResultsOnly });
        }
      }),
      'Free only'
    ])
  ]);
  container.appendChild(searchRow);

  // Provider chips
  if (activeProviders.length > 0) {
    const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by provider' }, [
      el('button', {
        type: 'button',
        class: 'chip',
        'aria-pressed': state.filterProvider === '' ? 'true' : 'false',
        text: `All (${totalCatalog})`,
        onClick: () => {
          state.filterProvider = '';
          fetchModelsFromServer();
        }
      }),
      ...activeProviders.map(p =>
        el('button', {
          type: 'button',
          class: 'chip',
          'aria-pressed': state.filterProvider === p.id ? 'true' : 'false',
          text: `${p.id} (${p.modelCount || 0})`,
          onClick: () => {
            state.filterProvider = state.filterProvider === p.id ? '' : p.id;
            fetchModelsFromServer();
          }
        })
      )
    ]);
    container.appendChild(chips);
  }

  updateResultsOnly();
  container.appendChild(resultsRegion);
  return container;
}

function renderPreferencesTab(snap) {
  const prefs = snap?.config?.preferences || {
    preferFree: true,
    connectedProvidersOnly: true,
    providerPriority: ['opencode', 'github-copilot', 'ollama', 'openrouter']
  };
  const priority = [...(prefs.providerPriority || [])];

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

  const addInput = el('input', {
    id: 'pref-add-provider',
    class: 'input input-grow',
    'aria-label': 'Add provider ID to priority order',
    placeholder: 'Add provider ID (e.g. github-copilot, nvidia)...',
    autocorrect: 'off',
    autocapitalize: 'none',
    spellcheck: 'false'
  });

  const addProviderForm = el(
    'form',
    {
      class: 'controls-row',
      onSubmit: (e) => {
        e.preventDefault();
        const clean = addInput.value.trim().toLowerCase();
        if (!clean) return;
        if (priority.includes(clean)) {
          setToast(`Provider "${clean}" is already in the priority list.`, true);
          return;
        }
        priority.push(clean);
        addInput.value = '';
        handleUpdatePreferences({ providerPriority: priority });
      }
    },
    [
      addInput,
      el('button', {
        type: 'submit',
        class: 'btn btn-primary btn-sm',
        text: 'Add'
      })
    ]
  );

  return el('div', { class: 'stack' }, [
    el('div', { class: 'card' }, [
      el('strong', { text: 'Smart Model Resolution Rules' }),
      el('div', { class: 'desc-text', text: 'When you ask for a model by name without a provider (e.g. "deepseek flash"), OpenCode Bridge uses these rules to pick the right provider automatically.' }),
      el('label', { class: 'checkbox-row', for: 'pref-prefer-free' }, [
        el('input', {
          id: 'pref-prefer-free',
          type: 'checkbox',
          checked: prefs.preferFree,
          onChange: e => handleUpdatePreferences({ preferFree: e.target.checked })
        }),
        'Prefer free-tier models when both free and paid versions exist'
      ]),
      el('label', { class: 'checkbox-row', for: 'pref-connected-only' }, [
        el('input', {
          id: 'pref-connected-only',
          type: 'checkbox',
          checked: prefs.connectedProvidersOnly,
          onChange: e => handleUpdatePreferences({ connectedProvidersOnly: e.target.checked })
        }),
        'Restrict smart resolution & model explorer to connected/authenticated providers'
      ])
    ]),
    el('div', { class: 'card' }, [
      el('strong', { text: 'Provider Priority Order (Highest First)' }),
      priority.length === 0
        ? el('div', { class: 'desc-text', text: 'No provider priorities configured.' })
        : el('div', { class: 'priority-list' }, priority.map((prov, idx) =>
            el('div', { class: 'priority-item' }, [
              el('span', { class: 'alias-name', text: `${idx + 1}. ${prov}` }),
              el('div', { class: 'controls-row' }, [
                el('button', {
                  type: 'button',
                  class: 'btn btn-sm',
                  'aria-label': `Move ${prov} up`,
                  text: '↑',
                  disabled: idx === 0,
                  onClick: () => move(idx, -1)
                }),
                el('button', {
                  type: 'button',
                  class: 'btn btn-sm',
                  'aria-label': `Move ${prov} down`,
                  text: '↓',
                  disabled: idx === priority.length - 1,
                  onClick: () => move(idx, 1)
                }),
                el('button', {
                  type: 'button',
                  class: 'btn btn-danger btn-sm',
                  'aria-label': `Remove ${prov} from priority order`,
                  text: '×',
                  onClick: () => remove(idx)
                })
              ])
            ])
          )),
      addProviderForm
    ]),
    el('div', { class: 'desc-text', text: `Shared config file: ${snap?.configPath || '~/.opencode-bridge/profiles.json'}` })
  ]);
}

function renderSessionsTab(snap) {
  const sessions = snap?.sessions || [];
  const caps = app.getHostCapabilities();
  const canAttach = Boolean(caps?.updateModelContext);

  if (!snap?.status?.running) {
    return el('div', { class: 'empty-state', text: 'Start the OpenCode daemon to view recent sessions.' });
  }

  if (sessions.length === 0) {
    return el('div', { class: 'empty-state', text: 'No recent OpenCode sessions found.' });
  }

  return el('div', { class: 'stack' }, sessions.map(s =>
    el('div', { class: 'card' }, [
      el('div', { class: 'card-row' }, [
        el('strong', { text: s.title || 'Untitled session' }),
        el('div', { class: 'controls-row' }, [
          el('button', {
            type: 'button',
            class: 'btn btn-sm',
            'aria-label': `Copy session ID ${s.id}`,
            text: 'Copy ID',
            onClick: () => copyText(s.id, `Copied session ID ${s.id.slice(0, 14)}...`)
          }),
          canAttach
            ? el('button', {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                text: 'Continue in Chat',
                onClick: async () => {
                  try {
                    await app.updateModelContext({
                      content: [{
                        type: 'text',
                        text: `Continue OpenCode subagent session_id: "${s.id}"`,
                        _meta: { 'com.google.antigravity/ui': { label: `Session ${s.id.slice(0, 12)}` } }
                      }]
                    });
                    setToast(`Attached session ${s.id.slice(0, 14)}... to your next message.`);
                  } catch (err) {
                    setToast(err.message, true);
                  }
                }
              })
            : null
        ])
      ]),
      el('div', { class: 'model-spec', text: s.id }),
      s.directory ? el('div', { class: 'desc-text', text: s.directory }) : null
    ])
  ));
}

function render() {
  mainRegion.replaceChildren();

  const snap = state.snapshot;
  mainRegion.appendChild(renderHeader(snap));

  const tabs = [
    { id: 'profiles', label: `Profiles (${Object.keys(snap?.config?.profiles || {}).length})` },
    { id: 'models', label: `Models (${getTotalCatalogCount(snap)})` },
    { id: 'preferences', label: 'Preferences' },
    { id: 'sessions', label: `Sessions (${snap?.sessions?.length || 0})` }
  ];

  const tabNav = el(
    'nav',
    { class: 'tabs', role: 'tablist', 'aria-label': 'OpenCode Studio sections' },
    tabs.map((t, idx) =>
      el('button', {
        id: `tab-${t.id}`,
        type: 'button',
        role: 'tab',
        class: 'tab-btn',
        'aria-selected': state.tab === t.id ? 'true' : 'false',
        'aria-controls': 'studio-tabpanel',
        tabindex: state.tab === t.id ? '0' : '-1',
        text: t.label,
        onClick: () => {
          state.tab = t.id;
          state.confirmDeleteName = null;
          render();
        },
        onKeydown: (e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
            state.tab = tabs[nextIdx].id;
            state.confirmDeleteName = null;
            render();
            document.getElementById(`tab-${state.tab}`)?.focus();
          }
        }
      })
    )
  );
  mainRegion.appendChild(tabNav);

  const panel = el('main', {
    id: 'studio-tabpanel',
    role: 'tabpanel',
    'aria-labelledby': `tab-${state.tab}`
  });

  if (state.loading && !snap) {
    panel.appendChild(el('div', { class: 'empty-state', text: 'Loading OpenCode Workhorse Studio...' }));
  } else if (state.tab === 'profiles') {
    panel.appendChild(renderProfilesTab(snap));
  } else if (state.tab === 'models') {
    panel.appendChild(renderModelsTab(snap));
  } else if (state.tab === 'preferences') {
    panel.appendChild(renderPreferencesTab(snap));
  } else if (state.tab === 'sessions') {
    panel.appendChild(renderSessionsTab(snap));
  }

  mainRegion.appendChild(panel);

  if (state.pendingFormFocus) {
    state.pendingFormFocus = false;
    const formEl = document.getElementById('profile-editor-form');
    if (formEl) {
      formEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      document.getElementById('prof-alias')?.focus();
    }
  }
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
