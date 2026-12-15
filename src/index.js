#!/usr/bin/env node

/**
 * Model Context Protocol (MCP) Server for OpenCode Bridge v2
 *
 * Host-agnostic MCP stdio server over JSON-RPC 2.0 connecting Google Antigravity,
 * Claude Code / Claude Desktop, OpenAI Codex CLI, and any MCP client to OpenCode
 * subagents with named workhorse profiles, smart model resolution, and MCP App UIs.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const {
  DASHBOARD_APP_URI,
  TASK_CARD_APP_URI,
  UI_RESOURCES,
  TOOL_DEFINITIONS,
  executeToolDetailed
} = require('./tools');

const SERVER_NAME = 'opencode-bridge-mcp';
const SERVER_VERSION = '2.0.0';
const PROTOCOL_VERSION = '2024-11-05';

/**
 * Sends a JSON-RPC 2.0 response strictly to stdout.
 * @param {object} message
 */
function sendJsonRpc(message) {
  const json = JSON.stringify(message);
  process.stdout.write(json + '\n');
}

/**
 * Logs informational messages strictly to stderr so stdout remains pure JSON-RPC.
 * @param {string} msg
 */
function logDebug(msg) {
  process.stderr.write(`[${SERVER_NAME}] ${msg}\n`);
}

/**
 * Loads a bundled MCP App HTML document from disk (with env override for live dev).
 * @param {string} uri
 * @returns {string}
 */
function readUiResourceHtml(uri) {
  const distDir = path.resolve(__dirname, '..', 'dist', 'ui');
  let filePath = null;

  if (uri === DASHBOARD_APP_URI) {
    filePath = process.env.OPENCODE_BRIDGE_DASHBOARD_HTML || path.join(distDir, 'dashboard.html');
  } else if (uri === TASK_CARD_APP_URI) {
    filePath = process.env.OPENCODE_BRIDGE_TASK_CARD_HTML || path.join(distDir, 'task-card.html');
  }

  if (!filePath) {
    throw new Error(`Unknown UI resource URI: ${uri}`);
  }

  if (!fs.existsSync(filePath)) {
    throw new Error(
      `MCP App bundle not found at "${filePath}". Run "npm run build:ui" to generate the UI bundles.`
    );
  }

  return fs.readFileSync(filePath, 'utf8');
}

/**
 * Handles incoming JSON-RPC 2.0 requests and notifications.
 * @param {object} req
 */
async function handleRequest(req) {
  if (!req || typeof req !== 'object') {
    return;
  }

  const { id, method, params } = req;
  const isNotification = (id === undefined || id === null);

  logDebug(`Incoming RPC method: "${method}" (ID: ${id !== undefined ? id : 'notification'})`);

  try {
    switch (method) {
      case 'initialize': {
        const clientProtocol = params?.protocolVersion || PROTOCOL_VERSION;
        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: clientProtocol,
            capabilities: {
              tools: {},
              resources: {}
            },
            serverInfo: {
              name: SERVER_NAME,
              version: SERVER_VERSION
            }
          }
        });
        break;
      }

      case 'notifications/initialized': {
        logDebug('Client initialized successfully');
        break;
      }

      case 'ping': {
        if (!isNotification) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            result: {}
          });
        }
        break;
      }

      case 'tools/list': {
        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            tools: TOOL_DEFINITIONS
          }
        });
        break;
      }

      case 'tools/call': {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};

        if (!toolName) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            error: {
              code: -32602,
              message: "Missing parameter 'name' in tools/call"
            }
          });
          return;
        }

        logDebug(`Executing tool "${toolName}"`);

        try {
          const outcome = await executeToolDetailed(toolName, toolArgs);
          const resultPayload = {
            content: [
              {
                type: 'text',
                text: outcome.text
              }
            ],
            isError: false
          };

          if (outcome.structuredContent !== undefined) {
            resultPayload.structuredContent = outcome.structuredContent;
          }

          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            result: resultPayload
          });
        } catch (toolError) {
          logDebug(`Tool "${toolName}" encountered error: ${toolError.message}`);
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `Tool Execution Error [${toolName}]: ${toolError.message}`
                }
              ],
              isError: true
            }
          });
        }
        break;
      }

      case 'resources/list': {
        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            resources: UI_RESOURCES
          }
        });
        break;
      }

      case 'resources/read': {
        const uri = params?.uri;
        if (!uri) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            error: {
              code: -32602,
              message: "Missing parameter 'uri' in resources/read"
            }
          });
          return;
        }

        const resourceDef = UI_RESOURCES.find(r => r.uri === uri);
        if (!resourceDef) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            error: {
              code: -32002,
              message: `Resource not found: ${uri}`
            }
          });
          return;
        }

        const html = readUiResourceHtml(uri);
        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: resourceDef.mimeType,
                text: html,
                _meta: resourceDef._meta
              }
            ]
          }
        });
        break;
      }

      default: {
        if (!isNotification) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            error: {
              code: -32601,
              message: `Method not found: ${method}`
            }
          });
        }
        break;
      }
    }
  } catch (err) {
    logDebug(`Internal error handling method "${method}": ${err.message}`);
    if (!isNotification) {
      sendJsonRpc({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: `Internal error: ${err.message}`
        }
      });
    }
  }
}

/**
 * Initializes the stdio JSON-RPC loop.
 */
function main() {
  // Support CLI setup shortcut: `opencode-bridge-mcp setup ...`
  if (process.argv[2] === 'setup' || process.argv[2] === 'install') {
    const { runCliInstaller } = require('./cli-install');
    runCliInstaller(process.argv.slice(3)).then(
      () => process.exit(0),
      (err) => {
        console.error(err.message || err);
        process.exit(1);
      }
    );
    return;
  }

  logDebug(`Starting ${SERVER_NAME} v${SERVER_VERSION}...`);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false
  });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    try {
      const parsed = JSON.parse(trimmed);
      handleRequest(parsed);
    } catch {
      logDebug(`Failed to parse incoming line as JSON: ${trimmed.slice(0, 100)}`);
      sendJsonRpc({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: 'Parse error: incoming message is not valid JSON'
        }
      });
    }
  });

  rl.on('close', () => {
    logDebug('Standard input closed. Exiting process.');
    process.exit(0);
  });

  process.on('SIGINT', () => {
    logDebug('Received SIGINT. Exiting.');
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    logDebug('Received SIGTERM. Exiting.');
    process.exit(0);
  });
}

if (require.main === module) {
  main();
}

module.exports = {
  SERVER_NAME,
  SERVER_VERSION,
  handleRequest,
  readUiResourceHtml
};
