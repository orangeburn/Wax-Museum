import {t} from '../lib/i18n';
import { useEffect, useState } from 'react';

import { useNavigate } from 'react-router-dom';
import { listSaves } from '../lib/api';
import { savedRooms } from '../lib/rooms';

export function HomePage() {
  const [saves, setSaves] = useState<Array<Awaited<ReturnType<typeof listSaves>>[number]>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const rooms = savedRooms();

  useEffect(() => {
    listSaves()
      .then((result) => {
        setSaves(result);
        setError(null);
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, []);

  const hasGames = rooms.length + saves.length > 0;
  return (
    <main className="museum entrance">
      <section className="frontispiece">
        <div className="imprint">
          <svg width="42" height="48" viewBox="0 0 48 56" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M24 1 45 28 24 55 3 28Z M1 28h9m28 0h9M16 39h16M19 37V23h10v14M19 26q4-3 5 2t5-1M24 23v-4"/>
            <path fill="currentColor" d="M24 19c-8-3 1-8 0-12 3 4 6 10 0 12Z"/>
          </svg>
          {t("叙事沙盒")}
        </div>
        <h1>{t("蜡像馆")}</h1>
        <div className="engraving">WAX MUSEUM</div>
        <p>{t("这里的每个人都有秘密，每一步都有代价。")}</p>
        <nav aria-label={t("主菜单")}>
          <button className="gold" onClick={() => navigate('/create')}>{t("开始新局")}<span aria-hidden="true">→</span></button>
          {hasGames && <a href="#archive">{t("继续旧局")}<span aria-hidden="true">↓</span></a>}
          <button onClick={() => navigate('/classic')}>{t("旧版单机")}<span aria-hidden="true">↗</span></button>
        </nav>
        <small>{t("使用自己的 API，与 AI 角色一起探索故事。")}</small>
        {loading && <p role="status">{t("正在查找存档…")}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      {hasGames && <section id="archive" className="paper">
        <div className="caption">{t("本机存档")}</div>
        <h2>{t("故事档案")}</h2>
        {rooms.map(room => <button key={room.id} onClick={()=>navigate((room.id.startsWith('solo-')?'/play/':'/room/')+room.id)}>
          {room.title}<small>{t("继续 →")}</small>
        </button>)}
        {saves.map(save => <button key={save.sessionId} onClick={()=>navigate('/session/'+save.sessionId)}>
          {save.title}<small>{save.dynamicGuide}</small>
          <small>{save.countdownName || t("氧气")} {save.oxygen}　{t("危险")} {save.danger}</small>
        </button>)}
      </section>}
    </main>
  );
}
