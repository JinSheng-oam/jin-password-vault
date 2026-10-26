export const getSecureValue = (key) => {
  try {
    return window.services.getSecureSetting(key) || ''
  } catch (error) {
    return ''
  }
}

export const getAutoLockValue = () => {
  try {
    return window.services.getAutoLockMinutes()
  } catch (error) {
    return 5
  }
}

export const AI_PRESETS = [
  {
    key: 'openai',
    name: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    apiMode: 'responses',
    model: 'gpt-5',
    models: ['gpt-5', 'gpt-4o', 'gpt-4o-mini', 'o1', 'o3-mini']
  },
  {
    key: 'deepseek',
    name: 'DeepSeek 深度求索',
    baseUrl: 'https://api.deepseek.com/v1',
    apiMode: 'chat_completions',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  {
    key: 'moonshot',
    name: 'Moonshot (Kimi)',
    baseUrl: 'https://api.moonshot.cn/v1',
    apiMode: 'chat_completions',
    model: 'moonshot-v1-8k',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k']
  },
  {
    key: 'qwen',
    name: '通义千问 (Qwen)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiMode: 'chat_completions',
    model: 'qwen-plus',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max']
  },
  {
    key: 'ollama',
    name: 'Ollama 本地私有',
    baseUrl: 'http://localhost:11434/v1',
    apiMode: 'chat_completions',
    model: 'qwen2.5',
    models: ['qwen2.5', 'llama3.2', 'deepseek-r1']
  },
  {
    key: 'cli_agy',
    name: 'Antigravity CLI (本地 agy)',
    baseUrl: 'cli://agy',
    apiMode: 'cli_agy',
    model: 'gemini-3.8-flash-high',
    models: [
      'gemini-3.8-flash-high',
      'gemini-3.8-flash-medium',
      'gemini-3.8-flash-low',
      'claude-sonnet-4-6',
      'claude-opus-4-6-thinking',
      'gpt-oss-120b-medium'
    ],
    isCli: true
  },
  {
    key: 'cli_codex',
    name: 'Codex CLI (本地 codex)',
    baseUrl: 'cli://codex',
    apiMode: 'cli_codex',
    model: '',
    models: [],
    isCli: true
  },
  {
    key: 'custom',
    name: '自定义服务商',
    baseUrl: '',
    apiMode: 'chat_completions',
    model: '',
    models: []
  }
]
