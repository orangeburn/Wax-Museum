import { ChangeEvent, FormEvent, useState } from 'react';

import { useNavigate } from 'react-router-dom';
import type { StoryGameMode } from '@wax-museum/shared';
import { roomRequest } from '../lib/rooms';

const inspirations: [string,string][] = [
  ['风雪山庄', '暴雪封住了山庄唯一的出口。晚餐时，桌上多了一副餐具，主人却不见了。'],
  ['午夜列车', '午夜列车停在一座废弃的车站。广播念出下一位下车人的名字，车厢里却没人认识他。'],
  ['深海潜艇', '潜艇沉入海沟，氧气即将耗尽。舱外忽然传来有规律的敲击声。']
];

const MODE_OPTIONS: Array<{ value: StoryGameMode; label: string; hint: string }> = [
  { value: 'survival', label: '生存', hint: '在限定回合内尽可能活下来，活着撑到终点的玩家都算胜利。' },
  { value: 'puzzle', label: '解谜', hint: '玩家合作破局，在限定回合内找出答案并逃出生天。' },
  { value: 'versus', label: '对抗', hint: '不设回合上限，彼此博弈，最后留下来的玩家获胜。' }
];

export function CreatePage({classic=false}:{classic?:boolean}) {
  const navigate = useNavigate();
  const [backgroundPrompt, setBackgroundPrompt] = useState('');
  const [storyGameMode, setStoryGameMode] = useState<StoryGameMode>('survival');
  const [playerCount, setPlayerCount] = useState(classic?1:3);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [roundCount, setRoundCount] = useState(8);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = backgroundPrompt.trim();
    if (!prompt || busy) {
      return;
    }
    if (!classic) {
      setBusy(true);
      setError('');
      try {
        const room = await roomRequest('',{prompt,storyGameMode,playerCount,roundCount});
        navigate('/room/'+room.id);
      } catch (e) { setError((e as Error).message); }
      finally { setBusy(false); }
      return;
    }
    navigate('/create/draft', { state: { prompt, storyGameMode, playerCount, roundCount: storyGameMode === 'versus' ? undefined : roundCount } });
  }

  return (
    <main className="museum setup">
      <button className="back" onClick={() => navigate('/')}>← 返回大厅</button>
      <form className="paper" onSubmit={handleSubmit} aria-busy={busy}>
        <div className="caption">{classic?'旧版单机 · 潜艇规则':'蜡像馆　/　新故事'}</div>
        <h1>设定你的故事。</h1>
        <fieldset disabled={busy}>
          <label htmlFor="premise">故事背景</label>
          <textarea id="premise" rows={3} value={backgroundPrompt}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setBackgroundPrompt(event.target.value)}
            placeholder="故事发生在哪里？写下一场意外，或选一个开场。"/>
          <div className="seeds">
            {inspirations.map(([name,text]) => <button key={name} type="button"
              onClick={() => setBackgroundPrompt(text)}>{name}</button>)}
          </div>
          <div className="choices" role="group" aria-label="游戏模式">
            {MODE_OPTIONS.map(option => <button type="button" key={option.value}
              aria-pressed={option.value===storyGameMode} onClick={()=>setStoryGameMode(option.value)}>
              {option.label}
            </button>)}
          </div>
          <small aria-live="polite">{MODE_OPTIONS.find(o=>o.value===storyGameMode)?.hint}</small>
            <div className="select-row">
              <label className="field-stack">
                <span className="field-label">角色数量</span>
                <select className="field-select" value={playerCount} onChange={(event) => setPlayerCount(Number(event.target.value))}>
                  {classic && <option value={1}>1 人</option>}
                  <option value={2}>2 人</option>
                  <option value={3}>3 人</option>
                  <option value={4}>4 人</option>
                  <option value={5}>5 人</option>
                  <option value={6}>6 人</option>
                </select>
              </label>
              <label className="field-stack">
                <span className="field-label">回合数</span>
                <select
                  className="field-select"
                  value={roundCount}
                  onChange={(event) => setRoundCount(Number(event.target.value))}
                  disabled={storyGameMode === 'versus'}
                >
                  {storyGameMode==='versus' ? <option value={roundCount}>不限回合</option> : <>
                  <option value={6}>6 回合 · 短局</option>
                  <option value={8}>8 回合 · 标准</option>
                  <option value={10}>10 回合 · 长局</option>
                  <option value={12}>12 回合 · 复杂</option>
                  <option value={16}>16 回合 · 超长局</option></>}
                </select>
              </label>
            </div>

        </fieldset>
        <footer>
          <small>{classic?'使用浏览器存档，沿用潜艇地图与任务。':'生成后进入房间选角，空位由 AI 扮演。生成可能需要几分钟，请保持此页打开。'}</small>
          <button type="submit" className="gold" disabled={busy || !backgroundPrompt.trim()}>
            {busy?'正在编写故事…':'生成剧本'}
          </button>
        </footer>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}
