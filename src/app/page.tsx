'use client';

import { useState, useEffect } from 'react';
import type { Ponto, Alerta, Relato, WeatherData, StatusResponse, MedicaoEstacao } from '@/types';
import { leituraRecente, PRAZO_AVISOS_MS } from '@/lib/freshness';
import { riscoPorChuva } from '@/lib/rain-risk';
import BASE_PONTOS from '../../prisma/pontos-monitorados.json';

const TZ = 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const medida = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

function when(ts?: string): string {
  if (!ts) return 'sem data';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return 'sem data';
  const parts: Record<string, string> = {};
  fmt.formatToParts(d).forEach((x) => { parts[x.type] = x.value; });
  return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`;
}

function Medicao({ leitura, rotulo, unidade }: { leitura: MedicaoEstacao; rotulo: string; unidade: string }) {
  return (
    <div className="leitura">
      <p>{rotulo} <strong>{medida.format(leitura.valor)} {unidade}</strong></p>
      <p className="stamp">{leitura.referencia && 'Referência · '}{leitura.estacao} · {leitura.fonte}</p>
      <p className="stamp">
        Coleta em <time dateTime={leitura.coletadoEm}>{when(leitura.coletadoEm)}</time>
      </p>
    </div>
  );
}

const STATUS = {
  normal: { label: 'Normal', rank: 0 },
  atencao: { label: 'Atenção', rank: 1 },
  vermelho: { label: 'Alerta vermelho', rank: 2 },
} as const;

const NIVEL = {
  verde: { label: 'Normalizado', status: 'normal' as const },
  amarelo: { label: 'Alerta amarelo', status: 'atencao' as const },
  vermelho: { label: 'Alerta vermelho', status: 'vermelho' as const },
} as const;

const TIPO_OPTIONS = [
  'Rua alagada',
  'Rio ou ribeirão subindo',
  'Bueiro entupido',
  'Carro ou casa atingidos',
  'Outro',
];

function listJoin(arr: string[]): string {
  return arr.length < 2 ? arr.join('') : `${arr.slice(0, -1).join(', ')} e ${arr[arr.length - 1]}`;
}

function shareLink(msg: string) {
  return (
    <a className="share btn" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener">
      Enviar no WhatsApp
    </a>
  );
}

async function copyText(txt: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(txt);
    return true;
  } catch {
    try {
      const t = document.createElement('textarea');
      t.readOnly = true;
      t.style.position = 'fixed';
      t.style.opacity = '0';
      t.value = txt;
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export default function HomePage() {
  const [leiturasPorPonto, setLeiturasPorPonto] = useState<StatusResponse['leiturasPorPonto']>({});
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [agora, setAgora] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Admin state
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminToken, setAdminToken] = useState('');
  const [showAdminLogin, setShowAdminLogin] = useState(false);

  // Local relatos (offline fallback)
  const [localRelatos, setLocalRelatos] = useState<Relato[]>([]);
  useEffect(() => {
    try {
      const stored = localStorage.getItem('alerta-enchentes-relatos');
      if (stored) {
        const relatos = JSON.parse(stored);
        if (Array.isArray(relatos)) setLocalRelatos(relatos);
      }
    } catch {}
  }, []);

  // DB state from server
  const [dbPontos, setDbPontos] = useState<Record<string, Ponto>>({});
  const [dbAlertas, setDbAlertas] = useState<Record<string, Alerta>>({});
  const [dbRelatos, setDbRelatos] = useState<Relato[]>([]);

  // Form states
  const [relatoForm, setRelatoForm] = useState({ bairro: '', tipo: 'Rua alagada', descricao: '', foto: '' as string | null, preview: '' as string | null });
  const [avisoForm, setAvisoForm] = useState({ nivel: 'amarelo' as 'verde' | 'amarelo' | 'vermelho', bairro: '', descricao: '' });
  const [avisoMsg, setAvisoMsg] = useState<{ text: string; kind?: 'err' | 'ok' }>({ text: '' });
  const [relatoMsg, setRelatoMsg] = useState<{ text: string; kind?: 'err' | 'ok' }>({ text: '' });
  const [adminLoginMsg, setAdminLoginMsg] = useState<{ text: string; kind?: 'err' | 'ok' }>({ text: '' });
  const [pontosMsg, setPontosMsg] = useState<{ text: string; kind?: 'err' | 'ok' }>({ text: '' });

  // Admin token from sessionStorage
  useEffect(() => {
    try {
      const token = sessionStorage.getItem('alerta-admin-token');
      if (token) {
        setAdminToken(token);
        verifyAdminToken(token);
      }
    } catch {}
  }, []);

  async function verifyAdminToken(token: string) {
    try {
      const res = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (res.ok) setIsAdmin(true);
      else sessionStorage.removeItem('alerta-admin-token');
    } catch {
      sessionStorage.removeItem('alerta-admin-token');
    }
  }

  useEffect(() => {
    let ativo = true;

    async function consultarStatus() {
      try {
        const res = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`Status HTTP ${res.status}`);

        const data: StatusResponse = await res.json();
        if (!ativo) return;
        setDbPontos(Object.fromEntries(data.pontos.map(p => [p.id, p])));
        setDbAlertas(Object.fromEntries(data.alertas.map(a => [a.id, a])));
        setDbRelatos(data.relatos);
        setLeiturasPorPonto(data.leiturasPorPonto);
        setError(null);
      } catch {
        if (ativo) setError('Não foi possível atualizar as estações.');
      } finally {
        if (ativo) {
          setAgora(Date.now());
          setLoading(false);
        }
      }
    }

    async function consultarTempo() {
      try {
        const res = await fetch('/api/weather', { signal: AbortSignal.timeout(15000) });
        if (!res.ok) return;
        const data: WeatherData = await res.json();
        if (ativo) setWeather(data);
      } catch {
        // Mantém a última previsão enquanto a API estiver indisponível.
      }
    }

    function atualizarPainel() {
      setAgora(Date.now());
      void consultarStatus();
      void consultarTempo();
    }

    atualizarPainel();
    const interval = setInterval(atualizarPainel, 60000);
    return () => {
      ativo = false;
      clearInterval(interval);
    };
  }, []);

  function saveLocalRelato(rec: Relato) {
    const list = [rec, ...localRelatos].slice(0, 10);
    setLocalRelatos(list);
    try { localStorage.setItem('alerta-enchentes-relatos', JSON.stringify(list)); } catch {}
  }

  function pontosList(): Ponto[] {
    const baseMap = new Map<string, Ponto>(BASE_PONTOS.map(p => [p.id, p]));
    Object.values(dbPontos).forEach(p => baseMap.set(p.id, p));
    return Array.from(baseMap.values())
      .filter(p => p.bairro)
      .sort((a, b) => {
        const rankA = a.status ? STATUS[a.status]?.rank ?? -1 : -1;
        const rankB = b.status ? STATUS[b.status]?.rank ?? -1 : -1;
        return rankB - rankA || a.bairro.localeCompare(b.bairro, 'pt-BR');
      });
  }

  function alertasList(): Alerta[] {
    const limite = agora - PRAZO_AVISOS_MS;
    const map = new Map<string, Alerta>();
    Object.entries(dbAlertas).forEach(([id, d]) => map.set(id, { ...(map.get(id) || {}), ...d, id }));
    return Array.from(map.values())
      .filter(a => NIVEL[a.nivel as keyof typeof NIVEL] && a.descricao && Date.parse(a.ts) >= limite)
      .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
      .slice(0, 12);
  }

  const pontos = pontosList();
  const avisosRecentes = alertasList();
  const statusBanner = pontos.find(p => p.status === 'atencao' || p.status === 'vermelho')?.status;
  const previsao = weather && leituraRecente(weather.observedAt, agora) ? weather : null;
  const chuvaEstimada = previsao?.rainLastHour;
  const estimativaRecente = chuvaEstimada && leituraRecente(chuvaEstimada.endedAt, agora) ? chuvaEstimada : null;

  function renderBannerContent() {
    const key = statusBanner;
    const hot = pontos.filter(p => p.status === key);
    const names = listJoin(hot.map(p => p.bairro));
    const head = key ? `${STATUS[key].label} em ${names}` : 'Monitoramento de Itajubá';
    const latest = key && avisosRecentes.find(a => hot.some(p => p.bairro === a.bairro) && NIVEL[a.nivel].status === key);
    const detail = latest ? latest.descricao : 'Consulte os avisos e acompanhe os comunicados da Defesa Civil.';
    const ultimaLeitura = Object.values(leiturasPorPonto)
      .flatMap(({ chuva, nivel }) => [chuva, nivel])
      .filter((leitura): leitura is MedicaoEstacao => !!leitura && leituraRecente(leitura.coletadoEm, agora))
      .sort((a, b) => b.coletadoEm.localeCompare(a.coletadoEm))[0];
        const msg = `Alerta Enchentes Itajubá · ${head}. ${detail} Em emergência, ligue 199 (Defesa Civil).`;

        return (
          <>
            <p className="kicker">{key ? 'Aviso da equipe' : 'Estações meteorológicas'}</p>
            <h2>{head}</h2>
            <p>{detail}</p>
            <div className="row">
              {shareLink(msg)}
              <button className="btn" type="button" onClick={async () => {
                const ok = await copyText(msg);
                alert(ok ? 'Mensagem copiada' : 'Não foi possível copiar');
              }}>Copiar mensagem</button>
            </div>
            {ultimaLeitura && (
              <p>Última leitura de estação <time dateTime={ultimaLeitura.coletadoEm}>{when(ultimaLeitura.coletadoEm)}</time>
              </p>
            )}
            {error && <p role="status">{error}</p>}
            {previsao && (
              <p>Meteorologia · {previsao.provider} · {medida.format(previsao.rainMm)} mm de chuva estimada ·
                probabilidade máxima nas próximas 6 h de {previsao.next6hMaxProbability}%. {previsao.disclaimer}
              </p>
            )}
          </>
        );
  }

  async function handleSubmitRelato(e: React.FormEvent) {
    e.preventDefault();
    setRelatoMsg({ text: '' });
    if (!relatoForm.descricao.trim()) { setRelatoMsg({ text: 'Descreva o que você está vendo.', kind: 'err' }); return; }

    const rec = {
      bairro: relatoForm.bairro,
      tipo: relatoForm.tipo,
      descricao: relatoForm.descricao.trim(),
      ...(relatoForm.foto ? { foto: relatoForm.foto } : {}),
    };

    try {
      const res = await fetch('/api/relatos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rec),
      });
      if (res.ok) {
        const saved = await res.json();
        setDbRelatos(prev => [saved, ...prev].slice(0, 500));
        setRelatoForm({ bairro: '', tipo: 'Rua alagada', descricao: '', foto: null, preview: null });
        setRelatoMsg({ text: 'Relato enviado. Obrigado por avisar.', kind: 'ok' });
      } else throw new Error((await res.json()).error || 'Falha ao enviar');
    } catch (err) {
      const recWithTs = { ...rec, id: crypto.randomUUID(), ts: new Date().toISOString(), local: true };
      saveLocalRelato(recWithTs);
      setRelatoMsg({ text: 'Servidor indisponível. O relato ficou salvo só neste aparelho.', kind: 'err' });
    }
  }

  async function handleSubmitAviso(e: React.FormEvent) {
    e.preventDefault();
    setAvisoMsg({ text: '' });
    if (!avisoForm.descricao.trim()) { setAvisoMsg({ text: 'Escreva a mensagem do aviso.', kind: 'err' }); return; }

    try {
      const res = await fetch('/api/alertas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(avisoForm),
      });
      if (res.ok) {
        const result = await res.json();
        setDbAlertas(prev => ({ ...prev, [result.alerta.id]: result.alerta }));
        setDbPontos(Object.fromEntries(result.pontos.map((p: Ponto) => [p.id, p])));
        setAvisoForm({ nivel: 'amarelo', bairro: '', descricao: '' });
        setAvisoMsg({ text: `Aviso publicado e status de ${avisoForm.bairro} atualizado.`, kind: 'ok' });
      } else throw new Error((await res.json()).error || 'Falha ao publicar');
    } catch (err) {
      setAvisoMsg({ text: (err as Error).message, kind: 'err' });
    }
  }

  async function setStatusPonto(p: Ponto, newStatus: 'normal' | 'atencao' | 'vermelho') {
    setPontosMsg({ text: '' });
    try {
      const res = await fetch(`/api/pontos/${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        const updated = await res.json();
        setDbPontos(prev => ({ ...prev, [updated.id]: updated }));
        setPontosMsg({ text: `${p.bairro} agora está como ${STATUS[newStatus].label}.`, kind: 'ok' });
      } else throw new Error((await res.json()).error || 'Falha ao atualizar');
    } catch (err) {
      setPontosMsg({ text: (err as Error).message, kind: 'err' });
    }
  }

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setAdminLoginMsg({ text: '' });
    const token = adminToken.trim();
    if (!token) { setAdminLoginMsg({ text: 'Informe a senha.', kind: 'err' }); return; }

    try {
      const res = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (res.ok) {
        sessionStorage.setItem('alerta-admin-token', token);
        setIsAdmin(true);
        setShowAdminLogin(false);
        setAdminToken('');
        setAdminLoginMsg({ text: 'Acesso liberado.', kind: 'ok' });
      } else throw new Error((await res.json()).error || 'Senha incorreta');
    } catch (err) {
      setAdminLoginMsg({ text: (err as Error).message, kind: 'err' });
    }
  }

  function handleLogout() {
    sessionStorage.removeItem('alerta-admin-token');
    setIsAdmin(false);
    setAdminToken('');
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setRelatoForm(prev => ({ ...prev, foto: result, preview: result }));
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="page">
      <header className="top">
        <div className="id">
          <p className="kicker">Itajubá · MG · Projeto Bota pra Fazer</p>
          <h1>Alerta Enchentes</h1>
          <p className="lede">Consulte a chuva, o potencial de alagamento e os avisos de Itajubá.</p>
        </div>
        <aside className="sos" aria-label="Emergência">
          <p className="kicker">Emergência</p>
          <p className="sos-num">199</p>
          <p className="sos-name">Defesa Civil de Itajubá</p>
          <a className="btn" href="tel:199">Ligar para a Defesa Civil</a>
        </aside>
      </header>

      <nav className="atalhos" aria-label="Consulta do painel">
        <a href="#h-pontos">Pontos de risco</a>
        <a href="#h-avisos">Avisos recentes</a>
        <a href="#h-contatos">Contatos úteis</a>
      </nav>

      <main className="dashboard">
      <section id="banner" className="banner" data-s={statusBanner} aria-live="polite" aria-label="Monitoramento">
        {renderBannerContent()}
      </section>

      <section aria-labelledby="h-pontos">
        <h2 className="sec" id="h-pontos">Pontos de risco</h2>
        <p className="sec-note">Potencial de alagamento pela chuva em 1 h. Verde abaixo de 20 mm, amarelo de 20 a menos de 30 mm e vermelho a partir de 30 mm. O risco local também depende da drenagem e das condições dos rios. Acompanhe os avisos da Defesa Civil.</p>
        {loading && <p className="sec-note" role="status">Consultando estações…</p>}
        <div id="pontos" className="grid">
          {pontos.map(p => {
            const aviso = p.status === 'atencao' || p.status === 'vermelho' ? STATUS[p.status] : null;
            const leitura = leiturasPorPonto[p.id];
            const chuva = leitura?.chuva && leituraRecente(leitura.chuva.coletadoEm, agora) ? leitura.chuva : undefined;
            const nivel = leitura?.nivel && leituraRecente(leitura.nivel.coletadoEm, agora) ? leitura.nivel : undefined;
            const risco = riscoPorChuva(chuva?.valor ?? estimativaRecente?.rainMm);
            return (
              <article key={p.id} className="ponto" data-s={risco.cor}>
                <div className="body">
                  <h3 className="bairro">{p.bairro}</h3>
                  <p className="local">{p.ponto || ''}</p>
                  {(!loading || risco.cor) && <span className="pill">{risco.rotulo}</span>}
                  {aviso && <span className="pill" data-s={p.status}>Equipe · {aviso.label}</span>}
                  {chuva ? <Medicao leitura={chuva} rotulo="Chuva medida em 1 h" unidade="mm" /> : estimativaRecente ? (
                    <div className="leitura">
                      <p>Chuva estimada em 1 h no município <strong>{medida.format(estimativaRecente.rainMm)} mm</strong></p>
                      <p className="stamp">Open-Meteo · <time dateTime={estimativaRecente.endedAt}>{when(estimativaRecente.endedAt)}</time></p>
                    </div>
                  ) : !loading && (
                    <p className="leitura stamp">Sem dados recentes de chuva.</p>
                  )}
                  {nivel && <Medicao leitura={nivel} rotulo="Nível do rio na estação" unidade="cm" />}
                  {isAdmin && (
                    <label className="team-set" htmlFor={`set-${p.id}`}>
                      Alterar status (equipe)
                      <select id={`set-${p.id}`} onChange={e => setStatusPonto(p, e.target.value as any)} defaultValue={p.status}>
                        {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        <p id="pontos-msg" className={`msg ${pontosMsg.kind || ''}`} role="status">{pontosMsg.text}</p>
      </section>

      <div className="cols">
        <section aria-labelledby="h-avisos">
          <h2 className="sec" id="h-avisos">Avisos recentes</h2>
          {isAdmin && (
            <details className="admin" id="admin">
              <summary>Painel da equipe: publicar aviso</summary>
              <form id="form-aviso" onSubmit={handleSubmitAviso}>
                <div className="field">
                  <label htmlFor="av-nivel">Nível</label>
                  <select id="av-nivel" value={avisoForm.nivel} onChange={e => setAvisoForm(prev => ({ ...prev, nivel: e.target.value as any }))}>
                    <option value="amarelo">Alerta amarelo (atenção)</option>
                    <option value="vermelho">Alerta vermelho (perigo)</option>
                    <option value="verde">Normalizado</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="av-bairro">Bairro</label>
                  <select id="av-bairro" value={avisoForm.bairro} onChange={e => setAvisoForm(prev => ({ ...prev, bairro: e.target.value }))}>
                    {BASE_PONTOS.map(p => <option key={p.id} value={p.bairro}>{p.bairro}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="av-desc">Mensagem</label>
                  <textarea id="av-desc" maxLength={400} placeholder="Ex.: Chuva forte na cabeceira. Elevação do nível prevista." value={avisoForm.descricao} onChange={e => setAvisoForm(prev => ({ ...prev, descricao: e.target.value }))} />
                </div>
                <button className="btn" type="submit" id="av-btn">Publicar aviso</button>
                <p className={`msg ${avisoMsg.kind || ''}`} id="av-msg" role="status">{avisoMsg.text}</p>
              </form>
            </details>
          )}
          <ol id="timeline" className="tl">
            {avisosRecentes.map(a => {
              const nv = NIVEL[a.nivel as keyof typeof NIVEL];
              const msg = `Alerta Enchentes Itajubá · ${when(a.ts)} · ${nv.label} em ${a.bairro}. ${a.descricao} Em emergência, ligue 199.`;
              return (
                <li key={a.id} className="ev" data-s={nv.status}>
                  <div className="ev-meta">
                    <time dateTime={a.ts}>{when(a.ts)}</time>
                    <span className="chip">{nv.label}</span>
                    <strong>{a.bairro}</strong>
                  </div>
                  <p>{a.descricao}</p>
                  {shareLink(msg)}
                </li>
              );
            })}
            {!avisosRecentes.length && !loading && <li className="empty">Nenhum aviso nos últimos 7 dias.</li>}
          </ol>
        </section>

        <section aria-labelledby="h-contatos">
          <h2 className="sec" id="h-contatos">Contatos úteis</h2>
          <ul className="contacts">
            <li><span>Defesa Civil de Itajubá</span><a className="num" href="tel:199">199</a></li>
            <li><span>Corpo de Bombeiros</span><a className="num" href="tel:193">193</a></li>
            <li><span>Polícia Militar</span><a className="num" href="tel:190">190</a></li>
          </ul>
        </section>
      </div>

      <div className="cols">
        <section aria-labelledby="h-reportar">
          <h2 className="sec" id="h-reportar">Avise a vizinhança</h2>
          <p className="sec-note">Viu rua alagada, rio subindo ou bueiro entupido? Conte aqui. Em risco imediato, ligue 199.</p>
          <details className="form-relato">
            <summary>Enviar relato</summary>
          <form id="form-relato" onSubmit={handleSubmitRelato}>
            <div className="field">
              <label htmlFor="r-bairro">Bairro</label>
              <select id="r-bairro" required value={relatoForm.bairro} onChange={e => setRelatoForm(prev => ({ ...prev, bairro: e.target.value }))}>
                <option value="" disabled>Selecione o bairro</option>
                {BASE_PONTOS.map(p => <option key={p.id} value={p.bairro}>{p.bairro}</option>)}
                <option value="Outro bairro">Outro bairro</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="r-tipo">O que você viu</label>
              <select id="r-tipo" value={relatoForm.tipo} onChange={e => setRelatoForm(prev => ({ ...prev, tipo: e.target.value }))}>
                {TIPO_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="r-desc">Descrição</label>
              <textarea id="r-desc" maxLength={400} placeholder="Ex.: Água na altura do meio-fio na rua principal, trânsito parado." value={relatoForm.descricao} onChange={e => setRelatoForm(prev => ({ ...prev, descricao: e.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="r-foto">Foto (opcional)</label>
              <input id="r-foto" type="file" accept="image/*" onChange={handleFileChange} />
              {relatoForm.preview && <img id="r-prev" className="preview" src={relatoForm.preview} alt="Prévia da foto escolhida" />}
            </div>
            <button className="btn" type="submit" id="r-btn">Enviar relato</button>
            <p className={`msg ${relatoMsg.kind || ''}`} id="r-msg" role="status">{relatoMsg.text}</p>
          </form>
          </details>
        </section>

        <section aria-labelledby="h-relatos">
          <h2 className="sec" id="h-relatos">Relatos de moradores</h2>
          <p className="sec-note">Enviados pela comunidade, ainda não verificados pela Defesa Civil.</p>
          <ul id="relatos" className="rel">
            {[
              ...dbRelatos.map(r => ({ ...r, local: false })),
              ...localRelatos.map(r => ({ ...r, local: true })),
            ]
              .filter(r => r && r.descricao)
              .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
              .slice(0, 8)
              .map(r => (
                <li key={r.id || r.ts}>
                  <div className="meta">
                    <span className="tipo">{r.tipo || 'Relato'}</span>
                    <span>{r.bairro || ''}</span>
                    <time dateTime={r.ts}>{when(r.ts)}</time>
                    {r.local && <span className="local-tag">salvo só neste aparelho</span>}
                  </div>
                  <p>{r.descricao}</p>
                  {r.foto && r.foto.startsWith('data:image/') && <img src={r.foto} alt="Foto enviada pelo morador" />}
                </li>
              ))}
            {!dbRelatos.length && !localRelatos.length && (
              <li className="empty">Nenhum relato ainda. Quem vir água subindo pode ser o primeiro a avisar.</li>
            )}
          </ul>
        </section>
      </div>
      </main>

      <footer>
        <p>Projeto Bota pra Fazer · Itajubá/MG. Protótipo universitário que não substitui os comunicados oficiais da Defesa Civil.</p>
        <p>Leituras meteorológicas são estimativas públicas e não substituem os comunicados oficiais da Defesa Civil.</p>
      </footer>

      {/* Admin Login Modal */}
      {showAdminLogin && !isAdmin && (
        <div className="modal-overlay" onClick={() => setShowAdminLogin(false)}>
          <div className="modal admin-modal admin-login-form" onClick={e => e.stopPropagation()}>
            <h2>Acesso da equipe</h2>
            <form onSubmit={handleAdminLogin}>
              <div className="field">
                <label>Senha da equipe</label>
                <input type="password" autoComplete="current-password" placeholder="Senha administrativa" aria-label="Senha administrativa" required
                  value={adminToken} onChange={e => setAdminToken(e.target.value)} />
              </div>
              <div className="btn-row">
                <button className="btn ghost" type="button" onClick={() => { setShowAdminLogin(false); setAdminToken(''); }}>Cancelar</button>
                <button className="btn" type="submit">Entrar</button>
              </div>
              <p className={`msg ${adminLoginMsg.kind || ''}`} role="status">{adminLoginMsg.text}</p>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
