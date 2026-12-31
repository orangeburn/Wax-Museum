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
          叙事沙盒
        </div>
        <h1>蜡像馆</h1>
        <div className="engraving">WAX MUSEUM</div>
        <p>这里的每个人都有秘密，每一步都有代价。</p>
        <nav aria-label="主菜单">
          <button className="gold" onClick={() => navigate('/create')}>开始新局<span aria-hidden="true">→</span></button>
          {hasGames && <a href="#archive">继续旧局<span aria-hidden="true">↓</span></a>}
          <button onClick={() => navigate('/classic')}>旧版单机<span aria-hidden="true">↗</span></button>
        </nav>
        <small>独自探索，或邀请朋友一起扮演角色。空位由 AI 接手。</small>
        {loading && <p role="status">正在查找存档…</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      {hasGames && <section id="archive" className="paper">
        <div className="caption">本机存档</div>
        <h2>故事档案</h2>
        {rooms.map(room => <button key={room.id} onClick={()=>navigate('/room/'+room.id)}>
          {room.title}<small>进入房间 →</small>
        </button>)}
        {saves.map(save => <button key={save.sessionId} onClick={()=>navigate('/session/'+save.sessionId)}>
          {save.title}<small>{save.dynamicGuide}</small>
          <small>{save.countdownName || '氧气'} {save.oxygen}　危险 {save.danger}</small>
        </button>)}
      </section>}
    </main>
  );
}
