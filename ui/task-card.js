import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'OpenCode Subagent Result', version: '2.0.0' }, {});
const root = document.getElementById('root');

const state = {
  loading: true,
  inputArgs: null,
  data: null,
  toast: null
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else node.setAttribute(k, String(v));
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

function setToast(msg) {
  state.toast = msg;
  render();
  setTimeout(() => {
    if (state.toast === msg) {
      state.toast = null;
      render();
    }
  }, 3500);
}

async function handleContinueSession(sessionID) {
  const caps = app.getHostCapabilities();
  if (caps?.updateModelContext) {
    try {
      await app.updateModelContext({
        content: [
          {
            type: 'text',
            text: `Continue OpenCode subagent session_id: "${sessionID}"`,
            _meta: {
              'com.google.antigravity/ui': { label: `Continue ${sessionID.slice(0, 12)}` }
            }
          }
        ]
      });
      setToast('Session attached to your next message.');
    } catch (err) {
      setToast(`Failed to attach session: ${err.message}`);
    }
  }
}

async function handlePickCandidate(candidate) {
  const caps = app.getHostCapabilities();
  if (caps?.sendMessage) {
    try {
      await app.sendMessage({
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Use ${candidate.provider}/${candidate.model} for that OpenCode task.`
          }
        ]
      });
    } catch (err) {
      setToast(`Failed to send choice: ${err.message}`);
    }
  }
}

function render() {
  root.replaceChildren();
  const shell = el('div', { class: 'app-shell' });

  if (state.toast) {
    shell.appendChild(el('div', { class: 'toast', role: 'status', 'aria-live': 'polite', text: state.toast }));
  }

  if (state.loading && !state.data) {
    const targetLabel = state.inputArgs?.profile
      ? `@${state.inputArgs.profile.replace(/^@/, '')}`
      : (state.inputArgs?.model || 'active default workhorse');
    shell.appendChild(
      el('div', { class: 'card' }, [
        el('div', { class: 'card-row' }, [
          el('strong', { text: 'OpenCode Subagent Running...' }),
          el('span', { class: 'pill pill-info', text: targetLabel })
        ]),
        state.inputArgs?.prompt
          ? el('div', { class: 'desc-text', text: state.inputArgs.prompt.slice(0, 180) })
          : null
      ])
    );
    root.appendChild(shell);
    return;
  }

  const data = state.data;
  if (!data) {
    shell.appendChild(el('div', { class: 'empty-state', text: 'Waiting for subagent result...' }));
    root.appendChild(shell);
    return;
  }

  // Disambiguation view
  if (data.status === 'ambiguous' && Array.isArray(data.candidates)) {
    const caps = app.getHostCapabilities();
    shell.appendChild(
      el('div', { class: 'card' }, [
        el('strong', { text: `Multiple providers match "${data.query}"` }),
        el('div', { class: 'desc-text', text: 'Select the provider/model you want to run:' }),
        ...data.candidates.map(c =>
          el('div', { class: 'model-item' }, [
            el('div', {}, [
              el('div', { class: 'controls-row' }, [
                el('strong', { text: c.name || c.model }),
                el('span', { class: `pill ${c.isFree ? 'pill-free' : 'pill-paid'}`, text: c.isFree ? 'Free' : 'Paid' })
              ]),
              el('div', { class: 'model-spec', text: `${c.provider} / ${c.model}` })
            ]),
            caps?.sendMessage
              ? el('button', {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  text: 'Run This',
                  onClick: () => handlePickCandidate(c)
                })
              : null
          ])
        )
      ])
    );
    root.appendChild(shell);
    return;
  }

  // Completed subagent card
  const model = data.model || {};
  const tokens = data.tokens || {};
  const cost = Number(data.cost || 0);
  const caps = app.getHostCapabilities();

  shell.appendChild(
    el('div', { class: 'card' }, [
      el('div', { class: 'card-row' }, [
        el('div', { class: 'controls-row' }, [
          data.profileName
            ? el('span', { class: 'pill pill-info', text: `@${data.profileName}` })
            : null,
          el('span', { class: 'alias-name', text: `${model.providerID || ''}/${model.modelID || ''}` }),
          el('span', { class: 'pill', text: `effort: ${model.effort || 'default'}` })
        ]),
        el('div', { class: 'controls-row' }, [
          el('span', {
            class: `pill ${cost === 0 ? 'pill-free' : 'pill-paid'}`,
            text: cost === 0 ? '$0.0000 Free' : `$${cost.toFixed(4)}`
          }),
          data.sessionID && caps?.updateModelContext
            ? el('button', {
                type: 'button',
                class: 'btn btn-sm',
                text: 'Continue Session',
                onClick: () => handleContinueSession(data.sessionID)
              })
            : null
        ])
      ]),
      el('div', { class: 'controls-row' }, [
        tokens.input ? el('span', { class: 'pill', text: `In: ${tokens.input}` }) : null,
        tokens.output ? el('span', { class: 'pill', text: `Out: ${tokens.output}` }) : null,
        tokens.reasoning ? el('span', { class: 'pill', text: `Reason: ${tokens.reasoning}` }) : null,
        data.sessionID ? el('span', { class: 'model-spec', text: `Session: ${data.sessionID}` }) : null
      ])
    ])
  );

  // Main response output
  shell.appendChild(
    el('div', { class: 'output-box', text: data.responseText || 'No textual output returned.' })
  );

  // Collapsible Reasoning
  if (data.reasoningText && data.reasoningText.trim()) {
    shell.appendChild(
      el('details', { class: 'disclosure' }, [
        el('summary', { text: `Reasoning Process (${data.reasoningText.length} chars)` }),
        el('div', { class: 'disclosure-body' }, [
          el('pre', { class: 'pre-box', text: data.reasoningText.trim() })
        ])
      ])
    );
  }

  // Collapsible Tool Calls
  if (Array.isArray(data.toolCalls) && data.toolCalls.length > 0) {
    shell.appendChild(
      el('details', { class: 'disclosure' }, [
        el('summary', { text: `Tool Invocations (${data.toolCalls.length})` }),
        el('div', { class: 'disclosure-body' }, [
          el('pre', { class: 'pre-box', text: JSON.stringify(data.toolCalls, null, 2) })
        ])
      ])
    );
  }

  root.appendChild(shell);
}

app.ontoolinput = ({ arguments: args }) => {
  state.inputArgs = args || {};
  state.loading = true;
  render();
};

app.ontoolresult = (result) => {
  state.loading = false;
  if (result?.structuredContent) {
    state.data = result.structuredContent;
  } else {
    state.data = {
      status: 'completed',
      responseText: result?.content?.[0]?.text || ''
    };
  }
  render();
};

app.onhostcontextchanged = (ctx) => {
  applyThemeFromContext(ctx);
};

render();

(async () => {
  try {
    await app.connect();
    applyThemeFromContext(app.getHostContext());
  } catch (err) {
    state.loading = false;
    setToast(`UI bridge error: ${err.message}`);
  }
})();
