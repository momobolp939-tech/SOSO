/**
 * Tool / Function Calling Framework
 * Allows Soso to execute tools and use their results
 */

import { config } from './config.js';
import { broadcast } from './events.js';

/** Tool registry - map of tool name to implementation */
const tools = new Map();

/** Tool schema for LLM function calling */
const toolSchemas = [];

/**
 * Register a new tool
 * @param {Object} tool - Tool definition
 * @param {string} tool.name - Unique tool name
 * @param {string} tool.description - What the tool does
 * @param {Object} tool.parameters - JSON Schema for parameters
 * @param {Function} tool.execute - Async function to run
 */
export function registerTool(tool) {
  if (tools.has(tool.name)) {
    console.warn(`[Tools] Overwriting existing tool: ${tool.name}`);
  }
  tools.set(tool.name, tool);
  toolSchemas.push({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters
    }
  });
  console.log(`[Tools] Registered: ${tool.name}`);
}

/** Get all registered tool schemas for LLM */
export function getToolSchemas() {
  return toolSchemas;
}

/** Execute a tool by name with arguments */
export async function executeTool(name, args) {
  const tool = tools.get(name);
  if (!tool) {
    throw new Error(`Tool not found: ${name}`);
  }
  
  try {
    console.log(`[Tools] Executing: ${name}`, args);
    
    // Add a timeout to the tool execution
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    
    try {
      // Wrap the tool execution in a promise that can be aborted
      const result = await Promise.race([
        tool.execute(args),
        new Promise((_, reject) => {
          controller.signal.addEventListener('abort', () => {
            reject(new Error(`Tool ${name} timed out after 20s`));
          });
        })
      ]);
      console.log(`[Tools] Completed: ${name}`);
      return { success: true, result };
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    console.error(`[Tools] Error in ${name}:`, err.message);
    return { success: false, error: err.message };
  }
}

/** Execute multiple tools in parallel */
export async function executeTools(calls) {
  return Promise.all(calls.map(async (call) => {
    const result = await executeTool(call.name, call.arguments);
    return { ...call, result };
  }));
}

/**
 * Built-in tools
 */

// Web search tool
registerTool({
  name: 'web_search',
  description: 'Search the web for current information',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search query' },
      limit: { type: 'number', description: 'Max results', default: 5 }
    },
    required: ['query']
  },
  execute: async ({ query, limit = 5 }) => {
    const { searchWeb } = await import('./research.js');
    const results = await searchWeb(query, limit);
    return { results };
  }
});

// HTTP request tool
registerTool({
  name: 'http_request',
  description: 'Make an HTTP request to any URL',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'Target URL' },
      method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'], default: 'GET' },
      headers: { type: 'object', description: 'Request headers' },
      body: { type: 'string', description: 'Request body' }
    },
    required: ['url']
  },
  execute: async ({ url, method = 'GET', headers = {}, body }) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, { method, headers, body, signal: controller.signal });
      const text = await res.text();
      return { status: res.status, body: text };
    } finally {
      clearTimeout(timeout);
    }
  }
});

// File read tool
registerTool({
  name: 'file_read',
  description: 'Read a file from the filesystem',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'File path relative to project root' }
    },
    required: ['path']
  },
  execute: async ({ path }) => {
    const fs = await import('node:fs/promises');
    const fullPath = path.startsWith('/') ? path : `${process.cwd()}/${path}`;
    const content = await fs.readFile(fullPath, 'utf-8');
    return { content };
  }
});

// File write tool
registerTool({
  name: 'file_write',
  description: 'Write content to a file',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'File path relative to project root' },
      content: { type: 'string', description: 'Content to write' }
    },
    required: ['path', 'content']
  },
  execute: async ({ path, content }) => {
    const fs = await import('node:fs/promises');
    const fullPath = path.startsWith('/') ? path : `${process.cwd()}/${path}`;
    await fs.writeFile(fullPath, content, 'utf-8');
    return { success: true, path: fullPath };
  }
});

// Code execution tool (Node.js)
registerTool({
  name: 'code_exec',
  description: 'Execute JavaScript/TypeScript code in a sandboxed environment',
  parameters: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'Code to execute' },
      timeout: { type: 'number', description: 'Timeout in ms', default: 30000 }
    },
    required: ['code']
  },
  execute: async ({ code, timeout = 30000 }) => {
    // Create a safe execution context
    const vm = await import('node:vm');
    const context = {
      console,
      fetch,
      Date,
      Math,
      JSON,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval
    };
    
    const script = new vm.Script(`(async () => { ${code} })()`);
    const result = await Promise.race([
      script.runInNewContext(context),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), timeout))
    ]);
    
    return { result };
  }
});

// Memory search tool
registerTool({
  name: 'memory_search',
  description: 'Search Soso\'s memory for relevant information',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search query' },
      limit: { type: 'number', default: 10 }
    },
    required: ['query']
  },
  execute: async ({ query, limit = 10 }) => {
    const { hybridSearch } = await import('./memory.js');
    const results = await hybridSearch(query, { limit });
    return { results };
  }
});

// Memory save tool
registerTool({
  name: 'memory_save',
  description: 'Save a fact to Soso\'s memory',
  parameters: {
    type: 'object',
    properties: {
      subject: { type: 'string' },
      predicate: { type: 'string' },
      object: { type: 'string' },
      confidence: { type: 'number', default: 0.7 }
    },
    required: ['subject', 'predicate', 'object']
  },
  execute: async ({ subject, predicate, object, confidence = 0.7 }) => {
    const { saveFacts } = await import('./memory.js');
    const ids = saveFacts([{ subject, predicate, object, confidence }]);
    return { saved: ids.length > 0, ids };
  }
});

// Crypto price tool
registerTool({
  name: 'crypto_price',
  description: 'Get current cryptocurrency prices',
  parameters: {
    type: 'object',
    properties: {
      symbols: { type: 'array', items: { type: 'string' }, description: 'Coin symbols (e.g., ["BTC", "ETH"])' }
    },
    required: ['symbols']
  },
  execute: async ({ symbols }) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      // Map common symbols to CoinGecko IDs
      const symbolToId = {
        btc: 'bitcoin',
        eth: 'ethereum',
        usdt: 'tether',
        bnb: 'binancecoin',
        sol: 'solana',
        xrp: 'ripple',
        ada: 'cardano',
        doge: 'dogecoin',
        avax: 'avalanche-2',
        dot: 'polkadot',
        matic: 'matic-network',
        link: 'chainlink',
        uni: 'uniswap',
        ltc: 'litecoin',
        bch: 'bitcoin-cash',
        atom: 'cosmos',
        near: 'near',
        ftm: 'fantom',
        algo: 'algorand',
        vet: 'vechain',
        icp: 'internet-computer',
        fil: 'filecoin',
        trx: 'tron',
        etc: 'ethereum-classic',
        xlm: 'stellar',
        hbar: 'hedera-hashgraph',
        aave: 'aave',
        grt: 'the-graph',
        sand: 'the-sandbox',
        mana: 'decentraland',
        axs: 'axie-infinity',
        sui: 'sui',
        apt: 'aptos',
        op: 'optimism',
        arb: 'arbitrum',
        ldo: 'lido-dao',
        rpl: 'rocket-pool',
        gmx: 'gmx',
        pendle: 'pendle',
        render: 'render-token',
        inj: 'injective-protocol',
        sei: 'sei-network',
        tia: 'celestia',
        jup: 'jupiter-exchange',
        wif: 'dogwifhat',
        bonk: 'bonk',
        pepe: 'pepe',
        floki: 'floki',
        wld: 'worldcoin',
        mnt: 'mantle',
        strk: 'starknet',
        blast: 'blast',
        mode: 'mode',
        linea: 'linea',
        base: 'base',
        zksync: 'zksync',
        scroll: 'scroll',
        mantle: 'mantle',
        metis: 'metis-token',
        blast: 'blast',
      };
      const ids = symbols.map(s => symbolToId[s.toLowerCase()] || s.toLowerCase()).join(',');
      const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`, { signal: controller.signal });
      const data = await res.json();
      return { prices: data };
    } finally {
      clearTimeout(timeout);
    }
  }
});

// Weather tool
registerTool({
  name: 'weather',
  description: 'Get current weather for a location',
  parameters: {
    type: 'object',
    properties: {
      location: { type: 'string', description: 'City name or coordinates' }
    },
    required: ['location']
  },
  execute: async ({ location }) => {
    // Using Open-Meteo (free, no API key)
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      // Using Open-Meteo (free, no API key)
      const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1`, { signal: controller.signal });
      const geoData = await geoRes.json();
      if (!geoData.results?.length) throw new Error('Location not found');
      
      const { latitude, longitude } = geoData.results[0];
      const weatherRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true`, { signal: controller.signal });
      const weatherData = await weatherRes.json();
      
      return { location: geoData.results[0], weather: weatherData.current_weather };
    } finally {
      clearTimeout(timeout);
    }
  }
});

// Send notification tool
registerTool({
  name: 'notify',
  description: 'Send a notification to the operator',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      body: { type: 'string' },
      kind: { type: 'string', enum: ['system', 'autonomy', 'research', 'error', 'info'], default: 'info' }
    },
    required: ['title', 'body']
  },
  execute: async ({ title, body, kind = 'info' }) => {
    broadcast('notification', { kind, title, body, ts: Date.now() });
    return { sent: true };
  }
});

/** Get list of available tool names */
export function listTools() {
  return Array.from(tools.keys());
}

/** Get tool by name */
export function getTool(name) {
  return tools.get(name);
}