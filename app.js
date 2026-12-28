'use strict';
/* ==========================================================================
   Bruno & Julia — núcleo do app (calendário, recados, fotos, temas, sincronização)
   Backend: Supabase (login, banco, storage, realtime). A área de estudos está em study.js
   ========================================================================== */
const CFG = window.APP_CONFIG || {};
const CONFIGURED = /^https:\/\/[^/]+\.supabase\.(co|in)/.test(CFG.SUPABASE_URL || '') && (CFG.SUPABASE_ANON_KEY || '').length > 20;
const sb = CONFIGURED && window.supabase
  ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    })
  : null;

/* ===== utilidades ===== */
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  del: k => { try { localStorage.removeItem(k); } catch (e) {} }
};
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => fmt(new Date());
const addD = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const DIAS_CURTO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dataExt = s => { const d = parse(s); return `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' de ' + d.getFullYear() : ''}`; };
const dataCurta = s => { const d = parse(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const hhmm = t => (t ? String(t).slice(0, 5) : '');
const fmtMin = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ''}` : `${m}min`; };

const TEMAS = {
  romantico: ['Romântico', '#ff5c93', '#ff9ac0'], noturno: ['Noturno', '#b388ff', '#7c4dff'], oceano: ['Oceano', '#0ea5e9', '#2dd4bf'],
  porDoSol: ['Pôr do sol', '#ff7043', '#ffb74d'], floresta: ['Floresta', '#2e9e5b', '#8bd17c'], lavanda: ['Lavanda', '#8e5bf0', '#c19bff'],
  algodao: ['Algodão-doce', '#ff7ab8', '#7fd3ff'], aurora: ['Aurora', '#3ee6a8', '#5aa9ff'], cafe: ['Café', '#a8643a', '#d9a066'], neon: ['Neon', '#ff3df0', '#00e5ff']
};
const FX = {
  romantico: ['💗', '💕', '✨', '🌸'], noturno: ['⭐', '✨', '🌙', '💫'], oceano: ['🫧', '🐚', '🌊', '💙'], porDoSol: ['🌅', '🧡', '✨', '🌻'],
  floresta: ['🍃', '🌿', '🦋', '🍀'], lavanda: ['💜', '🦋', '✨', '🪻'], algodao: ['☁️', '🍬', '💖', '🎀'], aurora: ['✨', '❄️', '💚', '🌌'],
  cafe: ['☕', '🍪', '🤎', '🥐'], neon: ['⚡', '💜', '💙', '✨']
};
const CORES = ['#ff5c93', '#ff7043', '#ffb300', '#43a047', '#00acc1', '#1e88e5', '#7e57c2', '#8d6e63', '#546e7a', '#e53935'];
const COR_JUNTOS = '#7e57c2';
const HUMORES = ['😍', '🥰', '😊', '😌', '🤩', '🥳', '😎', '😴', '😔', '😢', '😡', '🤒'];
const EMO = ['❤️', '😘', '🥰', '😂', '🥺', '🔥', '🎉', '🌹', '😴', '🍕', '☕', '🙈'];

/* ===== estado ===== */
let USER = null, ME = null, PPL = [], S = { events: [], messages: [], photos: [], moods: [], countdowns: [], wishes: [], settings: {}, shopping: [], finances: [], documents: [] };
let tab = 'inicio', cur = new Date(), sheetState = null, desTab = 'place', casaSub = 'compras', EVF = {}, newMsgId = null, fxTema = '', rtChannel = null;
cur.setDate(1);
const partner = () => PPL.find(p => p.id !== (ME && ME.id)) || null;
const nameOf = id => { const p = PPL.find(x => x.id === id); return p ? p.name : (id ? 'Alguém' : '💞 Nós dois'); };
const ownerLabel = id => (id ? nameOf(id) : '💞 Nós dois');
const firstName = () => (ME ? ME.name : '');

/* ===== erros / avisos ===== */
function errMsg(e) {
  const m = String((e && (e.message || e.error_description || e.msg)) || e || 'Erro');
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail antes de entrar.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sem conexão. Verifique a internet.';
  if (/row-level security|permission denied/i.test(m)) return 'Sem permissão para isso.';
  if (/Limite de \d+ fotos/i.test(m)) return m.match(/Limite de \d+ fotos[^"]*/i)[0];
  if (/rate limit/i.test(m)) return 'Muitas tentativas. Aguarde um pouco.';
  if (/Password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  return m.replace(/^(Error|Exception):\s*/, '');
}
let tt;
function toast(m, sticky) { const t = $('#toast'); t.textContent = m; t.classList.remove('on'); void t.offsetWidth; t.classList.add('on'); clearTimeout(tt); if (!sticky) tt = setTimeout(() => t.classList.remove('on'), 2800); }
function dlg(o) {
  return new Promise(res => {
    $('#dlgT').textContent = o.title || ''; $('#dlgM').textContent = o.text || '';
    const i = $('#dlgI'); i.style.display = o.input != null ? 'block' : 'none'; i.value = o.input || '';
    i.type = o.type || 'text';
    const ok = $('#dlgOk'), no = $('#dlgNo'); ok.textContent = o.ok || 'OK'; ok.className = 'btn' + (o.danger ? ' danger' : '');
    $('#dlg').classList.add('on');
    const done = v => { $('#dlg').classList.remove('on'); ok.onclick = no.onclick = null; res(v); };
    ok.onclick = () => done(o.input != null ? i.value : true); no.onclick = () => done(null);
    if (o.input != null) setTimeout(() => i.focus(), 60);
  });
}
const q = async p => { const { data, error } = await p; if (error) throw error; return data || []; };

/* ===== datas especiais ===== */
const _hc={};
function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;return new Date(Date.UTC(y,mo-1,da));}
function feriados(y){if(_hc[y])return _hc[y];const m={};const add=(s,e,n)=>{(m[s]=m[s]||[]).push({e,n})};const f=(mm,dd,e,n)=>add(`${y}-${mm}-${dd}`,e,n);
 f('01','01','🎆','Ano Novo');f('04','21','🇧🇷','Tiradentes');f('05','01','🛠️','Dia do Trabalho');f('06','12','💘','Dia dos Namorados');f('09','07','🇧🇷','Independência');f('10','12','🙏','N. Sra. Aparecida');f('10','31','🎃','Halloween');f('11','02','🕯️','Finados');f('11','15','🇧🇷','Proclamação da República');f('11','20','✊🏾','Consciência Negra');f('12','24','🎅','Véspera de Natal');f('12','25','🎄','Natal');f('12','31','🥂','Réveillon');
 const p=easter(y);const u=n=>{const d=new Date(p);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 add(u(-48),'🎭','Carnaval');add(u(-47),'🎭','Carnaval');add(u(-2),'✝️','Sexta-feira Santa');add(u(0),'🐰','Páscoa');add(u(60),'⛪','Corpus Christi');
 const nth=(mo,wd,n)=>{const d=new Date(Date.UTC(y,mo,1));let c=0;for(;;){if(d.getUTCDay()===wd&&++c===n)return d.toISOString().slice(0,10);d.setUTCDate(d.getUTCDate()+1);}};
 add(nth(4,0,2),'💐','Dia das Mães');add(nth(7,0,2),'👔','Dia dos Pais');
 return _hc[y]=m;}

const ANIV = () => (S.settings.anniversary && /^\d{4}-\d{2}-\d{2}$/.test(S.settings.anniversary) ? S.settings.anniversary : '');
function especiais(ds) {
  const out = [...(feriados(+ds.slice(0, 4))[ds] || [])]; const dn = ANIV();
  if (dn) {
    const [y0, m0, d0] = dn.split('-').map(Number), [y, m, d] = ds.split('-').map(Number);
    if (ds === dn) out.push({ e: '💘', n: 'Início do namoro' });
    else if (ds > dn) {
      const last = new Date(y, m, 0).getDate();
      if (d === Math.min(d0, last)) {
        const me = (y - y0) * 12 + (m - m0);
        if (me % 12 === 0) out.push({ e: '💍', n: `${me / 12} ano${me / 12 > 1 ? 's' : ''} de namoro!` });
        else out.push({ e: '💞', n: `Mesversário (${me} meses)` });
      }
    }
  }
  return out;
}

/* ===== eventos ===== */
function ocorre(ev, d) {
  const base = String(ev.day).slice(0, 10);
  if (d < base) return false;
  const r = ev.recurrence || 'none';
  if (r === 'none') return d === base;
  const a = parse(base), b = parse(d);
  if (r === 'weekly') return Math.round((b - a) / 864e5) % 7 === 0;
  if (r === 'monthly') return a.getDate() === b.getDate();
  if (r === 'yearly') return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();
  return false;
}
const eventsOn = d => S.events.filter(e => ocorre(e, d)).sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));
const fotosDia = d => S.photos.filter(f => f.day === d).sort((a, b) => a.created_at.localeCompare(b.created_at));
const moodOf = (d, uid) => { const h = S.moods.find(x => x.day === d && x.user_id === uid); return h ? h.emoji : ''; };
function evRow(e, d) {
  const ini = hhmm(e.start_time), fim = hhmm(e.end_time);
  const hora = ini ? `${ini}${fim ? '–' + fim : ''}` : 'Dia todo';
  return `<div class="ev" data-a="ev" data-id="${e.id}" data-d="${d}" style="--c:${esc(e.color)}"><i class="bar"></i><div><b>${esc(e.title)}</b><small>${hora}${e.place ? ' · 📍' + esc(e.place) : ''} · ${esc(ownerLabel(e.owner))}${e.recurrence && e.recurrence !== 'none' ? ' · 🔁' : ''}</small></div></div>`;
}

/* ===== tema e animações ===== */
function temaAtual() {
  const shared = S.settings.shared_theme === '1';
  const t = shared ? S.settings.theme : ((ME && ME.theme) || ls.get('tema') || S.settings.theme || 'romantico');
  return TEMAS[t] ? t : 'romantico';
}
function applyTema() {
  const t = temaAtual();
  document.documentElement.dataset.tema = t; document.body.dataset.tema = t;
  const accent = TEMAS[t][1];
  const meta = $('meta[name=theme-color]') || $('#themeColor');
  if (meta) meta.content = accent;
  // Atualiza barra de status / navegação do celular (Android + iOS PWA)
  const dark = /noturno|aurora|neon/.test(t);
  const sb = $('meta[name=apple-mobile-web-app-status-bar-style]') || $('#statusBarStyle');
  if (sb) sb.content = dark ? 'black-translucent' : 'default';
  // Força alguns browsers a repintar a chrome
  document.documentElement.style.setProperty('color-scheme', dark ? 'dark' : 'light');
  if (t !== fxTema) { fxTema = t; spawnFx(); }
}
function spawnFx() {
  const b = $('#fx'); if (!b) return; b.innerHTML = '';
  const em = FX[temaAtual()] || FX.romantico;
  for (let i = 0; i < 14; i++) {
    const s = document.createElement('span'); s.textContent = em[i % em.length];
    s.style.left = Math.random() * 100 + '%'; s.style.fontSize = (12 + Math.random() * 20) + 'px';
    s.style.animationDuration = (12 + Math.random() * 14) + 's'; s.style.animationDelay = (-Math.random() * 20) + 's';
    s.style.setProperty('--sx', (Math.random() * 80 - 40) + 'px'); s.style.setProperty('--rot', (Math.random() * 120 - 60) + 'deg');
    b.appendChild(s);
  }
}
function confetti(n, emo) {
  const em = emo || FX[temaAtual()] || FX.romantico, cx = innerWidth / 2, cy = innerHeight * .6;
  for (let i = 0; i < (n || 26); i++) {
    const s = document.createElement('span'); s.className = 'cf'; s.textContent = em[i % em.length];
    s.style.left = cx + 'px'; s.style.top = cy + 'px';
    const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 190;
    s.style.setProperty('--dx', Math.cos(a) * d + 'px'); s.style.setProperty('--dy', (Math.sin(a) * d - 120) + 'px');
    s.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg'); s.style.fontSize = (14 + Math.random() * 16) + 'px';
    document.body.appendChild(s); setTimeout(() => s.remove(), 1500);
  }
}
function fresh(t) { const s = $('#t-' + t); if (!s) return; s.classList.remove('fresh'); void s.offsetWidth; s.classList.add('fresh'); setTimeout(() => s.classList.remove('fresh'), 1100); }

/* ===== fotos: links temporários (storage privado) ===== */
const URLS = {};
let hydrateChain = Promise.resolve();
const imgTag = (path, w) => `<img class="ph" alt="" data-p="${esc(path)}"${URLS[path] ? ` src="${esc(URLS[path].url)}"` : ''}>`;
async function signPaths(paths) {
  const need = [...new Set(paths)].filter(p => p && !(URLS[p] && Date.now() - URLS[p].t < 50 * 60e3));
  for (let i = 0; i < need.length; i += 80) {
    const { data } = await sb.storage.from('photos').createSignedUrls(need.slice(i, i + 80), 3600);
    (data || []).forEach(d => { if (d && d.signedUrl) URLS[d.path] = { url: d.signedUrl, t: Date.now() }; });
  }
}
function hydrate() {
  hydrateChain = hydrateChain.then(async () => {
    const imgs = $$('img[data-p]');
    try { await signPaths(imgs.map(i => i.dataset.p)); } catch (e) { return; }
    imgs.forEach(i => {
      const u = URLS[i.dataset.p]; if (!u || i.getAttribute('src') === u.url) { if (i.complete && i.naturalWidth) i.classList.add('ld'); return; }
      i.onload = () => i.classList.add('ld'); i.src = u.url; if (i.complete && i.naturalWidth) i.classList.add('ld');
    });
  }).catch(() => {});
}

/* ===== carregamento de dados ===== */
async function loadTable(t) {
  switch (t) {
    case 'events': S.events = await q(sb.from('events').select('*').order('day')); break;
    case 'messages': S.messages = (await q(sb.from('messages').select('*').order('created_at', { ascending: false }).limit(300))).reverse(); break;
    case 'photos': S.photos = await q(sb.from('photos').select('*').order('created_at')); break;
    case 'moods': S.moods = await q(sb.from('moods').select('*')); break;
    case 'countdowns': S.countdowns = await q(sb.from('countdowns').select('*')); break;
    case 'wishes': S.wishes = await q(sb.from('wishes').select('*').order('created_at')); break;
    case 'couple_settings': { const rows = await q(sb.from('couple_settings').select('*')); S.settings = {}; rows.forEach(r => S.settings[r.key] = r.value); break; }
    case 'shopping': try { S.shopping = await q(sb.from('shopping').select('*').order('created_at')); } catch (e) { S.shopping = []; } break;
    case 'finances': try { S.finances = await q(sb.from('finances').select('*').order('due_date')); } catch (e) { S.finances = []; } break;
    case 'documents': try { S.documents = await q(sb.from('documents').select('*').order('created_at', { ascending: false })); } catch (e) { S.documents = []; } break;
  }
}
const loadAll = () => Promise.all(['events', 'messages', 'photos', 'moods', 'countdowns', 'wishes', 'couple_settings', 'shopping', 'finances', 'documents'].map(loadTable));
async function setSetting(key, value) {
  S.settings[key] = value;
  await q(sb.from('couple_settings').upsert({ key, value }));
}

/* ===== início ===== */
function ppl2() { const a = PPL.slice(0, 2); while (a.length < 2) a.push({ id: '_', name: 'Seu amor', color: '#ff5c93', ghost: true }); return a; }
function rInicio() {
  const hj = todayStr(), h = new Date().getHours(), saud = h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const an = ANIV(), dias = an ? diffDays(hj, an) : -1;
  let o = `<div class="card hero"><div class="hello">${saud}, ${esc(firstName())}! 💕</div><div class="sub">${dataExt(hj)}</div>${dias >= 0 ? `<div class="juntos">💞 ${dias} dias juntos</div>` : ''}${especiais(hj).map(s => `<span class="tag">${s.e} ${esc(s.n)}</span>`).join('')}</div>`;
  o += `<div class="card"><h3>Como estamos hoje</h3><div class="moods">${ppl2().map(p => `<button class="mood ${p.id === ME.id ? 'mine' : ''}" data-a="humor" data-d="${hj}" data-q="${p.id}"><span class="me">${moodOf(hj, p.id) || (p.id === ME.id ? '➕' : '🤍')}</span><small>${esc(p.name)}</small></button>`).join('')}</div></div>`;
  const ms = S.messages, fx = ms.filter(m => m.pinned).pop(), ult = fx || ms[ms.length - 1];
  if (ult) o += `<div class="card clk" data-a="tab" data-t="msgs"><h3>${fx ? '📌 Mensagem fixada' : '💌 Última mensagem'}</h3><div><b>${esc(nameOf(ult.author))}:</b> ${esc(ult.body)}</div></div>`;
  o += (window.Study ? Study.homeCard() : '');
  let ag = '';
  for (let i = 0; i < 7; i++) {
    const d = addD(hj, i), es = eventsOn(d); if (!es.length) continue;
    ag += `<div class="dlabel">${i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : DIAS[parse(d).getDay()] + ' · ' + dataCurta(d).slice(0, 5)}</div>` + es.map(e => evRow(e, d)).join('');
  }
  o += `<div class="card"><h3>📅 Próximos 7 dias</h3>${ag || '<div class="empty">Nada marcado por enquanto 🌿<br><small>Toque em Agenda para criar um compromisso</small></div>'}</div>`;
  const cs = S.countdowns.filter(c => c.day >= hj).sort((a, b) => a.day.localeCompare(b.day)).slice(0, 3);
  if (cs.length) o += `<div class="card"><h3>⏳ Contagem regressiva</h3>${cs.map(contHtml).join('')}</div>`;
  const mem = S.photos.filter(f => f.day.slice(5) === hj.slice(5) && f.day.slice(0, 4) < hj.slice(0, 4));
  if (mem.length) {
    const anos = Math.max(...mem.map(f => +hj.slice(0, 4) - +f.day.slice(0, 4)));
    o += `<div class="card"><h3>🕰️ Memória do dia · há ${anos} ano${anos > 1 ? 's' : ''}</h3><div class="mem">${mem.slice(0, 6).map(f => `<button class="th" data-a="foto" data-d="${f.day}" data-id="${f.id}">${imgTag(f.thumb_path)}</button>`).join('')}</div></div>`;
  }
  $('#t-inicio').innerHTML = o;
}
function contHtml(c) {
  const n = diffDays(c.day, todayStr());
  return `<div class="cont" data-a="editCont" data-id="${c.id}"><span class="e">${esc(c.emoji || '🎯')}</span><div><b>${esc(c.title)}</b><br><small>${dataCurta(c.day)}</small></div><div class="n">${n === 0 ? 'Hoje! 🎉' : Math.abs(n)}<small>${n === 0 ? '' : n > 0 ? (n === 1 ? 'dia' : 'dias') : 'dias atrás'}</small></div></div>`;
}

/* ===== agenda ===== */
function rAgenda() {
  const y = cur.getFullYear(), m = cur.getMonth(), hj = todayStr();
  $('#mesT').textContent = `${MESES[m]} ${y}`;
  const off = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
  let g = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => `<div class="wd">${x}</div>`).join('') + '<div class="day out"></div>'.repeat(off);
  const fd = {}; S.photos.forEach(f => fd[f.day] = 1);
  let esp = '';
  for (let d = 1; d <= n; d++) {
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`, es = eventsOn(ds), sp = especiais(ds);
    const dots = es.slice(0, 4).map(e => `<i style="--c:${esc(e.color)}"></i>`).join('') + (es.length > 4 ? '+' : '');
    g += `<button class="day ${ds === hj ? 'today' : ''}" data-a="dia" data-d="${ds}"><span class="n">${d}</span><span class="dots">${dots}</span><span class="ico">${sp.length ? sp[0].e : ''}${fd[ds] ? '📸' : ''}</span></button>`;
    sp.forEach(s => esp += `<div class="spec"><span>${s.e}</span><span>${pad(d)}/${pad(m + 1)} · ${esc(s.n)}</span></div>`);
  }
  $('#grid').innerHTML = g;
  $('#espMes').innerHTML = `<h3>🎉 Datas especiais do mês</h3>${esp || '<small>Nenhuma neste mês.</small>'}`;
}

/* ===== recados ===== */
function rMsgs() {
  const ms = S.messages, pin = ms.filter(m => m.pinned).pop();
  let h = pin ? `<div class="pinned">📌 <b>${esc(nameOf(pin.author))}:</b> ${esc(pin.body)}</div>` : '', last = '';
  const ontem = addD(todayStr(), -1);
  ms.forEach(m => {
    const dt = new Date(m.created_at), ds = fmt(dt), mine = m.author === ME.id;
    if (ds !== last) { last = ds; h += `<div class="sep">${ds === todayStr() ? 'Hoje' : ds === ontem ? 'Ontem' : dataCurta(ds)}</div>`; }
    h += `<div class="msg ${mine ? 'mine' : 'theirs'}${m.id === newMsgId ? ' new' : ''}" data-a="msgOpen" data-id="${m.id}">${mine ? '' : `<small style="color:inherit;opacity:.7;font-weight:800">${esc(nameOf(m.author))}</small><br>`}${esc(m.body)}<div class="meta">${pad(dt.getHours())}:${pad(dt.getMinutes())}${mine ? (m.read_at ? ' ✓✓ lida' : ' ✓') : ''}${m.pinned ? ' 📌' : ''}</div><div class="acts"><button data-a="msgPin" data-id="${m.id}">${m.pinned ? 'Desafixar' : '📌 Fixar'}</button>${mine ? `<button data-a="msgDel" data-id="${m.id}">🗑 Apagar</button>` : ''}</div></div>`;
  });
  $('#msgList').innerHTML = h || '<div class="empty">Nenhum recado ainda.<br>Que tal um “bom dia, amor” ☀️?</div>';
  if (tab === 'msgs') markRead();
}
const unread = () => S.messages.filter(m => m.author !== ME.id && !m.read_at);
async function markRead() {
  const un = unread(); if (!un.length) return;
  const now = new Date().toISOString(); un.forEach(m => m.read_at = now); badge();
  try { await sb.rpc('mark_messages_read'); } catch (e) {}
}
function badge() { const n = unread().length, b = $('#bdg'); b.textContent = n; b.style.display = n && tab !== 'msgs' ? 'grid' : 'none'; }
async function send() {
  const t = $('#msgTxt'), v = t.value.trim(); if (!v) return;
  t.value = ''; t.style.height = 'auto';
  try {
    const { data, error } = await sb.from('messages').insert({ body: v }).select().single();
    if (error) throw error;
    if (!S.messages.some(m => m.id === data.id)) S.messages.push(data);
    newMsgId = data.id; rMsgs(); rInicio(); scrollBottom(); confetti(16, ['💌', '💗', '✨']);
  } catch (e) { t.value = v; toast('Não enviou: ' + errMsg(e)); }
}
const scrollBottom = () => setTimeout(() => {
  const box = $('#msgList');
  if (box) box.scrollTop = box.scrollHeight;
  else window.scrollTo(0, document.body.scrollHeight);
}, 60);

/* ===== fotos ===== */
function rFotos() {
  const por = {}; S.photos.forEach(f => (por[f.day] = por[f.day] || []).push(f));
  const ds = Object.keys(por).sort().reverse();
  let o = `<div class="top2"><button class="btn" data-a="addFotos" data-d="${todayStr()}">➕ Adicionar fotos</button><button class="btn alt" data-a="slideshow">▶ Slideshow</button></div>`;
  o += ds.map(d => {
    const fs = fotosDia(d), show = fs.slice(0, 6);
    return `<div class="card album"><div class="ahead" data-a="dia" data-d="${d}"><span>📅 ${dataExt(d)}</span><small>${fs.length} foto${fs.length > 1 ? 's' : ''}</small></div><div class="agrid">${show.map((f, i) => `<button class="th" data-a="foto" data-d="${d}" data-id="${f.id}">${imgTag(f.thumb_path)}${i === 5 && fs.length > 6 ? `<span class="more">+${fs.length - 5}</span>` : ''}</button>`).join('')}</div></div>`;
  }).join('');
  if (!ds.length) o += '<div class="empty card">Ainda não há fotos 📷<br>Crie o primeiro álbum de vocês!</div>';
  $('#t-fotos').innerHTML = o;
}

/* ===== casa (compras, finanças, documentos) ===== */
const SHOP_CATS = ['Mercado', 'Limpeza', 'Higiene', 'Farmácia', 'Outros'];
const FIN_CATS = ['Moradia', 'Contas', 'Alimentação', 'Transporte', 'Lazer', 'Saúde', 'Outros'];
function ownerOf(id) {
  if (!id || id === 'couple') return '💞 Casal';
  return nameOf(id);
}
function rCasa() {
  const el = $('#t-casa'); if (!el) return;
  el.innerHTML = `<div class="casa-sub">
    <button class="${casaSub === 'compras' ? 'on' : ''}" data-a="casaSub" data-v="compras">🛒 Compras</button>
    <button class="${casaSub === 'financas' ? 'on' : ''}" data-a="casaSub" data-v="financas">💰 Finanças</button>
    <button class="${casaSub === 'docs' ? 'on' : ''}" data-a="casaSub" data-v="docs">📄 Documentos</button>
  </div><div id="casaBody"></div>`;
  if (casaSub === 'compras') rCompras();
  else if (casaSub === 'financas') rFinancas();
  else rDocs();
}
function rCompras() {
  const items = S.shopping.slice().sort((a, b) => (a.done - b.done) || a.created_at.localeCompare(b.created_at));
  const pending = items.filter(x => !x.done).length;
  let o = `<div class="card"><h3>🛒 Lista de compras ${pending ? `<small>(${pending} pendente${pending > 1 ? 's' : ''})</small>` : ''}</h3>
  <div class="addrow"><input id="shopIn" maxlength="200" placeholder="Item (ex.: Leite, papel higiênico…)"><button data-a="shopAdd" aria-label="Adicionar">+</button></div>
  <div class="seg" style="margin-bottom:8px;flex-wrap:wrap">${SHOP_CATS.map(c => `<button class="chip" data-a="shopCat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
  ${items.map(it => `<div class="shop-item ${it.done ? 'done' : ''}">
    <button class="ck" data-a="shopTog" data-id="${it.id}">${it.done ? '✓' : ''}</button>
    <span class="tx">${esc(it.text)}${it.qty ? ` <small>×${esc(it.qty)}</small>` : ''}${it.category ? ` <span class="cat-chip">${esc(it.category)}</span>` : ''}</span>
    <button class="x" data-a="shopDel" data-id="${it.id}" style="opacity:.5;padding:4px 8px">✕</button>
  </div>`).join('') || '<div class="empty">Lista vazia — adicione o que falta em casa 🏠</div>'}
  ${items.some(x => x.done) ? `<div class="btns" style="margin-top:12px"><button class="btn alt" data-a="shopClearDone">Limpar comprados</button></div>` : ''}
  </div>`;
  const body = $('#casaBody'); if (body) body.innerHTML = o;
}
function rFinancas() {
  const items = S.finances.slice();
  const open = items.filter(x => !x.paid);
  const totalOpen = open.reduce((a, x) => a + (+x.amount || 0), 0);
  const totalPaid = items.filter(x => x.paid).reduce((a, x) => a + (+x.amount || 0), 0);
  let o = `<div class="card"><h3>💰 Finanças do apartamento</h3>
  <div class="summary-row"><span>A pagar</span><span class="val">R$ ${totalOpen.toFixed(2).replace('.', ',')}</span></div>
  <div class="summary-row"><span>Já pagos (mês)</span><span class="val" style="opacity:.7">R$ ${totalPaid.toFixed(2).replace('.', ',')}</span></div>
  <div class="btns"><button class="btn" data-a="finNew">➕ Novo boleto / conta</button></div></div>`;
  o += items.length ? items.map(it => {
    const due = it.due_date ? dataCurta(it.due_date) : '—';
    const late = !it.paid && it.due_date && it.due_date < todayStr();
    return `<div class="card fin-item ${it.paid ? 'paid' : ''}" style="padding:12px">
      <button class="ck" data-a="finTog" data-id="${it.id}">${it.paid ? '✓' : ''}</button>
      <div style="flex:1;min-width:0">
        <b>${esc(it.title)}</b>
        <div class="meta"><small>${esc(it.category || 'Outros')} · vence ${due}${late ? ' · <span style="color:#e5484d">atrasado</span>' : ''} · ${esc(ownerOf(it.owner))}</small></div>
      </div>
      <div class="amt">R$ ${(+it.amount || 0).toFixed(2).replace('.', ',')}</div>
      <button data-a="finEdit" data-id="${it.id}" style="opacity:.6;padding:4px 6px">✏️</button>
    </div>`;
  }).join('') : '<div class="card empty">Nenhuma conta cadastrada ainda.</div>';
  const body = $('#casaBody'); if (body) body.innerHTML = o;
}
function rDocs() {
  const items = S.documents.slice();
  const filt = window._docFilter || 'all';
  const filtered = filt === 'all' ? items : items.filter(d => (d.owner || 'couple') === filt);
  let o = `<div class="card"><h3>📄 Documentos</h3>
  <div class="seg" style="margin-bottom:10px">
    <button class="${filt === 'all' ? 'on' : ''}" data-a="docFilter" data-v="all">Todos</button>
    <button class="${filt === ME.id ? 'on' : ''}" data-a="docFilter" data-v="${ME.id}">Meu</button>
    ${partner() ? `<button class="${filt === partner().id ? 'on' : ''}" data-a="docFilter" data-v="${partner().id}">Dela/Dele</button>` : ''}
    <button class="${filt === 'couple' ? 'on' : ''}" data-a="docFilter" data-v="couple">Casal</button>
  </div>
  <div class="btns"><button class="btn" data-a="docNew">➕ Adicionar documento</button></div></div>`;
  o += filtered.length ? filtered.map(d => `<div class="card doc-item" style="padding:12px">
    <span class="ico">${d.kind === 'link' ? '🔗' : d.kind === 'pdf' ? '📑' : '📄'}</span>
    <div style="flex:1;min-width:0">
      <b>${esc(d.title)}</b>
      <div class="meta">${esc(ownerOf(d.owner))} · ${dataCurta((d.created_at || '').slice(0, 10))}${d.notes ? ' · ' + esc(d.notes) : ''}</div>
    </div>
    ${d.url ? `<a href="${esc(d.url)}" target="_blank" rel="noopener" class="btn alt" style="flex:none;padding:8px 12px;text-decoration:none">Abrir</a>` : ''}
    <button data-a="docDel" data-id="${d.id}" style="opacity:.5;padding:4px 8px">🗑</button>
  </div>`).join('') : '<div class="card empty">Nenhum documento ainda.<br>Adicione links de contratos, boletos, RG, etc.</div>';
  const body = $('#casaBody'); if (body) body.innerHTML = o;
}

/* ===== mais ===== */
function rMais() {
  const t = temaAtual(), comp = S.settings.shared_theme === '1', an = ANIV();
  const cs = S.countdowns.slice().sort((a, b) => a.day.localeCompare(b.day));
  const ds = S.wishes.filter(d => d.kind === desTab), pt = partner();
  let o = `<div class="card"><h3>⏳ Datas e contagens</h3>${cs.map(contHtml).join('') || '<small>Nenhuma ainda — cadastre viagens, aniversários…</small>'}<div class="btns"><button class="btn alt" data-a="newCont">➕ Nova contagem</button></div></div>`;
  o += `<div class="card"><h3>💘 Data de namoro</h3><div class="addrow"><input type="date" id="anivIn" value="${esc(an)}"><button data-a="anivSave" aria-label="Salvar">✓</button></div><small>Mostra “dias juntos” e mesversários no calendário.</small></div>`;
  o += `<div class="card"><h3>🗺️ Nossa lista</h3><div class="seg" style="margin-bottom:10px"><button class="${desTab === 'place' ? 'on' : ''}" data-a="desTab" data-v="place">📍 Lugares</button><button class="${desTab === 'wish' ? 'on' : ''}" data-a="desTab" data-v="wish">🎁 Desejos</button></div>
 <div class="addrow"><input id="desIn" maxlength="300" placeholder="${desTab === 'place' ? 'Lugar para visitar…' : 'Algo que queremos…'}"><button data-a="desAdd">+</button></div>
 ${ds.map(d => `<div class="des ${d.done ? 'done' : ''}"><button class="ck" data-a="desTog" data-id="${d.id}">${d.done ? '✓' : ''}</button><span class="tx">${esc(d.text)}</span><button class="x" data-a="desDel" data-id="${d.id}">✕</button></div>`).join('') || '<div class="empty">Lista vazia ✨</div>'}</div>`;
  o += `<div class="card"><h3>🎨 Aparência</h3><div class="themes">${Object.keys(TEMAS).map(k => `<button class="${t === k ? 'on' : ''}" data-a="tema" data-v="${k}"><i style="--a:${TEMAS[k][1]};--b:${TEMAS[k][2]}"></i>${TEMAS[k][0]}</button>`).join('')}</div>
 <div class="tog"><span>Usar o mesmo tema para nós dois<br><small>Desligado: cada um escolhe o seu</small></span><input type="checkbox" data-a="comp" ${comp ? 'checked' : ''}></div></div>`;
  o += `<div class="card"><h3>⚙️ Conta</h3><div class="tog"><span>Você é <b>${esc(firstName())}</b><br><small>${esc(USER ? USER.email : '')}</small></span></div>
 <div class="tog"><span>${pt ? `Parceiro(a): <b>${esc(pt.name)}</b> ✓` : '<small>Seu amor ainda não criou a conta.</small>'}</span></div>
 <small>📲 Para instalar: iPhone → Safari → Compartilhar → “Adicionar à Tela de Início”. Android → Chrome ⋮ → “Instalar app”.</small>
 <div class="btns"><button class="btn alt" data-a="newPass">Trocar senha</button><button class="btn alt" data-a="sair">Sair</button></div></div>`;
  $('#t-mais').innerHTML = o;
}

function renderAll() {
  applyTema(); $('#meBtn').textContent = (firstName() || '?')[0].toUpperCase();
  const names = ppl2().map(p => p.name); $('#ttl').textContent = names.join(' & ');
  const an = ANIV(), dias = an ? diffDays(todayStr(), an) : -1; $('#juntos').textContent = dias >= 0 ? `💞 ${dias} dias juntos` : '';
  rInicio(); rAgenda(); rMsgs(); rFotos(); rCasa();
  if (!document.activeElement || document.activeElement.id !== 'desIn') rMais();
  badge(); hydrate();
  if (window.Study) Study.refreshIfOpen();
}

/* ===== sheets ===== */
function sheet(html, st) { sheetState = st || null; $('#sheetBody').innerHTML = html; $('#ov').classList.add('on'); document.body.classList.add('noscroll'); hydrate(); }
function closeSheet() { $('#ov').classList.remove('on'); sheetState = null; document.body.classList.remove('noscroll'); }
function openDay(ds, keep) {
  const evs = eventsOn(ds), sp = especiais(ds), fs = fotosDia(ds), sc = keep ? $('#sheetBody').scrollTop : 0;
  sheet(`<h2 style="text-transform:capitalize">${dataExt(ds)}</h2>${sp.map(s => `<span class="tag" style="background:var(--line);color:var(--accent)">${s.e} ${esc(s.n)}</span>`).join('')}
 <h3 style="margin-top:14px">Humor do dia</h3><div class="moods">${ppl2().map(p => `<button class="mood ${p.id === ME.id ? 'mine' : ''}" data-a="humor" data-d="${ds}" data-q="${p.id}" data-day="1"><span class="me">${moodOf(ds, p.id) || (p.id === ME.id ? '➕' : '🤍')}</span><small>${esc(p.name)}</small></button>`).join('')}</div>
 <h3 style="margin-top:16px">Compromissos</h3>${evs.map(e => evRow(e, ds)).join('') || '<small>Nada marcado neste dia.</small>'}
 <div class="btns"><button class="btn" data-a="novoEv" data-d="${ds}">➕ Compromisso</button></div>
 <h3 style="margin-top:18px">Fotos <small>(${fs.length}/20)</small></h3>
 ${fs.length ? `<div class="agrid">${fs.map(f => `<button class="th" data-a="foto" data-d="${ds}" data-id="${f.id}">${imgTag(f.thumb_path)}</button>`).join('')}</div>` : '<small>Sem fotos neste dia.</small>'}
 <div class="btns"><button class="btn alt" data-a="addFotos" data-d="${ds}">📷 Adicionar fotos</button></div>`, { type: 'day', ds });
  if (keep) $('#sheetBody').scrollTop = sc;
}
function openHumor(ds, day) {
  sheet(`<h2>Como você está?</h2><div class="emgrid">${HUMORES.map(e => `<button data-a="setHumor" data-e="${e}" data-d="${ds}" data-day="${day || ''}">${e}</button>`).join('')}</div><div class="btns"><button class="btn alt" data-a="setHumor" data-e="" data-d="${ds}" data-day="${day || ''}">Limpar</button></div>`, { type: 'humor' });
}
async function setHumor(ds, e, day) {
  const prev = S.moods.slice();
  S.moods = S.moods.filter(x => !(x.day === ds && x.user_id === ME.id));
  try {
    if (e) { const o = { day: ds, user_id: ME.id, emoji: e }; S.moods.push(o); const { error } = await sb.from('moods').upsert(o, { onConflict: 'day,user_id' }); if (error) throw error; }
    else { const { error } = await sb.from('moods').delete().eq('day', ds).eq('user_id', ME.id); if (error) throw error; }
  } catch (er) { S.moods = prev; toast(errMsg(er)); }
  if (day) openDay(ds); else closeSheet();
  renderAll();
}

function openEvento(ev, ds) {
  const pp = ppl2();
  const e = ev || { id: '', title: '', day: ds || todayStr(), start_time: '', end_time: '', place: '', notes: '', owner: ME.id, color: ME.color || CORES[0], recurrence: 'none', kind: 'event' };
  EVF = { id: e.id, owner: e.owner || 'both', color: e.color, corManual: !!ev, kind: e.kind || 'event' };
  const opt = (v, t, sel) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${t}</option>`;
  sheet(`<h2>${ev ? 'Editar' : 'Novo'} compromisso ${EVF.kind === 'study' ? '<span class="kindtag">📚 estudo</span>' : ''}</h2>
 <label>Título</label><input id="fT" maxlength="200" value="${esc(e.title)}" placeholder="Ex.: Jantar no japonês 🍣">
 <label>Data</label><input type="date" id="fD" value="${esc(String(e.day).slice(0, 10))}">
 <div class="row"><div><label>Início</label><input type="time" id="fI" value="${esc(hhmm(e.start_time))}"></div><div><label>Fim</label><input type="time" id="fF" value="${esc(hhmm(e.end_time))}"></div></div>
 <label>Local</label><input id="fL" maxlength="200" value="${esc(e.place)}" placeholder="Onde?">
 <label>Notas</label><textarea id="fN" rows="2" maxlength="1000">${esc(e.notes)}</textarea>
 <label>De quem é?</label><div class="seg" id="fDono">${pp.map(p => `<button class="${EVF.owner === p.id ? 'on' : ''}" data-a="dono" data-v="${p.id}">${esc(p.name)}</button>`).join('')}<button class="${EVF.owner === 'both' ? 'on' : ''}" data-a="dono" data-v="both">💞 Nós dois</button></div>
 <label>Cor</label><div class="sw" id="fCor">${CORES.map(c => `<button class="s ${c === e.color ? 'on' : ''}" style="--c:${c}" data-a="cor" data-v="${c}"></button>`).join('')}<input type="color" id="fCorC" value="${/^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#ff5c93'}"></div>
 <label>Repetir</label><select id="fR">${opt('none', 'Não repete', e.recurrence)}${opt('weekly', 'Toda semana', e.recurrence)}${opt('monthly', 'Todo mês', e.recurrence)}${opt('yearly', 'Todo ano', e.recurrence)}</select>
 <div class="btns"><button class="btn" data-a="salvarEv">Salvar</button>${ev ? `<button class="btn danger" data-a="delEv" data-id="${ev.id}">Excluir</button>` : ''}</div>`, { type: 'form' });
}
function markCor() { $$('#fCor .s').forEach(b => b.classList.toggle('on', b.dataset.v === EVF.cor)); if (/^#[0-9a-f]{6}$/i.test(EVF.cor)) $('#fCorC').value = EVF.cor; }
const corDoDono = id => { if (id === 'both') return COR_JUNTOS; const p = PPL.find(x => x.id === id); return (p && p.color) || CORES[0]; };
async function salvarEv(btn) {
  const t = $('#fT').value.trim(), d = $('#fD').value; if (!t || !d) return toast('Preencha título e data');
  const o = { title: t, day: d, start_time: $('#fI').value || null, end_time: $('#fF').value || null, place: $('#fL').value.trim(), notes: $('#fN').value.trim(), owner: EVF.owner === 'both' ? null : EVF.owner, color: EVF.cor, recurrence: $('#fR').value, kind: EVF.kind };
  btn.disabled = true;
  try {
    const { data, error } = EVF.id ? await sb.from('events').update(o).eq('id', EVF.id).select().single() : await sb.from('events').insert(o).select().single();
    if (error) throw error;
    S.events = S.events.filter(x => x.id !== data.id).concat(data); closeSheet(); renderAll(); confetti(22); toast('Compromisso salvo 📅');
  } catch (e) { btn.disabled = false; toast(errMsg(e)); }
}

/* ===== fotos: envio e visualizador ===== */
function openUpload(ds) {
  sheet(`<h2>📷 Adicionar fotos</h2><label>Dia</label><input type="date" id="uD" value="${esc(ds)}"><label>Legenda (opcional)</label><input id="uL" maxlength="200" placeholder="Um dia perfeito…"><label>Fotos</label><input type="file" id="uF" accept="image/*" multiple><div class="btns"><button class="btn" data-a="doUpload">Enviar</button></div><small>As fotos são reduzidas automaticamente. Máx. 20 por dia.</small>`, { type: 'form' });
}
function loadImg(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Não consegui ler essa imagem')); };
    img.src = url;
  });
}
function toBlob(img, max, qual) {
  return new Promise((res, rej) => {
    const k = Math.min(1, max / Math.max(img.width, img.height)), w = Math.round(img.width * k), h = Math.round(img.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
    c.toBlob(b => b ? res(b) : rej(new Error('Falha ao comprimir a imagem')), 'image/jpeg', qual);
  });
}
async function doUpload(btn) {
  const files = [...$('#uF').files], ds = $('#uD').value, leg = $('#uL').value.trim();
  if (!files.length || !ds) return toast('Escolha o dia e as fotos');
  const rest = 20 - fotosDia(ds).length; if (rest <= 0) return toast('Esse dia já tem 20 fotos');
  let fs = files; if (fs.length > rest) { toast(`Só cabem mais ${rest} foto(s) nesse dia`); fs = fs.slice(0, rest); await sleep(1200); }
  btn.disabled = true; closeSheet(); let ok = 0; const bk = sb.storage.from('photos');
  for (let i = 0; i < fs.length; i++) {
    try {
      toast(`Enviando ${i + 1}/${fs.length}… 📸`, true);
      const img = await loadImg(fs[i]), full = await toBlob(img, 1600, .82), th = await toBlob(img, 480, .75);
      const id = crypto.randomUUID(), path = `${ds}/${id}.jpg`, tp = `${ds}/${id}_t.jpg`;
      let r = await bk.upload(path, full, { contentType: 'image/jpeg' }); if (r.error) throw r.error;
      r = await bk.upload(tp, th, { contentType: 'image/jpeg' }); if (r.error) { await bk.remove([path]); throw r.error; }
      const { data, error } = await sb.from('photos').insert({ day: ds, path, thumb_path: tp, caption: leg }).select().single();
      if (error) { await bk.remove([path, tp]); throw error; }
      if (!S.photos.some(p => p.id === data.id)) S.photos.push(data); ok++; renderAll();
    } catch (e) { toast('Erro: ' + errMsg(e)); await sleep(1800); }
  }
  if (ok) confetti(30, ['📸', '💖', '✨']);
  toast(ok ? `${ok} foto${ok > 1 ? 's' : ''} salva${ok > 1 ? 's' : ''} 💕` : 'Nenhuma foto enviada');
}
const LB = { list: [], i: 0, t: null };
function openLB(list, i) { LB.list = list; LB.i = i; $('#lb').classList.add('on'); showLB(); }
async function showLB() {
  const f = LB.list[LB.i]; if (!f) return closeLB();
  const im = $('#lbImg'); im.classList.remove('z'); void im.offsetWidth; im.classList.add('z');
  $('#lbCnt').textContent = `${LB.i + 1} / ${LB.list.length}`;
  $('#lbCap').innerHTML = `<small style="color:#ccc">${dataCurta(f.day)} · ${esc(nameOf(f.author))}</small><div>${esc(f.caption)}</div>`;
  const idx = LB.i; im.removeAttribute('src');
  try { await signPaths([f.path]); } catch (e) { return; }
  if (idx === LB.i && URLS[f.path]) im.src = URLS[f.path].url;
}
function closeLB() { stopSlide(); $('#lb').classList.remove('on'); }
const lbMove = n => { if (!LB.list.length) return; LB.i = (LB.i + n + LB.list.length) % LB.list.length; showLB(); };
function stopSlide() { clearInterval(LB.t); LB.t = null; $('#lbPlay').textContent = '▶ Slides'; }
function toggleSlide() { if (LB.t) return stopSlide(); $('#lbPlay').textContent = '⏸ Pausar'; LB.t = setInterval(() => lbMove(1), 3500); }
let tx = 0;
$('#lb').addEventListener('touchstart', e => tx = e.touches[0].clientX, { passive: true });
$('#lb').addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) lbMove(dx < 0 ? 1 : -1); }, { passive: true });

/* ===== ações (data-a) ===== */
const A = {
  forgot: async () => {
    const email = $('#emIn').value.trim(); if (!email) return setLoginMsg('Digite seu e-mail acima primeiro.');
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    setLoginMsg(error ? errMsg(error) : 'Enviamos um link para o seu e-mail 💌', !error);
  },
  tab: d => setTab(d.t),
  mes: d => { const n = +d.n; if (n === 0) { cur = new Date(); cur.setDate(1); } else cur.setMonth(cur.getMonth() + n); rAgenda(); },
  dia: d => openDay(d.d),
  novoEv: d => openEvento(null, d.d),
  ev: d => openEvento(S.events.find(e => e.id === d.id), d.d),
  dono: d => { EVF.owner = d.v; $$('#fDono button').forEach(b => b.classList.toggle('on', b.dataset.v === EVF.owner)); if (!EVF.corManual) { EVF.cor = corDoDono(EVF.owner); markCor(); } },
  cor: d => { EVF.cor = d.v; EVF.corManual = true; markCor(); },
  salvarEv: (d, el) => salvarEv(el),
  delEv: async d => {
    if (!await dlg({ title: 'Excluir compromisso?', text: 'Isso remove para vocês dois.', ok: 'Excluir', danger: true })) return;
    try { const { error } = await sb.from('events').delete().eq('id', d.id); if (error) throw error; S.events = S.events.filter(e => e.id !== d.id); closeSheet(); renderAll(); toast('Excluído'); } catch (e) { toast(errMsg(e)); }
  },
  humor: d => { if (d.q !== ME.id) return; openHumor(d.d, d.day); },
  setHumor: d => setHumor(d.d, d.e, d.day),
  send: () => send(),
  emoji: d => { const t = $('#msgTxt'); t.value += d.e; t.focus(); },
  msgOpen: (d, el, e) => { if (e.target.closest('.acts')) return; el.classList.toggle('open'); },
  msgPin: async d => {
    const m = S.messages.find(x => x.id === d.id), flag = !m.pinned; S.messages.forEach(x => x.pinned = false); m.pinned = flag; rMsgs(); rInicio();
    try { const { error } = await sb.rpc('set_pinned', { p_id: d.id, p_flag: flag }); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  msgDel: async d => {
    if (!await dlg({ title: 'Apagar recado?', ok: 'Apagar', danger: true })) return;
    S.messages = S.messages.filter(x => x.id !== d.id); rMsgs(); rInicio();
    try { const { error } = await sb.from('messages').delete().eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  addFotos: d => openUpload(d.d),
  doUpload: (d, el) => doUpload(el),
  foto: d => { const l = fotosDia(d.d); openLB(l, Math.max(0, l.findIndex(f => f.id === d.id))); },
  slideshow: () => { if (!S.photos.length) return toast('Adicione fotos primeiro 📷'); const l = S.photos.slice().sort(() => Math.random() - .5); openLB(l, 0); toggleSlide(); },
  lbClose: closeLB, lbPrev: () => lbMove(-1), lbNext: () => lbMove(1), lbPlay: toggleSlide,
  lbEdit: async () => {
    const f = LB.list[LB.i]; const v = await dlg({ title: 'Legenda da foto', input: f.caption, ok: 'Salvar' }); if (v == null) return;
    f.caption = v.trim(); showLB(); rFotos(); hydrate();
    try { const { error } = await sb.from('photos').update({ caption: f.caption }).eq('id', f.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  lbDel: async () => {
    const f = LB.list[LB.i]; if (!await dlg({ title: 'Excluir esta foto?', text: 'Ela some para vocês dois.', ok: 'Excluir', danger: true })) return;
    try {
      const { error } = await sb.from('photos').delete().eq('id', f.id); if (error) throw error;
      sb.storage.from('photos').remove([f.path, f.thumb_path]).catch(() => {});
      S.photos = S.photos.filter(x => x.id !== f.id); LB.list.splice(LB.i, 1);
      if (!LB.list.length) closeLB(); else { LB.i = Math.min(LB.i, LB.list.length - 1); showLB(); }
      renderAll(); if (sheetState && sheetState.type === 'day') openDay(sheetState.ds, true);
    } catch (e) { toast(errMsg(e)); }
  },
  newCont: () => openCont(null),
  editCont: d => openCont(S.countdowns.find(c => c.id === d.id)),
  salvarCont: async (d, el) => {
    const t = $('#cT').value.trim(), dt = $('#cD').value; if (!t || !dt) return toast('Preencha nome e data');
    el.disabled = true;
    const o = { title: t, day: dt, emoji: $('#cE').value.trim() || '🎯' };
    try {
      const { data, error } = d.id ? await sb.from('countdowns').update(o).eq('id', d.id).select().single() : await sb.from('countdowns').insert(o).select().single();
      if (error) throw error; S.countdowns = S.countdowns.filter(c => c.id !== data.id).concat(data); closeSheet(); renderAll();
    } catch (e) { el.disabled = false; toast(errMsg(e)); }
  },
  delCont: async d => { try { const { error } = await sb.from('countdowns').delete().eq('id', d.id); if (error) throw error; S.countdowns = S.countdowns.filter(c => c.id !== d.id); closeSheet(); renderAll(); } catch (e) { toast(errMsg(e)); } },
  anivSave: async () => { const v = $('#anivIn').value; try { await setSetting('anniversary', v); renderAll(); toast(v ? 'Data salva 💘' : 'Data removida'); } catch (e) { toast(errMsg(e)); } },
  desTab: d => { desTab = d.v; rMais(); },
  desAdd: async () => {
    const i = $('#desIn'), v = i.value.trim(); if (!v) return; i.value = '';
    try { const { data, error } = await sb.from('wishes').insert({ text: v, kind: desTab }).select().single(); if (error) throw error; if (!S.wishes.some(w => w.id === data.id)) S.wishes.push(data); rMais(); } catch (e) { toast(errMsg(e)); }
  },
  desTog: async d => {
    const x = S.wishes.find(y => y.id === d.id); x.done = !x.done; rMais();
    try { const { error } = await sb.from('wishes').update({ done: x.done }).eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  desDel: async d => {
    S.wishes = S.wishes.filter(y => y.id !== d.id); rMais();
    try { const { error } = await sb.from('wishes').delete().eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  tema: async d => {
    try {
      if (S.settings.shared_theme === '1') await setSetting('theme', d.v);
      else { ls.set('tema', d.v); ME.theme = d.v; const { error } = await sb.from('profiles').update({ theme: d.v }).eq('id', ME.id); if (error) throw error; }
    } catch (e) { toast(errMsg(e)); }
    applyTema(); rMais();
  },
  comp: async (d, el) => {
    const on = el.checked;
    try { if (on) await setSetting('theme', temaAtual()); await setSetting('shared_theme', on ? '1' : '0'); toast(on ? 'Tema compartilhado 💞' : 'Cada um com seu tema'); } catch (e) { toast(errMsg(e)); }
    applyTema(); rMais();
  },
  newPass: () => openNewPass(),
  savePass: async (d, el) => {
    const a = $('#npA').value, b = $('#npB').value;
    if (a.length < 6) return toast('Use pelo menos 6 caracteres'); if (a !== b) return toast('As senhas não conferem');
    el.disabled = true;
    const { error } = await sb.auth.updateUser({ password: a });
    el.disabled = false; if (error) return toast(errMsg(error));
    closeSheet(); toast('Senha alterada 🔐');
  },
  // —— Casa ——
  casaSub: d => { casaSub = d.v; rCasa(); },
  shopAdd: async () => {
    const i = $('#shopIn'), v = (i && i.value || '').trim(); if (!v) return;
    const cat = window._shopCat || '';
    i.value = '';
    try {
      const { data, error } = await sb.from('shopping').insert({ text: v, category: cat, done: false }).select().single();
      if (error) throw error;
      if (!S.shopping.some(x => x.id === data.id)) S.shopping.push(data);
      rCompras(); toast('Adicionado 🛒');
    } catch (e) { toast(errMsg(e)); }
  },
  shopCat: (d, el) => {
    window._shopCat = d.v;
    $$('[data-a=shopCat]').forEach(b => b.classList.toggle('on', b.dataset.v === d.v));
  },
  shopTog: async d => {
    const x = S.shopping.find(y => y.id === d.id); if (!x) return;
    x.done = !x.done; rCompras();
    try { const { error } = await sb.from('shopping').update({ done: x.done }).eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  shopDel: async d => {
    S.shopping = S.shopping.filter(y => y.id !== d.id); rCompras();
    try { const { error } = await sb.from('shopping').delete().eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  shopClearDone: async () => {
    if (!await dlg({ title: 'Limpar itens comprados?', ok: 'Limpar', danger: true })) return;
    const ids = S.shopping.filter(x => x.done).map(x => x.id);
    S.shopping = S.shopping.filter(x => !x.done); rCompras();
    try { for (const id of ids) await sb.from('shopping').delete().eq('id', id); } catch (e) { toast(errMsg(e)); }
  },
  finNew: () => openFin(null),
  finEdit: d => openFin(S.finances.find(x => x.id === d.id)),
  finTog: async d => {
    const x = S.finances.find(y => y.id === d.id); if (!x) return;
    x.paid = !x.paid; rFinancas();
    try { const { error } = await sb.from('finances').update({ paid: x.paid }).eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  salvarFin: async (d, el) => {
    const title = ($('#fTitle') || {}).value?.trim(), amount = +(($('#fAmt') || {}).value || 0);
    const due = ($('#fDue') || {}).value || null, cat = ($('#fCat') || {}).value || 'Outros';
    const owner = ($('#fOwner') || {}).value || 'couple', notes = ($('#fNotes') || {}).value?.trim() || '';
    if (!title || !(amount > 0)) return toast('Preencha título e valor');
    el.disabled = true;
    const o = { title, amount, due_date: due, category: cat, owner, notes, paid: false };
    try {
      let data;
      if (d.id) {
        const { data: up, error } = await sb.from('finances').update(o).eq('id', d.id).select().single();
        if (error) throw error; data = up;
        S.finances = S.finances.filter(x => x.id !== data.id).concat(data);
      } else {
        const { data: ins, error } = await sb.from('finances').insert(o).select().single();
        if (error) throw error; data = ins;
        if (!S.finances.some(x => x.id === data.id)) S.finances.push(data);
      }
      closeSheet(); rFinancas(); toast('Salvo 💰');
    } catch (e) { el.disabled = false; toast(errMsg(e)); }
  },
  delFin: async d => {
    if (!await dlg({ title: 'Excluir esta conta?', ok: 'Excluir', danger: true })) return;
    S.finances = S.finances.filter(x => x.id !== d.id); closeSheet(); rFinancas();
    try { const { error } = await sb.from('finances').delete().eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  docFilter: d => { window._docFilter = d.v; rDocs(); },
  docNew: () => openDoc(),
  docDel: async d => {
    if (!await dlg({ title: 'Excluir documento?', ok: 'Excluir', danger: true })) return;
    S.documents = S.documents.filter(x => x.id !== d.id); rDocs();
    try { const { error } = await sb.from('documents').delete().eq('id', d.id); if (error) throw error; } catch (e) { toast(errMsg(e)); }
  },
  salvarDoc: async (d, el) => {
    const title = ($('#dTitle') || {}).value?.trim(), url = ($('#dUrl') || {}).value?.trim() || '';
    const owner = ($('#dOwner') || {}).value || 'couple', notes = ($('#dNotes') || {}).value?.trim() || '';
    if (!title) return toast('Informe o título');
    el.disabled = true;
    const o = { title, url, owner, notes, kind: url ? 'link' : 'note' };
    try {
      const { data, error } = await sb.from('documents').insert(o).select().single();
      if (error) throw error;
      if (!S.documents.some(x => x.id === data.id)) S.documents.unshift(data);
      closeSheet(); rDocs(); toast('Documento salvo 📄');
    } catch (e) { el.disabled = false; toast(errMsg(e)); }
  },
  sair: async () => { if (!await dlg({ title: 'Sair deste aparelho?', ok: 'Sair' })) return; await sb.auth.signOut(); location.reload(); }
};
function openFin(f) {
  const pt = partner();
  sheet(`<h2>${f ? 'Editar' : 'Nova'} conta / boleto</h2>
  <label>Título</label><input id="fTitle" maxlength="120" value="${esc(f ? f.title : '')}" placeholder="Aluguel, luz, internet…">
  <div class="row"><div><label>Valor (R$)</label><input id="fAmt" type="number" step="0.01" min="0" inputmode="decimal" value="${f ? f.amount : ''}"></div>
  <div><label>Vencimento</label><input type="date" id="fDue" value="${f && f.due_date ? esc(f.due_date) : ''}"></div></div>
  <label>Categoria</label><select id="fCat">${FIN_CATS.map(c => `<option ${f && f.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
  <label>Quem paga / de quem é</label><select id="fOwner">
    <option value="couple" ${!f || f.owner === 'couple' || !f.owner ? 'selected' : ''}>💞 Casal</option>
    <option value="${ME.id}" ${f && f.owner === ME.id ? 'selected' : ''}>${esc(firstName())} (eu)</option>
    ${pt ? `<option value="${pt.id}" ${f && f.owner === pt.id ? 'selected' : ''}>${esc(pt.name)}</option>` : ''}
  </select>
  <label>Observações</label><input id="fNotes" maxlength="300" value="${esc(f ? f.notes || '' : '')}" placeholder="Opcional">
  <div class="btns"><button class="btn" data-a="salvarFin" data-id="${f ? f.id : ''}">Salvar</button>${f ? `<button class="btn danger" data-a="delFin" data-id="${f.id}">Excluir</button>` : ''}</div>`, { type: 'form' });
}
function openDoc() {
  const pt = partner();
  sheet(`<h2>📄 Novo documento</h2>
  <label>Título</label><input id="dTitle" maxlength="120" placeholder="Contrato de aluguel, RG, apólice…">
  <label>Link (Google Drive, iCloud, site…)</label><input id="dUrl" type="url" placeholder="https://…">
  <label>Pertence a</label><select id="dOwner">
    <option value="couple">💞 Casal</option>
    <option value="${ME.id}">${esc(firstName())} (eu)</option>
    ${pt ? `<option value="${pt.id}">${esc(pt.name)}</option>` : ''}
  </select>
  <label>Observações</label><input id="dNotes" maxlength="300" placeholder="Opcional">
  <div class="btns"><button class="btn" data-a="salvarDoc">Salvar</button></div>`, { type: 'form' });
}
function openCont(c) {
  sheet(`<h2>${c ? 'Editar' : 'Nova'} contagem</h2><div class="row"><div style="flex:0 0 80px"><label>Emoji</label><input id="cE" value="${esc(c ? c.emoji : '✈️')}" style="text-align:center;font-size:22px"></div><div><label>Nome</label><input id="cT" maxlength="120" value="${esc(c ? c.title : '')}" placeholder="Viagem pra praia"></div></div><label>Data</label><input type="date" id="cD" value="${c ? esc(c.day) : todayStr()}"><div class="btns"><button class="btn" data-a="salvarCont" data-id="${c ? c.id : ''}">Salvar</button>${c ? `<button class="btn danger" data-a="delCont" data-id="${c.id}">Excluir</button>` : ''}</div>`, { type: 'form' });
}
function openNewPass() {
  sheet(`<h2>🔐 Nova senha</h2><label>Nova senha</label><input type="password" id="npA" autocomplete="new-password" placeholder="Mínimo 6 caracteres"><label>Repita a senha</label><input type="password" id="npB" autocomplete="new-password"><div class="btns"><button class="btn" data-a="savePass">Salvar</button></div>`, { type: 'form' });
}
document.addEventListener('click', e => {
  if (e.target.id === 'ov') { closeSheet(); return; }
  const el = e.target.closest('[data-a]'); if (!el) return;
  const fn = A[el.dataset.a]; if (fn) fn(el.dataset, el, e);
});
document.addEventListener('input', e => {
  if (e.target.id === 'fCorC') { EVF.cor = e.target.value; EVF.corManual = true; markCor(); }
  if (e.target.id === 'msgTxt') { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'desIn') A.desAdd();
  if (e.target.id === 'shopIn') A.shopAdd();
  if (e.target.id === 'msgTxt' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); send(); }
});
$('#emo').innerHTML = EMO.map(e => `<button data-a="emoji" data-e="${e}">${e}</button>`).join('');

function setTab(t) {
  tab = t; fresh(t);
  $$('.tab').forEach(s => s.classList.toggle('on', s.id === 't-' + t));
  $$('nav button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('#fab').classList.toggle('on', t === 'agenda');
  if (t === 'msgs') { markRead(); scrollBottom(); } else window.scrollTo(0, 0);
  if (t === 'estudos' && window.Study) Study.open();
  if (t === 'casa') rCasa();
  badge();
}

/* ===== tempo real ===== */
const RT_TABLES = ['events', 'messages', 'photos', 'moods', 'countdowns', 'wishes', 'couple_settings', 'study_sessions', 'shopping', 'finances', 'documents'];
const dirty = new Set(); let rtTimer;
function queue(t) { dirty.add(t); clearTimeout(rtTimer); rtTimer = setTimeout(flush, 300); }
async function flush() {
  const ts = [...dirty]; dirty.clear();
  try {
    const before = new Set(S.messages.map(m => m.id));
    await Promise.all(ts.filter(t => t !== 'study_sessions').map(loadTable));
    const novas = S.messages.filter(m => !before.has(m.id) && m.author !== ME.id);
    if (novas.length) { newMsgId = novas[novas.length - 1].id; toast(`💌 Novo recado de ${nameOf(novas[novas.length - 1].author)}`); if (navigator.vibrate) navigator.vibrate(120); }
    renderAll();
    if (sheetState && sheetState.type === 'day') openDay(sheetState.ds, true);
    if (ts.includes('study_sessions') && window.Study) Study.onRealtime();
    if (tab === 'msgs' && novas.length) scrollBottom();
  } catch (e) { /* tenta de novo no próximo evento */ }
}
function subscribe() {
  if (rtChannel) sb.removeChannel(rtChannel);
  let c = sb.channel('app-changes');
  RT_TABLES.forEach(t => { c = c.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => queue(t)); });
  rtChannel = c.subscribe();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && ME) { RT_TABLES.forEach(t => dirty.add(t)); clearTimeout(rtTimer); rtTimer = setTimeout(flush, 100); } });

/* ===== login / inicialização ===== */
function setLoginMsg(t, ok) { const e = $('#loginErr'); e.textContent = t || ''; e.style.color = ok ? '#2e9e5b' : ''; }
function showLogin(msg) { $('#login').classList.add('on'); applyTema(); if (msg) setLoginMsg(msg); }
async function enter(user) {
  USER = user;
  const profs = await q(sb.from('profiles').select('*'));
  PPL = profs.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  ME = PPL.find(p => p.id === user.id);
  if (!ME) { await sb.auth.signOut(); showLogin('Este e-mail não tem acesso ao app.'); return false; }
  await loadAll();
  $('#login').classList.remove('on'); applyTema(); renderAll(); fresh('inicio');
  if (especiais(todayStr()).length) setTimeout(() => confetti(34, ['🎉', '💖', '✨', '🎊']), 700);
  subscribe();
  if (window.Study) Study.preload();
  return true;
}
async function doLogin(ev) {
  ev.preventDefault();
  const email = $('#emIn').value.trim(), pw = $('#pwIn').value;
  if (!email || !pw) return setLoginMsg('Digite e-mail e senha.');
  const btn = $('#loginBtn'); btn.disabled = true; setLoginMsg('Entrando…', true);
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password: pw });
    if (error) throw error;
    setLoginMsg('');
    await enter(data.user);
  } catch (e) { setLoginMsg(errMsg(e)); }
  btn.disabled = false;
}
async function boot() {
  $('#loginForm').addEventListener('submit', doLogin);
  if (!sb) { $('#loginForm').style.display = 'none'; document.querySelector('#login .link').style.display = 'none'; $('#setupMsg').style.display = 'block'; showLogin(); return; }
  sb.auth.onAuthStateChange(ev => {
    if (ev === 'SIGNED_OUT' && ME) setTimeout(() => location.reload(), 0);
    if (ev === 'PASSWORD_RECOVERY') setTimeout(() => openNewPass(), 400);
  });
  try {
    const { data } = await sb.auth.getSession();
    if (data && data.session) { if (!await enter(data.session.user)) return; }
    else showLogin();
  } catch (e) { showLogin(errMsg(e)); }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
window.addEventListener('unhandledrejection', e => { if (ME) toast(errMsg(e.reason)); });
window.addEventListener('DOMContentLoaded', boot);
