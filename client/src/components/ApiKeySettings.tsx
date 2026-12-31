import {ApiResponseError, requestCompletion} from '../lib/api';
import { FormEvent, useRef, useEffect, useState } from 'react';
import { Button, Input } from '@heroui/react';
import {t,language,setLanguage,useLanguage} from '../lib/i18n';
import { useLocation } from 'react-router-dom';
import {
  clearLlmSettings, lastStatus, STATUS_KEY,
  getDefaultLlmSettings,
  normalizeLlmSettings,
  readLlmSettings,
  saveLlmSettings,
  type ClientLlmSettings
} from '../lib/llm-settings';

export function ApiKeySettings() {
  useLanguage();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<ClientLlmSettings>(() => readLlmSettings());
  const [draft, setDraft] = useState<ClientLlmSettings>(() => readLlmSettings());
  const [status,setStatus]=useState<'idle'|'testing'|'ready'|'failed'>(lastStatus);
  const [failure,setFailure]=useState('');
  const check=useRef<AbortController|null>(null);
  const dirty=JSON.stringify(normalizeLlmSettings(draft))!==JSON.stringify(settings);
  const state=dirty?'idle':status;
  const label=!draft.apiKey.trim()?t('未填写'):state==='ready'?t('可用'):state==='failed'?t('验证失败'):state==='testing'?t('验证中'):t('待验证');
  const showGmButton = /^\/session\/[^/]+$/.test(location.pathname);

  useEffect(() => {
    function syncSettings(event:Event) {
      if (event.type===STATUS_KEY || (event instanceof StorageEvent && event.key===STATUS_KEY)) {
        setStatus(lastStatus());
        setFailure('');
        return;
      }
      if (event instanceof StorageEvent && event.key && event.key!=='wax-museum.llm-settings') return;
      check.current?.abort();
      setStatus('idle');
      setFailure('');
      const next = readLlmSettings();
      setSettings(next);
      setDraft(next);
    }

    function show() { setOpen(true);window.scrollTo(0,0); }
    function escape(e:KeyboardEvent) { if (e.key==='Escape') {setDraft(readLlmSettings());setOpen(false);} }
    window.addEventListener('wax:open-settings',show);
    window.addEventListener('keydown',escape);
    window.addEventListener(STATUS_KEY,syncSettings);
    window.addEventListener('storage', syncSettings);
    window.addEventListener('wax-museum:llm-settings', syncSettings);
    return () => {
      check.current?.abort();
      window.removeEventListener('wax:open-settings',show);
      window.removeEventListener('keydown',escape);
      window.removeEventListener(STATUS_KEY,syncSettings);
      window.removeEventListener('storage', syncSettings);
      window.removeEventListener('wax-museum:llm-settings', syncSettings);
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeLlmSettings(draft);
    saveLlmSettings(normalized);
    setSettings(normalized);
    setDraft(normalized);
    const controller=new AbortController();
    check.current=controller;
    setStatus('testing');
    try {
      const response=await requestCompletion(normalized,'Reply with OK only.','ping',language(),
        AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]));
      if (!response.trim()) throw new Error();
      if (!controller.signal.aborted) setStatus('ready');
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus('failed');
      setFailure(error instanceof ApiResponseError?error.message:t('无法连接，请检查地址、网络和跨域设置。'));
    }
  }

  function handleClear() {
    clearLlmSettings();
    const defaults = getDefaultLlmSettings();
    setSettings(defaults);
    setDraft(defaults);
  }

  function handleOpenGm() {
    window.dispatchEvent(new CustomEvent('wax-museum:open-gm'));
  }

  return (
    <div className="api-key-dock">
      <div className="top-link-row">
        <a
          className="github-link"
          href="https://github.com/orangeburn/Wax-Museum"
          target="_blank"
          rel="noreferrer"
        >
          GitHub
        </a>
        <select aria-label={t("语言")} className="language" value={language()} onChange={e=>setLanguage(e.target.value)}>
          <option value="zh-CN">简体中文</option>
          <option value="zh-TW">繁體中文</option>
          <option value="en">English</option>
        </select>
        <Button
          type="button"
          size="sm"
          variant='secondary'
          className="api-key-trigger"
          onClick={() => {setDraft(settings);setOpen(!open);}}
          aria-expanded={open}
        >
          LLM API <span role="status" className={'llm-state '+state}>{label}</span>
        </Button>
        {showGmButton ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="gm-top-trigger"
            onClick={handleOpenGm}
          >
            GM
          </Button>
        ) : null}
      </div>

      {open ? (
        <div className="api-key-popover" role="dialog" aria-label={t("LLM API 设置")}>
          <form className="api-key-form" onSubmit={handleSubmit}>
            <div className="panel-header">
              <p className="panel-kicker">{t("OpenAI 兼容接口")}</p>
              <h2>{t("使用你自己的密钥")}</h2>
            </div>
            <label className="field-stack">
              <span className="field-label">API Key</span>
              <Input
                aria-label="API Key"
                type="password"
                autoComplete="off"
                value={draft.apiKey}
                onChange={(event) => setDraft((current) => ({ ...current, apiKey: event.target.value }))}
                placeholder="sk-..."
                variant="secondary"
              />
            </label>
            <label className="field-stack">
              <span className="field-label">{t("模型")}</span>
              <Input
                aria-label={t("模型")}
                value={draft.model}
                onChange={(event) => setDraft((current) => ({ ...current, model: event.target.value }))}
                placeholder="gpt-4o-mini"
                variant="secondary"
              />
            </label>
            <label className="field-stack">
              <span className="field-label">Base URL</span>
              <Input
                aria-label="Base URL"
                value={draft.baseUrl}
                onChange={(event) => setDraft((current) => ({ ...current, baseUrl: event.target.value }))}
                placeholder="https://api.openai.com/v1"
                variant="secondary"
              />
            </label>
            <p className="select-hint">{t("密钥明文保存在此浏览器。单机游戏直接请求你填写的服务，需支持跨域。请仅使用可信地址，公共设备用完后清除。")}</p>
            <small>{t('发送一次简短请求，可能产生少量费用。')}</small>
            {state==='failed' && failure && <p role="alert" className="error-copy">{failure}</p>}
            <div className="api-key-actions">
              <Button type="submit" variant="primary" isDisabled={!draft.apiKey.trim() || state==='testing'}>
                {t("保存并验证")}
              </Button>
              <Button type="button" variant="outline" onClick={()=>{setDraft(settings);setOpen(false);}}>{t("关闭")}</Button>
              <Button type="button" variant="outline" onClick={handleClear}>
                {t("清除")}
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
