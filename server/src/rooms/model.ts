import { localCompletion } from './local.js';
import { instructionFor, parseCompletion, type Model } from '@wax-museum/shared/game';
export { ask, type Model, type Script, type Ruling } from '@wax-museum/shared/game';

export const callModel: Model = async (role,input,locale) => {
  const instruction = instructionFor(role,locale);
  if (process.env.WAX_PROVIDER==='codex') {
    const result = await localCompletion(instruction+'\n游戏数据：'+JSON.stringify(input));
    return parseCompletion(result);
  }
  const { LLM_API_KEY, LLM_MODEL, LLM_BASE_URL, LLM_TIMEOUT_MS } = process.env;
  if (!LLM_API_KEY || !LLM_MODEL) throw new Error('请先在服务端配置 LLM_API_KEY 和 LLM_MODEL。');
  const base = (LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const response = await fetch(base + '/chat/completions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(Number(LLM_TIMEOUT_MS) || 90000),
    headers: {'Content-Type':'application/json', Authorization: 'Bearer ' + LLM_API_KEY},
    body: JSON.stringify({model: LLM_MODEL, messages:[
      {role:'system',content:instruction},
      {role:'user',content:JSON.stringify(input)}
    ]})
  });
  if (!response.ok) throw new Error('模型请求失败 HTTP ' + response.status);
  const data = await response.json();
  return parseCompletion(data.choices[0].message.content);
};
