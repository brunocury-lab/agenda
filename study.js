'use strict';
/* ==========================================================================
   Área de estudos (ENEM e concursos) com IA — usa a função "gemini" do Supabase.
   Depende de app.js (sb, ME, S, A, sheet, toast, ...)
   ========================================================================== */
const Study = (() => {
  const ENEM_SUBJ = ['Português', 'Literatura', 'Inglês', 'Espanhol', 'Matemática', 'Física', 'Química', 'Biologia', 'História', 'Geografia', 'Filosofia', 'Sociologia', 'Atualidades'];
  const CONC_SUBJ = ['Língua Portuguesa', 'Raciocínio Lógico', 'Matemática', 'Informática', 'Direito Constitucional', 'Direito Administrativo', 'Direito Penal', 'Direito Processual Penal', 'Direito Civil', 'Direito Tributário', 'Legislação', 'Administração Pública', 'Contabilidade', 'Atualidades', 'Ética no Serviço Público', 'Inglês'];
  const BANCAS = ['CEBRASPE (CESPE)', 'FGV', 'FCC', 'VUNESP', 'CESGRANRIO', 'IBFC', 'Quadrix', 'IDECAN', 'AOCP'];
  const TIPO_EMO = { teoria: '📖', questoes: '✏️', revisao: '🔁', redacao: '📝', simulado: '🎯' };
  const COR_ESTUDO = '#8e5bf0';
  const SUBS = [['painel', '📊 Painel'], ['questoes', '✏️ Questões'], ['tutor', '🤖 Tutor'], ['redacao', '📝 Redação'], ['plano', '🗓️ Plano']];

  const ST = {
    loaded: false, loading: null, profile: null, sessions: [], attempts: [], chats: [], essays: [],
    sub: 'painel', busy: null,
    quizCfg: { kind: '', subject: '', topic: '', banca: '', difficulty: 'medio', n: 5 }, quiz: null, mkView: false, mkFilter: '',
    chat: null, essayCfg: { kind: 'enem', theme: '', ctx: '', text: '' }, essayView: null,
    planCfg: { weeks: 2, start: '', time: '19:00' }, plan: null, spf: null
  };
  const sinceStr = () => addD(todayStr(), -120);

  /* ---------- IA ---------- */
  async function ai(task, payload) {
    const { data, error } = await sb.functions.invoke('gemini', { body: { task, ...payload } });
    if (error) {
      let m = error.message || 'Falha ao falar com a IA.';
      try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) {}
      throw new Error(m);
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  const profilePayload = () => (ST.profile ? { goal: ST.profile.goal, banca: ST.profile.banca, cargo: ST.profile.cargo, exam_date: ST.profile.exam_date || '' } : {});

  /* ---------- markdown leve (seguro: escapa antes) ---------- */
  function inline(s) {
    return s.replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1<i>$2</i>');
  }
  function md(src) {
    const parts = esc(src).split(/```/); let out = '';
    parts.forEach((blk, idx) => {
      if (idx % 2) { out += '<pre>' + blk.replace(/^[\w-]*\n/, '') + '</pre>'; return; }
      let list = null, para = [];
      const flushP = () => { if (para.length) { out += '<p>' + inline(para.join('<br>')) + '</p>'; para = []; } };
      const flushL = () => { if (list) { out += `</${list}>`; list = null; } };
      blk.split('\n').forEach(line => {
        let m;
        if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { flushP(); if (list !== 'ul') { flushL(); out += '<ul>'; list = 'ul'; } out += '<li>' + inline(m[1]) + '</li>'; }
        else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flushP(); if (list !== 'ol') { flushL(); out += '<ol>'; list = 'ol'; } out += '<li>' + inline(m[1]) + '</li>'; }
        else if ((m = line.match(/^\s*#{1,4}\s*(.+)/))) { flushP(); flushL(); out += '<h4>' + inline(m[1]) + '</h4>'; }
        else if (!line.trim()) { flushP(); flushL(); }
        else { flushL(); para.push(line); }
      });
      flushP(); flushL();
    });
    return out;
  }

  /* ---------- dados ---------- */
  async function load() {
    if (ST.loaded) return;
    if (ST.loading) return ST.loading;
    ST.loading = (async () => {
      const [sp, ss, qa, ch, es] = await Promise.all([
        sb.from('study_profiles').select('*').eq('user_id', ME.id).maybeSingle(),
        q(sb.from('study_sessions').select('*').gte('day', sinceStr())),
        q(sb.from('quiz_attempts').select('*').eq('user_id', ME.id).order('created_at', { ascending: false }).limit(40)),
        q(sb.from('study_chats').select('*').eq('user_id', ME.id).order('updated_at', { ascending: false }).limit(40)),
        q(sb.from('essays').select('*').eq('user_id', ME.id).order('created_at', { ascending: false }).limit(30))
      ]);
      if (sp.error) throw sp.error;
      ST.profile = sp.data || null; ST.sessions = ss; ST.attempts = qa; ST.chats = ch; ST.essays = es; ST.loaded = true;
    })().finally(() => { ST.loading = null; });
    return ST.loading;
  }
  async function preload() { try { await load(); rInicio(); if (tab === 'estudos') render(); } catch (e) { /* tenta de novo ao abrir a aba */ } }
  async function open() {
    if (!ST.loaded) {
      $('#t-estudos').innerHTML = '<div class="card loadbox"><div class="orb"></div><b>Carregando seus estudos…</b></div>';
      try { await load(); } catch (e) { $('#t-estudos').innerHTML = `<div class="card empty">Não consegui carregar os estudos.<br><small>${esc(errMsg(e))}</small><div class="btns"><button class="btn" data-a="stRetry">Tentar de novo</button></div></div>`; return; }
    }
    render();
  }
  async function onRealtime() {
    try { ST.sessions = await q(sb.from('study_sessions').select('*').gte('day', sinceStr())); } catch (e) { return; }
    rInicio(); if (tab === 'estudos' && ST.sub === 'painel') rPainel();
  }
  function refreshIfOpen() { if (tab === 'estudos' && ST.loaded && ST.sub === 'painel' && !ST.busy) rPainel(); }

  /* ---------- estatísticas ---------- */
  const minutesOn = (uid, day) => ST.sessions.filter(s => s.user_id === uid && s.day === day).reduce((a, s) => a + s.minutes, 0);
  const weekMinutes = uid => { let t = 0; for (let i = 0; i < 7; i++) t += minutesOn(uid, addD(todayStr(), -i)); return t; };
  function streak() { let d = todayStr(); if (!minutesOn(ME.id, d)) d = addD(d, -1); let n = 0; while (minutesOn(ME.id, d) > 0) { n++; d = addD(d, -1); } return n; }
  function perf() {
    const m = {};
    ST.attempts.forEach(a => { if (a.subject === 'Caderno de erros') return; (m[a.subject] = m[a.subject] || { subject: a.subject, c: 0, t: 0 }); m[a.subject].c += a.correct; m[a.subject].t += a.total; });
    return Object.values(m).filter(x => x.t > 0).map(x => ({ ...x, pct: Math.round(100 * x.c / x.t) })).sort((a, b) => a.pct - b.pct);
  }
  const accuracy = () => { const t = ST.attempts.reduce((a, x) => a + x.total, 0), c = ST.attempts.reduce((a, x) => a + x.correct, 0); return t ? Math.round(100 * c / t) : null; };
  const dailyGoal = () => (ST.profile ? ST.profile.daily_minutes : 120);
  const subjectsForTimer = () => { const s = ST.profile && ST.profile.subjects && ST.profile.subjects.length ? ST.profile.subjects : (goalKind() === 'concurso' ? CONC_SUBJ : ENEM_SUBJ); return s; };
  const goalKind = () => (ST.profile ? (ST.profile.goal === 'concurso' ? 'concurso' : 'enem') : 'enem');
  const addMin = (hm, m) => { const [h, mi] = hm.split(':').map(Number); const t = Math.min(1439, h * 60 + mi + m); return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`; };

  /* ---------- casca ---------- */
  function render() {
    if (!ST.loaded) return;
    $('#t-estudos').innerHTML = `<div class="sub-nav">${SUBS.map(([k, l]) => `<button class="${ST.sub === k ? 'on' : ''}" data-a="stSub" data-v="${k}">${l}</button>`).join('')}</div><div id="stBody"></div>`;
    ({ painel: rPainel, questoes: rQuestoes, tutor: rTutor, redacao: rRedacao, plano: rPlano })[ST.sub]();
  }
  const body = html => { const b = $('#stBody'); if (b) b.innerHTML = html; };
  const loadingHtml = msg => `<div class="card loadbox"><div class="orb"></div><b>${msg}</b><div class="note">Isso pode levar até ~30 segundos…</div><div class="shim" style="width:80%"></div><div class="shim" style="width:60%"></div></div>`;
  const aiNote = '<p class="ai-note">🤖 Conteúdo gerado por IA (Gemini). Pode conter erros: confira pontos importantes na fonte oficial.</p>';

  /* ---------- cartão na tela inicial ---------- */
  function homeCard() {
    if (!ST.loaded) return '';
    const pt = partner(), hj = todayStr(), goal = dailyGoal();
    if (!ST.profile && !ST.sessions.some(s => s.user_id === ME.id)) return '';
    const line = (p, mine) => { const m = minutesOn(p.id, hj); return `<div class="hbar"><div class="t"><span>${esc(p.name)}${mine ? ' (você)' : ''}</span><span>${fmtMin(m)}${mine ? ' / ' + fmtMin(goal) : ''}</span></div><div class="tr"><i style="width:${Math.min(100, Math.round(100 * m / (mine ? goal : Math.max(goal, m || 1))))}%"></i></div></div>`; };
    return `<div class="card clk" data-a="tab" data-t="estudos"><h3>🎓 Estudos de hoje</h3>${line(ME, true)}${pt ? line(pt, false) : ''}</div>`;
  }

  /* ---------- PAINEL ---------- */
  function rPainel() {
    const hj = todayStr(), p = ST.profile, goal = dailyGoal(), today = minutesOn(ME.id, hj), pt = partner();
    const pct = Math.min(1, today / goal), C = 2 * Math.PI * 48;
    const msg = pct >= 1 ? 'Meta batida! 🎉' : today > 0 ? 'Bora, falta pouco! 💪' : 'Hora de estudar 📚';
    const dleft = p && p.exam_date ? diffDays(p.exam_date, hj) : null;
    let o = '';
    if (!p) o += `<div class="card"><h3>👋 Vamos começar?</h3><p class="note" style="margin-top:0">Conte seu objetivo (ENEM, concurso ou os dois), suas matérias e quanto tempo quer estudar por dia. Isso deixa a IA bem mais certeira.</p><div class="btns"><button class="btn" data-a="stProfile">Configurar meu perfil</button></div></div>`;
    o += `<div class="card hero"><div class="stHero"><div class="ring"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="48"/><circle class="fg" cx="60" cy="60" r="48" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-off="${C * (1 - pct)}"/></svg><div class="mid"><b>${fmtMin(today)}</b><small>de ${fmtMin(goal)}</small></div></div><div><div class="hello" style="font-size:19px">${msg}</div><div class="sub">${dleft != null && dleft >= 0 ? `⏳ ${dleft} dia${dleft === 1 ? '' : 's'} para a prova` : dataExt(hj)}</div>${p ? `<span class="tag">${p.goal === 'enem' ? 'ENEM' : p.goal === 'concurso' ? 'Concurso' + (p.banca ? ' · ' + esc(p.banca) : '') : 'ENEM + Concurso'}</span>` : ''}</div></div>
 <div class="stats"><div class="stat" style="background:rgba(255,255,255,.22);border-color:transparent"><b style="color:inherit">${streak()}🔥</b><small style="color:inherit">dias seguidos</small></div><div class="stat" style="background:rgba(255,255,255,.22);border-color:transparent"><b style="color:inherit">${fmtMin(weekMinutes(ME.id))}</b><small style="color:inherit">na semana</small></div><div class="stat" style="background:rgba(255,255,255,.22);border-color:transparent"><b style="color:inherit">${accuracy() == null ? '–' : accuracy() + '%'}</b><small style="color:inherit">acertos</small></div></div></div>`;

    /* cronômetro */
    const tm = getTimer();
    if (tm) {
      o += `<div class="card timer run"><h3>⏱️ Estudando: ${esc(tm.subject)}${tm.topic ? ' · ' + esc(tm.topic) : ''}</h3><div class="clock" id="clk">${clockStr(tm)}</div><div class="btns"><button class="btn danger" data-a="tmDiscard">Descartar</button><button class="btn" data-a="tmStop">⏹ Parar e salvar</button></div></div>`;
    } else {
      const subs = subjectsForTimer();
      o += `<div class="card timer"><h3>⏱️ Cronômetro de estudo</h3><div class="row"><div><select id="tmSub">${subs.map(s => `<option>${esc(s)}</option>`).join('')}</select></div><div><input id="tmTopic" maxlength="120" placeholder="Assunto (opcional)"></div></div><div class="btns"><button class="btn alt" data-a="tmManual">+ Registrar manual</button><button class="btn" data-a="tmStart">▶ Iniciar</button></div></div>`;
    }

    /* semana */
    const days = []; for (let i = 6; i >= 0; i--) { const d = addD(hj, -i); days.push({ d, m: minutesOn(ME.id, d) }); }
    const mx = Math.max(goal, ...days.map(x => x.m), 1);
    o += `<div class="card"><h3>📈 Sua semana</h3><div class="bars">${days.map(x => `<div class="b ${x.d === hj ? 'today' : ''}"><em>${x.m ? fmtMin(x.m) : ''}</em><i style="height:${Math.max(3, Math.round(100 * x.m / mx))}%"></i><small>${DIAS_CURTO[parse(x.d).getDay()]}</small></div>`).join('')}</div>
 ${pt ? `<div class="pair">💞 ${esc(pt.name)} estudou <b>${fmtMin(weekMinutes(pt.id))}</b> nesta semana · hoje <b>${fmtMin(minutesOn(pt.id, hj))}</b></div>` : ''}</div>`;

    /* próximas sessões do plano */
    const prox = []; for (let i = 0; i < 7 && prox.length < 4; i++) { const d = addD(hj, i); S.events.filter(e => e.kind === 'study' && e.owner === ME.id && ocorre(e, d)).forEach(e => prox.push({ e, d })); }
    if (prox.length) o += `<div class="card"><h3>🗓️ Próximas sessões do plano</h3>${prox.slice(0, 4).map(({ e, d }) => `<div class="psess"><span class="ti">${esc((e.title.match(/^\S+/) || [''])[0])}</span><div><b>${esc(e.title.replace(/^\S+\s*/, ''))}</b><small>${d === hj ? 'Hoje' : dataCurta(d).slice(0, 5)} · ${hhmm(e.start_time)}</small></div><button class="chip" style="margin-left:auto" data-a="stStudyNow" data-id="${e.id}">▶</button></div>`).join('')}</div>`;

    /* desempenho */
    const pf = perf();
    o += `<div class="card"><h3>🎯 Desempenho por matéria</h3>${pf.length ? pf.slice(0, 7).map(x => `<div class="hbar ${x.pct < 60 ? 'weak' : ''}"><div class="t"><span>${esc(x.subject)}</span><span>${x.pct}% <small>(${x.c}/${x.t})</small></span></div><div class="tr"><i style="width:${x.pct}%"></i></div></div>`).join('') + (pf[0].pct < 70 ? `<div class="btns"><button class="btn alt" data-a="stWeak" data-v="${esc(pf[0].subject)}">🎯 Treinar ${esc(pf[0].subject)}</button></div>` : '') : '<div class="empty" style="padding:8px">Faça algumas questões para ver seus pontos fortes e fracos.</div>'}</div>`;
    o += `<div class="btns" style="margin-top:0"><button class="btn alt" data-a="stProfile">⚙️ Meu perfil de estudos</button></div>`;
    body(o);
    requestAnimationFrame(() => requestAnimationFrame(() => $$('.ring .fg').forEach(c => c.style.strokeDashoffset = c.dataset.off)));
  }

  /* ---------- cronômetro ---------- */
  const getTimer = () => { try { return JSON.parse(ls.get('bj_timer') || 'null'); } catch (e) { return null; } };
  const clockStr = t => { const s = Math.max(0, Math.floor((Date.now() - t.start) / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
  setInterval(() => { const t = getTimer(), c = $('#clk'); if (t && c) c.textContent = clockStr(t); }, 1000);
  async function logSession(o) {
    const { data, error } = await sb.from('study_sessions').insert(o).select().single();
    if (error) throw error; ST.sessions.push(data); return data;
  }

  /* ---------- perfil de estudos ---------- */
  function openProfile() {
    const p = ST.profile || { goal: 'enem', banca: '', cargo: '', exam_date: '', daily_minutes: 120, subjects: [] };
    ST.spf = { goal: p.goal, subjects: new Set(p.subjects || []), daily: p.daily_minutes };
    drawProfile(p);
  }
  function drawProfile(p) {
    const f = ST.spf, all = [...new Set([...(f.goal !== 'concurso' ? ENEM_SUBJ : []), ...(f.goal !== 'enem' ? CONC_SUBJ : []), ...f.subjects])];
    sheet(`<h2>⚙️ Meu perfil de estudos</h2>
 <label>Objetivo</label><div class="seg">${[['enem', 'ENEM'], ['concurso', 'Concurso'], ['ambos', 'Os dois']].map(([k, l]) => `<button class="${f.goal === k ? 'on' : ''}" data-a="spGoal" data-v="${k}">${l}</button>`).join('')}</div>
 ${f.goal !== 'enem' ? `<label>Banca</label><input id="spBanca" list="bancasDL" maxlength="60" value="${esc(p.banca)}" placeholder="Ex.: FGV"><datalist id="bancasDL">${BANCAS.map(b => `<option value="${esc(b)}">`).join('')}</datalist><label>Cargo / área</label><input id="spCargo" maxlength="80" value="${esc(p.cargo)}" placeholder="Ex.: Analista Administrativo">` : ''}
 <label>Data da prova (opcional)</label><input type="date" id="spDate" value="${esc(p.exam_date || '')}">
 <label>Meta diária: <b id="spDailyLbl">${fmtMin(f.daily)}</b></label><input type="range" id="spDaily" min="30" max="480" step="15" value="${f.daily}">
 <label>Matérias</label><div class="chips">${all.map(s => `<button class="chip ${f.subjects.has(s) ? 'on' : ''}" data-a="spChip" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>
 <div class="addrow" style="margin-top:10px"><input id="spCustom" maxlength="60" placeholder="Outra matéria…"><button data-a="spAdd">+</button></div>
 <div class="btns"><button class="btn" data-a="spSave">Salvar</button></div>`, { type: 'form' });
  }
  function readProfileDom() {
    const g = id => { const e = $(id); return e ? e.value : ''; };
    return { banca: g('#spBanca').trim(), cargo: g('#spCargo').trim(), exam_date: g('#spDate') || null };
  }

  /* ---------- QUESTÕES ---------- */
  function readQuizCfg() {
    const c = ST.quizCfg, v = id => { const e = $(id); return e ? e.value.trim() : null; };
    const s = v('#qSub'), t = v('#qTopic'), b = v('#qBanca');
    if (s != null) c.subject = s; if (t != null) c.topic = t; if (b != null) c.banca = b;
  }
  function rQuestoes() {
    if (ST.quiz) return ST.quiz.done ? rQuizResult() : rQuizRun();
    if (ST.mkView) return rMistakes();
    if (ST.busy === 'quiz') return body(loadingHtml('Gerando suas questões com o Gemini… ✨'));
    const c = ST.quizCfg; if (!c.kind) c.kind = goalKind(); if (c.kind === 'concurso' && !c.banca && ST.profile) c.banca = ST.profile.banca || '';
    const list = c.kind === 'enem' ? ENEM_SUBJ : CONC_SUBJ, mk = mistakesList().length;
    let o = `<div class="card"><h3>✨ Gerar questões com IA</h3>
 <div class="seg" style="margin-bottom:6px">${[['enem', '🎓 ENEM'], ['concurso', '🏛️ Concurso']].map(([k, l]) => `<button class="${c.kind === k ? 'on' : ''}" data-a="qKind" data-v="${k}">${l}</button>`).join('')}</div>
 <label>Matéria</label><input id="qSub" list="subjDL" maxlength="80" value="${esc(c.subject)}" placeholder="Escolha ou digite…"><datalist id="subjDL">${list.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
 <label>Assunto (opcional)</label><input id="qTopic" maxlength="120" value="${esc(c.topic)}" placeholder="Ex.: Funções do 2º grau">
 ${c.kind === 'concurso' ? `<label>Banca</label><input id="qBanca" list="bancasDL2" maxlength="60" value="${esc(c.banca)}" placeholder="Ex.: CEBRASPE"><datalist id="bancasDL2">${BANCAS.map(b => `<option value="${esc(b)}">`).join('')}</datalist>` : ''}
 <label>Dificuldade</label><div class="seg">${[['facil', 'Fácil'], ['medio', 'Médio'], ['dificil', 'Difícil']].map(([k, l]) => `<button class="${c.difficulty === k ? 'on' : ''}" data-a="qDiff" data-v="${k}">${l}</button>`).join('')}</div>
 <label>Quantidade</label><div class="seg">${[5, 10, 15].map(n => `<button class="${c.n === n ? 'on' : ''}" data-a="qN" data-v="${n}">${n}</button>`).join('')}</div>
 <div class="btns"><button class="btn" data-a="qGen">✨ Gerar questões</button></div>${aiNote}</div>`;
    o += `<div class="card clk" data-a="qMistakes"><div class="stHero"><div style="font-size:34px">📕</div><div><h3 style="margin:0">Caderno de erros</h3><small>${mk ? `${mk} questão(ões) para revisar` : 'Seus erros aparecem aqui para você revisar'}</small></div></div></div>`;
    o += `<div class="card"><h3>🕘 Últimas rodadas</h3>${ST.attempts.length ? ST.attempts.slice(0, 8).map(a => { const pc = a.total ? Math.round(100 * a.correct / a.total) : 0; return `<div class="hist" data-a="qOpen" data-id="${a.id}"><div class="pct" style="--p:${pc}"><span>${pc}%</span></div><div><b>${esc(a.subject)}</b><br><small>${a.topic ? esc(a.topic) + ' · ' : ''}${a.correct}/${a.total} · ${dataCurta(fmt(new Date(a.created_at)))}</small></div></div>`; }).join('') : '<div class="empty" style="padding:8px">Nenhuma rodada ainda.</div>'}</div>`;
    body(o);
  }
  async function genQuiz() {
    readQuizCfg(); const c = ST.quizCfg;
    if (!c.subject) return toast('Escolha a matéria 📚');
    ST.busy = 'quiz'; rQuestoes();
    try {
      const r = await ai('quiz', { kind: c.kind, subject: c.subject, topic: c.topic, banca: c.banca, difficulty: c.difficulty, n: c.n, cargo: ST.profile ? ST.profile.cargo : '' });
      ST.quiz = { meta: { kind: c.kind, subject: c.subject, topic: c.topic, banca: c.kind === 'concurso' ? c.banca : '' }, qs: r.questions, i: 0, answers: [], done: false, saved: false };
    } catch (e) { toast(errMsg(e)); }
    ST.busy = null; if (ST.sub === 'questoes') rQuestoes();
  }
  const label = (q, i) => (q.options.length === 2 && /^certo$/i.test(q.options[0]) ? ['C', 'E'][i] : 'ABCDEF'[i]);
  function rQuizRun() {
    const z = ST.quiz, q = z.qs[z.i], picked = z.answers[z.i], done = picked != null, last = z.i === z.qs.length - 1;
    let o = `<div class="qprog"><i style="width:${Math.round(100 * (z.i + (done ? 1 : 0)) / z.qs.length)}%"></i></div><div class="card">
 <div class="tog" style="padding:0 0 6px"><small>Questão ${z.i + 1}/${z.qs.length}${q.topic ? ' · ' + esc(q.topic) : ''}</small><button class="chip" data-a="qExit">✕ Sair</button></div>
 <div class="qstmt">${esc(q.statement)}</div>
 ${q.options.map((t, i) => `<button class="qopt ${done ? (i === q.answer ? 'ok' : i === picked ? 'bad' : '') : ''}" data-a="qPick" data-i="${i}" ${done ? 'disabled' : ''}><span class="l">${label(q, i)}</span><span>${esc(t)}</span></button>`).join('')}`;
    if (done) {
      o += `<div class="expl"><b>${picked === q.answer ? '✅ Correto!' : '❌ Não foi dessa vez.'}</b> Gabarito: <b>${label(q, q.answer)}</b><br>${md(q.explanation)}</div>
 <div class="btns"><button class="btn alt" data-a="qAsk">🤔 Perguntar ao tutor</button><button class="btn" data-a="qNext">${last ? 'Ver resultado' : 'Próxima →'}</button></div>`;
    }
    body(o + '</div>' + aiNote);
  }
  async function finishQuiz() {
    const z = ST.quiz; z.done = true;
    z.correct = z.qs.reduce((a, q, i) => a + (z.answers[i] === q.answer ? 1 : 0), 0);
    if (!z.meta.noSave && !z.saved) {
      try {
        const { data, error } = await sb.from('quiz_attempts').insert({ kind: z.meta.kind, subject: z.meta.subject, topic: z.meta.topic || '', banca: z.meta.banca || '', questions: z.qs, answers: z.qs.map((_, i) => z.answers[i] == null ? null : z.answers[i]), correct: z.correct, total: z.qs.length }).select().single();
        if (error) throw error; z.saved = true; ST.attempts.unshift(data);
      } catch (e) { toast('Não consegui salvar o resultado: ' + errMsg(e)); }
    }
    if (z.correct / z.qs.length >= .7) confetti(30, ['🎉', '⭐', '✨', '💯']);
    rQuestoes();
  }
  function rQuizResult() {
    const z = ST.quiz, tot = z.qs.length, pc = Math.round(100 * z.correct / tot);
    const wrong = z.qs.filter((q, i) => z.answers[i] !== q.answer);
    const emo = pc >= 90 ? '🏆' : pc >= 70 ? '🎉' : pc >= 50 ? '💪' : '📚';
    body(`<div class="card"><div class="score">${emo}<br>${z.correct}/${tot}</div><p style="text-align:center;font-weight:800;margin:8px 0 0">${pc}% de acertos${z.meta.subject ? ' · ' + esc(z.meta.subject) : ''}</p>
 <p class="note" style="text-align:center">${pc >= 70 ? 'Mandou bem! Continue assim.' : 'Revise as explicações abaixo — errar faz parte de aprender.'}</p>
 <div class="btns"><button class="btn alt" data-a="qExit2">Nova rodada</button>${wrong.length ? `<button class="btn" data-a="qRetryWrong">Refazer erros (${wrong.length})</button>` : ''}</div></div>
 <div class="card"><h3>Revisão</h3>${z.qs.map((q, i) => { const p = z.answers[i], ok = p === q.answer; return `<div class="rev"><div class="h" data-a="revToggle">${ok ? '✅' : p == null ? '⏭️' : '❌'} <span>${i + 1}. ${esc(q.statement.slice(0, 90))}${q.statement.length > 90 ? '…' : ''}</span></div><div class="body"><div class="qstmt">${esc(q.statement)}</div><p class="note">Sua resposta: <b>${p == null ? '—' : label(q, p) + ') ' + esc(q.options[p])}</b><br>Gabarito: <b>${label(q, q.answer)}) ${esc(q.options[q.answer])}</b></p><div class="expl">${md(q.explanation)}</div></div></div>`; }).join('')}</div>${aiNote}`);
  }
  /* caderno de erros */
  const dismissed = () => new Set(JSON.parse(ls.get('bj_dis') || '[]'));
  function mistakesList() {
    const dis = dismissed(), out = [];
    ST.attempts.forEach(a => (a.answers || []).forEach((p, i) => { const q = a.questions[i]; if (q && p != null && p !== q.answer) { const key = a.id + ':' + i; if (!dis.has(key)) out.push({ key, q, picked: p, subject: a.subject }); } }));
    return out;
  }
  function rMistakes() {
    const all = mistakesList(), subs = [...new Set(all.map(x => x.subject))], f = ST.mkFilter, list = f ? all.filter(x => x.subject === f) : all;
    body(`<button class="back" data-a="mkBack">‹ Voltar</button><div class="card"><h3>📕 Caderno de erros</h3>
 ${subs.length > 1 ? `<div class="chips" style="margin-bottom:8px"><button class="chip ${!f ? 'on' : ''}" data-a="mkFilter" data-v="">Todas</button>${subs.map(s => `<button class="chip ${f === s ? 'on' : ''}" data-a="mkFilter" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
 ${list.length ? list.map(x => `<div class="rev"><div class="h" data-a="revToggle">❌ <span>${esc(x.subject)} · ${esc(x.q.statement.slice(0, 80))}${x.q.statement.length > 80 ? '…' : ''}</span></div><div class="body"><div class="qstmt">${esc(x.q.statement)}</div><p class="note">Você marcou: <b>${label(x.q, x.picked)}) ${esc(x.q.options[x.picked])}</b><br>Gabarito: <b>${label(x.q, x.q.answer)}) ${esc(x.q.options[x.q.answer])}</b></p><div class="expl">${md(x.q.explanation)}</div><div class="btns"><button class="btn alt" data-a="mkDismiss" data-k="${esc(x.key)}">✓ Já dominei</button></div></div></div>`).join('') : '<div class="empty">Nada para revisar por aqui 🎉</div>'}
 ${list.length ? `<div class="btns"><button class="btn" data-a="mkTrain">▶ Treinar estes erros</button></div>` : ''}</div>`);
  }

  /* ---------- TUTOR ---------- */
  function rTutor() {
    if (ST.chat) return rChat();
    const quick = ['Me explique de forma simples o conceito de…', 'Crie um resumo com os pontos principais de…', 'Faça 3 perguntas para eu treinar sobre…', 'Crie um mnemônico para memorizar…'];
    body(`<div class="card"><h3>🤖 Tutor com IA</h3><p class="note" style="margin-top:0">Tire dúvidas de qualquer matéria do ENEM ou de concurso. As conversas ficam salvas.</p>
 <div class="btns" style="margin-top:10px"><button class="btn" data-a="chatNew">💬 Nova conversa</button></div>
 <div class="chips" style="margin-top:12px">${quick.map((t, i) => `<button class="chip" data-a="chatSeed" data-i="${i}">${esc(t)}</button>`).join('')}</div></div>
 <div class="card chatlist"><h3>Conversas</h3>${ST.chats.length ? ST.chats.map(c => `<div class="it" data-a="chatOpen" data-id="${c.id}"><span>💬</span><div><b>${esc(c.title)}</b><br><small>${dataCurta(fmt(new Date(c.updated_at)))}${c.subject ? ' · ' + esc(c.subject) : ''}</small></div><button class="x" data-a="chatDel" data-id="${c.id}" aria-label="Apagar">🗑</button></div>`).join('') : '<div class="empty" style="padding:8px">Nenhuma conversa ainda.</div>'}</div>${aiNote}`);
    ST.seeds = quick;
  }
  function rChat() {
    const c = ST.chat;
    body(`<button class="back" data-a="chatBack">‹ Conversas</button>
 <div class="card"><div class="chatbox" id="chatBox"></div></div>
 <div class="quick" id="chatQuick"><button data-a="chatFill" data-t="Explique como se eu tivesse 12 anos: ">🧒 Explique simples</button><button data-a="chatFill" data-t="Resuma em tópicos: ">📝 Resumir</button><button data-a="chatFill" data-t="Me teste com 3 perguntas sobre ">❓ Me teste</button><button data-a="chatFill" data-t="Crie um mnemônico para ">🧠 Mnemônico</button></div>
 <div class="stComposer"><div class="cbox"><textarea id="chatIn" rows="1" maxlength="4000" placeholder="Pergunte qualquer coisa…"></textarea><button class="send" data-a="chatSend" aria-label="Enviar">➤</button></div></div>${aiNote}`);
    drawChat(); const t = $('#chatIn'); if (t && c.seedFocus) t.focus();
  }
  function drawChat() {
    const c = ST.chat, box = $('#chatBox'); if (!box || !c) return;
    let h = c.msgs.length ? '' : '<div class="empty" style="padding:14px 4px">Olá! Sobre o que vamos estudar hoje? 📚</div>';
    h += c.msgs.map(m => `<div class="cb ${m.role === 'user' ? 'u' : 'm'}">${m.role === 'user' ? esc(m.content) : md(m.content)}</div>`).join('');
    if (c.busy) h += '<div class="cb m"><span class="typing"><i></i><i></i><i></i></span></div>';
    if (c.failed) h += '<button class="chip" data-a="chatRetry" style="align-self:flex-start">⚠️ Não consegui responder. Toque para tentar de novo</button>';
    box.innerHTML = h; setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 40);
  }
  async function askAI() {
    const c = ST.chat; c.busy = true; c.failed = false; drawChat();
    try {
      const r = await ai('chat', { messages: c.msgs.map(m => ({ role: m.role, content: m.content })), subject: c.subject, profile: profilePayload() });
      const { data, error } = await sb.from('study_chat_messages').insert({ chat_id: c.id, role: 'model', content: r.text }).select().single();
      if (error) throw error; c.msgs.push(data);
      const upd = new Date().toISOString(); sb.from('study_chats').update({ updated_at: upd }).eq('id', c.id).then(() => {});
      const row = ST.chats.find(x => x.id === c.id); if (row) { row.updated_at = upd; ST.chats = [row, ...ST.chats.filter(x => x !== row)]; }
    } catch (e) { c.failed = true; toast(errMsg(e)); }
    c.busy = false; if (ST.chat === c) drawChat();
  }
  async function sendChat(text) {
    const c = ST.chat; text = (text || '').trim(); if (!c || c.busy || !text) return;
    try {
      if (!c.id) {
        const { data, error } = await sb.from('study_chats').insert({ title: text.slice(0, 60), subject: c.subject || '' }).select().single();
        if (error) throw error; c.id = data.id; c.title = data.title; ST.chats.unshift(data);
      }
      const { data, error } = await sb.from('study_chat_messages').insert({ chat_id: c.id, role: 'user', content: text }).select().single();
      if (error) throw error; c.msgs.push(data);
    } catch (e) { toast(errMsg(e)); return; }
    const t = $('#chatIn'); if (t) { t.value = ''; t.style.height = 'auto'; }
    askAI();
  }
  async function openChat(id) {
    const row = ST.chats.find(c => c.id === id); if (!row) return;
    ST.chat = { id: row.id, title: row.title, subject: row.subject, msgs: [], busy: false }; body(loadingHtml('Abrindo conversa…'));
    try { ST.chat.msgs = await q(sb.from('study_chat_messages').select('*').eq('chat_id', id).order('created_at').limit(200)); } catch (e) { toast(errMsg(e)); ST.chat = null; }
    rTutor();
  }

  /* ---------- REDAÇÃO ---------- */
  function readEssayDom() {
    const c = ST.essayCfg, t = $('#esTheme'), x = $('#esText'); if (t) c.theme = t.value.trim(); if (x) c.text = x.value;
  }
  function rRedacao() {
    if (ST.busy === 'essay') return body(loadingHtml('Corrigindo sua redação… 📝'));
    if (ST.essayView) return rEssayResult();
    const c = ST.essayCfg, words = (c.text.trim().match(/\S+/g) || []).length;
    body(`<div class="card"><h3>📝 Correção de redação com IA</h3>
 <div class="seg">${[['enem', '🎓 ENEM'], ['concurso', '🏛️ Discursiva']].map(([k, l]) => `<button class="${c.kind === k ? 'on' : ''}" data-a="esKind" data-v="${k}">${l}</button>`).join('')}</div>
 <label>${c.kind === 'enem' ? 'Tema' : 'Questão / comando'}</label><textarea id="esTheme" rows="2" maxlength="400" placeholder="${c.kind === 'enem' ? 'Ex.: Desafios para a valorização da cultura popular no Brasil' : 'Cole aqui o enunciado da questão discursiva'}">${esc(c.theme)}</textarea>
 <div class="btns" style="margin-top:8px"><button class="btn alt" data-a="esTheme">🎲 Sugerir ${c.kind === 'enem' ? 'tema' : 'questão'}</button></div>
 ${c.ctx ? `<div class="quote">${esc(c.ctx)}</div>` : ''}
 <label>Seu texto</label><textarea id="esText" rows="13" maxlength="9000" placeholder="Escreva ou cole sua redação aqui…">${esc(c.text)}</textarea>
 <div class="wc"><span id="esWords">${words} palavras</span><span>${c.kind === 'enem' ? 'ideal: 250–400 palavras' : 'mín. 200 caracteres'}</span></div>
 <div class="btns"><button class="btn" data-a="esGrade">✨ Corrigir com IA</button></div>${aiNote}</div>
 <div class="card"><h3>📚 Suas redações</h3>${ST.essays.length ? ST.essays.map(e => `<div class="hist" data-a="esOpen" data-id="${e.id}"><div class="pct" style="--p:${Math.round(100 * e.total / e.max_total)}"><span>${e.total}</span></div><div><b>${esc(e.theme.slice(0, 60))}${e.theme.length > 60 ? '…' : ''}</b><br><small>${e.kind === 'enem' ? 'ENEM' : 'Discursiva'} · ${e.total}/${e.max_total} · ${dataCurta(fmt(new Date(e.created_at)))}</small></div></div>`).join('') : '<div class="empty" style="padding:8px">Nenhuma redação corrigida ainda.</div>'}</div>`);
  }
  function rEssayResult() {
    const e = ST.essayView, r = e.result, pc = Math.round(100 * e.total / e.max_total);
    body(`<button class="back" data-a="esBack">‹ Voltar</button>
 <div class="card"><div class="score">${e.total}<small style="font-size:18px;color:var(--muted)"> / ${e.max_total}</small></div><p style="text-align:center;font-weight:800;margin:6px 0 0">${pc >= 80 ? '🏆 Excelente!' : pc >= 60 ? '👏 Bom trabalho!' : '💪 Dá pra evoluir!'}</p>
 <p class="note" style="text-align:center">${esc(e.theme)}</p>
 <p style="line-height:1.5">${esc(r.summary || '')}</p></div>
 <div class="card"><h3>Critérios</h3>${(r.criteria || []).map(c => `<div class="crit"><div class="hbar" style="margin:0"><div class="t"><span>${esc(c.name)}</span><span>${c.score}/${c.max}</span></div><div class="tr"><i style="width:${Math.round(100 * c.score / c.max)}%"></i></div></div><div class="c">${esc(c.comment)}</div></div>`).join('')}</div>
 ${(r.strengths || []).length ? `<div class="card"><h3>✅ Pontos fortes</h3><ul class="list">${r.strengths.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>` : ''}
 ${(r.improvements || []).length ? `<div class="card"><h3>🔧 Para melhorar</h3><ul class="list">${r.improvements.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>` : ''}
 ${r.rewrite ? `<div class="card"><h3>✍️ Sugestão de reescrita</h3><div class="quote">${esc(r.rewrite)}</div></div>` : ''}
 <div class="card"><h3>Seu texto</h3><div class="quote">${esc(e.body)}</div></div>
 <p class="ai-note">🤖 Nota estimada por IA. A correção oficial do ENEM/banca pode variar.</p>
 <div class="btns"><button class="btn" data-a="esNew">Nova redação</button></div>`);
  }

  /* ---------- PLANO ---------- */
  function rPlano() {
    const c = ST.planCfg; if (!c.start) c.start = new Date().getHours() >= 20 ? addD(todayStr(), 1) : todayStr();
    if (ST.busy === 'plan') return body(loadingHtml('Montando seu plano de estudos… 🗓️'));
    if (ST.plan) return rPlanPreview();
    const subs = ST.profile && ST.profile.subjects ? ST.profile.subjects : [];
    if (!ST.profile || !subs.length) return body(`<div class="card"><h3>🗓️ Plano de estudos</h3><p class="note" style="margin-top:0">Para montar um plano sob medida, preciso saber seu objetivo, suas matérias e quanto tempo você tem por dia.</p><div class="btns"><button class="btn" data-a="stProfile">Configurar meu perfil</button></div></div>`);
    const weak = perf().filter(x => x.pct < 60).slice(0, 3).map(x => x.subject);
    body(`<div class="card"><h3>🗓️ Plano de estudos com IA</h3>
 <p class="note" style="margin-top:0">Usa seu perfil (${subs.length} matérias, meta de ${fmtMin(dailyGoal())}/dia)${weak.length ? ` e dá mais peso a: <b>${weak.map(esc).join(', ')}</b>` : ''}. As sessões entram na sua agenda.</p>
 <label>Duração</label><div class="seg">${[1, 2, 3, 4].map(n => `<button class="${c.weeks === n ? 'on' : ''}" data-a="plWeeks" data-v="${n}">${n} sem.</button>`).join('')}</div>
 <div class="row"><div><label>Começar em</label><input type="date" id="plStart" value="${esc(c.start)}"></div><div><label>Horário</label><input type="time" id="plTime" value="${esc(c.time)}"></div></div>
 <div class="btns"><button class="btn" data-a="plGen">✨ Gerar plano</button></div>${aiNote}</div>`);
  }
  function rPlanPreview() {
    const p = ST.plan, d = p.data, by = {}; d.sessions.forEach(s => (by[s.offsetDay] = by[s.offsetDay] || []).push(s));
    const tot = d.sessions.reduce((a, s) => a + s.minutes, 0);
    body(`<div class="card"><h3>${esc(d.title)}</h3><p style="line-height:1.5;margin:0 0 6px">${esc(d.summary)}</p><small>${d.sessions.length} sessões · ${fmtMin(tot)} no total</small>
 <div class="btns"><button class="btn alt" data-a="plDiscard">Descartar</button><button class="btn" data-a="plAdd">📅 Adicionar à agenda</button></div></div>
 ${(d.tips || []).length ? `<div class="card"><h3>💡 Dicas</h3><ul class="list">${d.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
 <div class="card plan"><h3>Sessões</h3>${Object.keys(by).sort((a, b) => a - b).map(k => { const day = addD(p.start, +k); return `<div class="pday">${DIAS[parse(day).getDay()]} · ${dataCurta(day).slice(0, 5)}</div>${by[k].map(s => `<div class="psess"><span class="ti">${TIPO_EMO[s.type] || '📖'}</span><div><b>${esc(s.subject)}</b><small>${esc(s.topic)}</small>${s.note ? `<small>💡 ${esc(s.note)}</small>` : ''}</div><span class="mm">${s.minutes}min</span></div>`).join('')}`; }).join('')}</div>${aiNote}`);
  }
  async function addPlanToCalendar(btn) {
    const p = ST.plan, d = p.data, by = {}; d.sessions.forEach(s => (by[s.offsetDay] = by[s.offsetDay] || []).push(s));
    const rows = [];
    Object.keys(by).forEach(k => { let t = p.time || '19:00'; by[k].forEach(s => { const end = addMin(t, s.minutes); rows.push({ title: `${TIPO_EMO[s.type] || '📖'} ${s.subject}: ${s.topic}`, day: addD(p.start, +k), start_time: t, end_time: end, place: '', notes: (s.note ? s.note + '\n' : '') + `Tipo: ${s.type}`, owner: ME.id, color: COR_ESTUDO, recurrence: 'none', kind: 'study' }); t = addMin(end, 10); }); });
    btn.disabled = true;
    try {
      for (let i = 0; i < rows.length; i += 100) {
        const { data, error } = await sb.from('events').insert(rows.slice(i, i + 100)).select(); if (error) throw error;
        data.forEach(e => { if (!S.events.some(x => x.id === e.id)) S.events.push(e); });
      }
      sb.from('study_plans').insert({ title: d.title, plan: { ...d, start: p.start, time: p.time } }).then(() => {});
      ST.plan = null; renderAll(); confetti(34, ['📚', '✨', '🎯', '💜']);
      body(`<div class="card"><div class="score">🎉</div><p style="text-align:center;font-weight:800">${rows.length} sessões adicionadas à sua agenda!</p><div class="btns"><button class="btn alt" data-a="stSub" data-v="painel">Ver painel</button><button class="btn" data-a="tab" data-t="agenda">Abrir agenda</button></div></div>`);
    } catch (e) { btn.disabled = false; toast(errMsg(e)); }
  }

  /* ---------- ações ---------- */
  Object.assign(A, {
    stRetry: () => { ST.loaded = false; open(); },
    stSub: d => { if (ST.sub === 'redacao') readEssayDom(); if (ST.sub === 'questoes') readQuizCfg(); ST.sub = d.v; render(); },
    stProfile: () => openProfile(),
    spGoal: d => { const p = { ...(ST.profile || {}), ...readProfileDom() }; ST.spf.goal = d.v; drawProfile({ banca: p.banca || '', cargo: p.cargo || '', exam_date: p.exam_date || '' }); },
    spChip: (d, el) => { const s = ST.spf.subjects; s.has(d.v) ? s.delete(d.v) : s.add(d.v); el.classList.toggle('on'); },
    spAdd: () => { const i = $('#spCustom'), v = i.value.trim(); if (!v) return; const p = readProfileDom(); ST.spf.daily = +$('#spDaily').value; ST.spf.subjects.add(v); drawProfile(p); },
    spSave: async el => {
      const f = ST.spf, p = readProfileDom(), btn = $('[data-a=spSave]');
      if (!f.subjects.size) return toast('Escolha ao menos uma matéria');
      const o = { user_id: ME.id, goal: f.goal, banca: f.goal === 'enem' ? '' : p.banca, cargo: f.goal === 'enem' ? '' : p.cargo, exam_date: p.exam_date, daily_minutes: +$('#spDaily').value, subjects: [...f.subjects], updated_at: new Date().toISOString() };
      btn.disabled = true;
      try { const { data, error } = await sb.from('study_profiles').upsert(o, { onConflict: 'user_id' }).select().single(); if (error) throw error; ST.profile = data; ST.quizCfg.kind = ''; closeSheet(); render(); rInicio(); toast('Perfil salvo 🎓'); }
      catch (e) { btn.disabled = false; toast(errMsg(e)); }
    },
    tmStart: () => { const s = $('#tmSub').value, t = $('#tmTopic').value.trim(); ls.set('bj_timer', JSON.stringify({ start: Date.now(), subject: s, topic: t })); rPainel(); },
    tmDiscard: async () => { if (await dlg({ title: 'Descartar este tempo?', ok: 'Descartar', danger: true })) { ls.del('bj_timer'); rPainel(); } },
    tmStop: async () => {
      const t = getTimer(); if (!t) return; const min = Math.round((Date.now() - t.start) / 60000);
      if (min < 1) { ls.del('bj_timer'); rPainel(); return toast('Menos de 1 minuto, não salvei.'); }
      try { await logSession({ day: todayStr(), subject: t.subject, topic: t.topic || '', minutes: Math.min(720, min) }); ls.del('bj_timer'); rPainel(); rInicio(); confetti(24, ['📚', '🔥', '✨']); toast(`+${fmtMin(min)} de estudo registrados! 🔥`); }
      catch (e) { toast(errMsg(e)); }
    },
    tmManual: () => { sheet(`<h2>Registrar estudo</h2><label>Matéria</label><select id="mmSub">${subjectsForTimer().map(s => `<option>${esc(s)}</option>`).join('')}</select><label>Assunto (opcional)</label><input id="mmTopic" maxlength="120"><div class="row"><div><label>Minutos</label><input type="number" id="mmMin" min="1" max="720" value="30" inputmode="numeric"></div><div><label>Dia</label><input type="date" id="mmDay" value="${todayStr()}"></div></div><div class="btns"><button class="btn" data-a="mmSave">Salvar</button></div>`, { type: 'form' }); },
    mmSave: async (d, el) => {
      const min = Math.round(+$('#mmMin').value); if (!(min >= 1 && min <= 720)) return toast('Informe de 1 a 720 minutos');
      el.disabled = true;
      try { await logSession({ day: $('#mmDay').value || todayStr(), subject: $('#mmSub').value, topic: $('#mmTopic').value.trim(), minutes: min }); closeSheet(); rPainel(); rInicio(); toast('Estudo registrado ✅'); }
      catch (e) { el.disabled = false; toast(errMsg(e)); }
    },
    stStudyNow: d => {
      const e = S.events.find(x => x.id === d.id); if (!e) return; if (getTimer()) return toast('Já existe um cronômetro rodando');
      const m = e.title.replace(/^\S+\s*/, '').split(/:\s*/); ls.set('bj_timer', JSON.stringify({ start: Date.now(), subject: m[0] || 'Estudo', topic: m.slice(1).join(': ') }));
      rPainel(); toast('Cronômetro iniciado ▶');
    },
    stWeak: d => { ST.quizCfg.kind = goalKind(); ST.quizCfg.subject = d.v; ST.quiz = null; ST.mkView = false; ST.sub = 'questoes'; render(); },

    qKind: d => { readQuizCfg(); ST.quizCfg.kind = d.v; if (d.v === 'enem') ST.quizCfg.banca = ''; ST.quizCfg.subject = ''; rQuestoes(); },
    qDiff: d => { readQuizCfg(); ST.quizCfg.difficulty = d.v; rQuestoes(); },
    qN: d => { readQuizCfg(); ST.quizCfg.n = +d.v; rQuestoes(); },
    qGen: () => genQuiz(),
    qPick: d => { const z = ST.quiz; if (z.answers[z.i] != null) return; z.answers[z.i] = +d.i; if (+d.i === z.qs[z.i].answer) confetti(8, ['✅', '✨']); rQuizRun(); },
    qNext: () => { const z = ST.quiz; if (z.i < z.qs.length - 1) { z.i++; rQuizRun(); window.scrollTo(0, 0); } else finishQuiz(); },
    qExit: async () => { if (await dlg({ title: 'Sair da rodada?', text: 'O progresso desta rodada será perdido.', ok: 'Sair', danger: true })) { ST.quiz = null; rQuestoes(); } },
    qExit2: () => { ST.quiz = null; rQuestoes(); window.scrollTo(0, 0); },
    qRetryWrong: () => { const z = ST.quiz, w = z.qs.filter((q, i) => z.answers[i] !== q.answer); ST.quiz = { meta: { ...z.meta, noSave: true }, qs: w.sort(() => Math.random() - .5), i: 0, answers: [], done: false, saved: false }; rQuestoes(); window.scrollTo(0, 0); },
    qOpen: d => { const a = ST.attempts.find(x => x.id === d.id); if (!a) return; ST.quiz = { meta: { kind: a.kind, subject: a.subject, topic: a.topic, banca: a.banca, noSave: true }, qs: a.questions, i: 0, answers: a.answers, done: true, saved: true, correct: a.correct }; rQuestoes(); window.scrollTo(0, 0); },
    qAsk: () => {
      const z = ST.quiz, q = z.qs[z.i], p = z.answers[z.i];
      const txt = `Não entendi esta questão. Pode me explicar melhor, passo a passo?\n\n${q.statement}\n${q.options.map((o, i) => `${label(q, i)}) ${o}`).join('\n')}\n\nGabarito: ${label(q, q.answer)}. Eu marquei: ${p == null ? '—' : label(q, p)}.`;
      ST.sub = 'tutor'; ST.chat = { id: null, title: 'Nova conversa', subject: z.meta.subject || '', msgs: [], busy: false }; render(); sendChat(txt);
    },
    revToggle: (d, el) => el.closest('.rev').classList.toggle('open'),
    qMistakes: () => { ST.mkView = true; ST.mkFilter = ''; rQuestoes(); },
    mkBack: () => { ST.mkView = false; rQuestoes(); },
    mkFilter: d => { ST.mkFilter = d.v; rMistakes(); },
    mkDismiss: d => { const s = dismissed(); s.add(d.k); ls.set('bj_dis', JSON.stringify([...s])); rMistakes(); },
    mkTrain: () => {
      const all = mistakesList(), f = ST.mkFilter, list = (f ? all.filter(x => x.subject === f) : all).sort(() => Math.random() - .5).slice(0, 10);
      ST.mkView = false; ST.quiz = { meta: { kind: 'enem', subject: 'Caderno de erros', topic: '', banca: '', noSave: true }, qs: list.map(x => x.q), i: 0, answers: [], done: false, saved: false }; rQuestoes(); window.scrollTo(0, 0);
    },

    chatNew: () => { ST.chat = { id: null, title: 'Nova conversa', subject: '', msgs: [], busy: false, seedFocus: true }; rTutor(); },
    chatSeed: d => { ST.chat = { id: null, title: 'Nova conversa', subject: '', msgs: [], busy: false, seedFocus: true }; rTutor(); const t = $('#chatIn'); t.value = ST.seeds[+d.i].replace('…', ' '); t.focus(); },
    chatFill: d => { const t = $('#chatIn'); t.value = d.t; t.focus(); },
    chatOpen: d => openChat(d.id),
    chatBack: () => { ST.chat = null; rTutor(); },
    chatSend: () => sendChat($('#chatIn').value),
    chatRetry: () => { if (ST.chat && !ST.chat.busy) askAI(); },
    chatDel: async d => {
      if (!await dlg({ title: 'Apagar conversa?', ok: 'Apagar', danger: true })) return;
      try { const { error } = await sb.from('study_chats').delete().eq('id', d.id); if (error) throw error; ST.chats = ST.chats.filter(c => c.id !== d.id); rTutor(); } catch (e) { toast(errMsg(e)); }
    },

    esKind: d => { readEssayDom(); ST.essayCfg.kind = d.v; ST.essayCfg.ctx = ''; rRedacao(); },
    esTheme: async () => {
      readEssayDom(); const c = ST.essayCfg; const btn = $('[data-a=esTheme]'); btn.disabled = true; btn.textContent = 'Pensando… ✨';
      try { const r = await ai('theme', { kind: c.kind }); c.theme = r.theme; c.ctx = r.context; } catch (e) { toast(errMsg(e)); }
      rRedacao();
    },
    esGrade: async () => {
      readEssayDom(); const c = ST.essayCfg;
      if (!c.theme) return toast('Informe o tema 📝'); if (c.text.trim().length < 200) return toast('Escreva um pouco mais (mín. 200 caracteres)');
      ST.busy = 'essay'; rRedacao();
      try {
        const r = await ai('essay', { kind: c.kind, theme: c.theme, text: c.text });
        const { data, error } = await sb.from('essays').insert({ kind: c.kind, theme: c.theme, body: c.text, result: r, total: r.total, max_total: r.max_total }).select().single();
        if (error) throw error; ST.essays.unshift(data); ST.essayView = data; c.text = ''; c.ctx = ''; c.theme = '';
        if (r.total / r.max_total >= .7) confetti(30, ['🏆', '✨', '🎉']);
      } catch (e) { toast(errMsg(e)); }
      ST.busy = null; if (ST.sub === 'redacao') rRedacao(); window.scrollTo(0, 0);
    },
    esOpen: d => { ST.essayView = ST.essays.find(e => e.id === d.id) || null; rRedacao(); window.scrollTo(0, 0); },
    esBack: () => { ST.essayView = null; rRedacao(); },
    esNew: () => { ST.essayView = null; rRedacao(); window.scrollTo(0, 0); },

    plWeeks: d => { ST.planCfg.weeks = +d.v; $$('[data-a=plWeeks]').forEach(b => b.classList.toggle('on', b.dataset.v === d.v)); },
    plGen: async () => {
      const c = ST.planCfg; c.start = $('#plStart').value || c.start; c.time = $('#plTime').value || c.time;
      ST.busy = 'plan'; rPlano();
      try {
        const weak = perf().filter(x => x.pct < 60).slice(0, 3).map(x => x.subject);
        const r = await ai('plan', { weeks: c.weeks, daily_minutes: dailyGoal(), subjects: ST.profile.subjects, weak, profile: profilePayload() });
        ST.plan = { data: r, start: c.start, time: c.time };
      } catch (e) { toast(errMsg(e)); }
      ST.busy = null; if (ST.sub === 'plano') rPlano();
    },
    plDiscard: () => { ST.plan = null; rPlano(); },
    plAdd: (d, el) => addPlanToCalendar(el)
  });
  // a ação spSave recebe (dataset, el): ajusta a assinatura
  const origSave = A.spSave; A.spSave = () => origSave();

  document.addEventListener('input', e => {
    if (e.target.id === 'esText') { const w = (e.target.value.trim().match(/\S+/g) || []).length; const el = $('#esWords'); if (el) el.textContent = w + ' palavras'; ST.essayCfg.text = e.target.value; }
    if (e.target.id === 'spDaily') { ST.spf.daily = +e.target.value; $('#spDailyLbl').textContent = fmtMin(+e.target.value); }
    if (e.target.id === 'chatIn') { e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px'; }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'chatIn' && window.innerWidth > 700) { e.preventDefault(); sendChat(e.target.value); }
  });

  return { open, preload, render, homeCard, onRealtime, refreshIfOpen };
})();
window.Study = Study;
