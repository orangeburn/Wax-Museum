import {t} from '../lib/i18n';
import { ChangeEvent, FormEvent, useState, useEffect } from 'react';

import { useNavigate } from 'react-router-dom';
import { minutesPerRound, type StoryGameMode } from '@wax-museum/shared';
import {soloGame} from '../lib/solo';
import {hasClientLlmApiKey} from '../lib/llm-settings';
import { roomRequest } from '../lib/rooms';

export function CreatePage({classic=false}:{classic?:boolean}) {
const inspirations: [string,string][] = [
  [t("风雪山庄"), t("暴雪封住了山庄唯一的出口。晚餐时，桌上多了一副餐具，主人却不见了。")],
  [t("午夜列车"), t("午夜列车停在一座废弃的车站。广播念出下一位下车人的名字，车厢里却没人认识他。")],
  [t("深海潜艇"), t("潜艇沉入海沟，氧气即将耗尽。舱外忽然传来有规律的敲击声。")]
];

const MODE_OPTIONS: Array<{ value: StoryGameMode; label: string; hint: string }> = [
  { value: 'survival', label: t("生存"), hint: t("在限定回合内尽可能活下来，活着撑到终点的玩家都算胜利。") },
  { value: 'puzzle', label: t("解谜"), hint: t("玩家合作破局，在限定回合内找出答案并逃出生天。") },
  { value: 'versus', label: t("对抗"), hint: t("不设回合上限，彼此博弈，最后留下来的玩家获胜。") }
];

  const [available,setAvailable]=useState(false);
  const [mode,setMode]=useState<'solo'|'server'|'friends'>('solo');
  const online=mode==='server';
  const friends=mode==='friends';
  useEffect(()=>{
    if (classic) return;
    function clearKeyError() { if (hasClientLlmApiKey()) setError(''); }
    window.addEventListener('wax-museum:llm-settings',clearKeyError);
    const controller=new AbortController();
    fetch('/health',{signal:controller.signal}).then(async response=>{
      if (response.ok && response.headers.get('content-type')?.includes('application/json') &&
        (await response.json()).rooms===true) setAvailable(true);
    }).catch(()=>{});
    return ()=>{controller.abort();window.removeEventListener('wax-museum:llm-settings',clearKeyError);};
  },[classic]);
  const navigate = useNavigate();
  const [backgroundPrompt, setBackgroundPrompt] = useState('');
  const [storyGameMode, setStoryGameMode] = useState<StoryGameMode>('survival');
  const [playerCount, setPlayerCount] = useState(classic?1:3);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [roundCount, setRoundCount] = useState(8);
  const timed=!classic && mode==='solo' && storyGameMode!=='versus';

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
        if (!online && !hasClientLlmApiKey()) {
          window.dispatchEvent(new Event('wax:open-settings'));
          throw new Error(t("请先在右上角填写 API Key。"));
        }
        const start=online?roomRequest:soloGame;
        const room = await start(friends?'p2p-':'',{prompt,storyGameMode,playerCount,roundCount});
        navigate((online||friends?'/room/':'/play/')+room.id);
      } catch (e) { setError((e as Error).message); }
      finally { setBusy(false); }
      return;
    }
    navigate('/create/draft', { state: { prompt, storyGameMode, playerCount, roundCount: storyGameMode === 'versus' ? undefined : roundCount } });
  }

  return (
    <main className="museum setup">
      <button className="back" onClick={() => navigate('/')}>{t("← 返回大厅")}</button>
      <form className="paper" onSubmit={handleSubmit} aria-busy={busy}>
        <div className="caption">{classic?t("旧版单机 · 潜艇规则"):t("蜡像馆　/　新故事")}</div>
        <h1>{t("设定你的故事。")}</h1>
        <fieldset disabled={busy}>
          {!classic && <label className="online"><input type="checkbox" checked={friends} onChange={e=>setMode(e.target.checked?'friends':'solo')}/> {t("好友联机 · 我来当房主")}</label>}
          {available && <label className="online"><input type="checkbox" checked={online} onChange={e=>setMode(e.target.checked?'server':'solo')}/> {t("联机游戏 · 使用服务器模型")}</label>}
          <label htmlFor="premise">{t("故事背景")}</label>
          <textarea id="premise" maxLength={4000} rows={3} value={backgroundPrompt}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setBackgroundPrompt(event.target.value)}
            placeholder={t("故事发生在哪里？写下一场意外，或选一个开场。")}/>
          <div className="seeds">
            {inspirations.map(([name,text]) => <button key={name} type="button"
              onClick={() => setBackgroundPrompt(text)}>{name}</button>)}
          </div>
          <div className="choices" role="group" aria-label={t("游戏模式")}>
            {MODE_OPTIONS.map(option => <button type="button" key={option.value}
              aria-pressed={option.value===storyGameMode} onClick={()=>setStoryGameMode(option.value)}>
              {option.label}
            </button>)}
          </div>
          <small aria-live="polite">{timed
            ? storyGameMode==='puzzle'?t("在时限内查明真相。只有行动才会推进时间。"):t("撑到倒计时结束。只有行动才会推进时间。")
            : MODE_OPTIONS.find(o=>o.value===storyGameMode)?.hint}</small>
            <div className="select-row">
              <label className="field-stack">
                <span className="field-label">{t("角色数量")}</span>
                <select className="field-select" value={playerCount} onChange={(event) => setPlayerCount(Number(event.target.value))}>
                  {classic && <option value={1}>{t("1 人")}</option>}
                  <option value={2}>{t("2 人")}</option>
                  <option value={3}>{t("3 人")}</option>
                  <option value={4}>{t("4 人")}</option>
                  <option value={5}>{t("5 人")}</option>
                  <option value={6}>{t("6 人")}</option>
                </select>
              </label>
              <label className="field-stack">
                <span className="field-label">{timed?t("故事时限"):t("回合数")}</span>
                <select
                  className="field-select"
                  value={roundCount}
                  onChange={(event) => setRoundCount(Number(event.target.value))}
                  disabled={storyGameMode === 'versus'}
                >
                  {timed ? [6,8,10,12,16].map(n=><option key={n} value={n}>{n*minutesPerRound} {t("分钟")}</option>) : storyGameMode==='versus' ? <option value={roundCount}>{t("不限回合")}</option> : <>
                  <option value={6}>{t("6 回合 · 短局")}</option>
                  <option value={8}>{t("8 回合 · 标准")}</option>
                  <option value={10}>{t("10 回合 · 长局")}</option>
                  <option value={12}>{t("12 回合 · 复杂")}</option>
                  <option value={16}>{t("16 回合 · 超长局")}</option></>}
                </select>
              </label>
            </div>

        </fieldset>
        <footer>
          <small>{classic?t("使用浏览器存档，沿用潜艇地图与任务。"):friends?t("使用你的 API 驱动全局，空位由 AI 补齐。请保持房间页面打开，进度保存在此浏览器。"):online?t("生成后进入房间选角，空位由 AI 扮演。生成可能需要几分钟，请保持此页打开。"):t("使用自己的 API 生成故事。选一个角色，其他角色由 AI 扮演。进度自动保存在此浏览器。")}</small>
          <button type="submit" className="gold" disabled={busy || !backgroundPrompt.trim()}>
            {busy?t("正在编写故事…"):t("生成剧本")}
          </button>
        </footer>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}
