/* =========================================================
 * Check List – Inspeção Ambiental
 * App principal: telas, respostas, fotos e fluxo de finalização
 * ========================================================= */

/* ---------- utilidades ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const idCurto = () => Math.random().toString(36).slice(2, 8);
const hojeISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function dataExtenso(iso) { if (!iso) return ''; const [a, m, d] = iso.split('-'); return `${d} de ${MESES[+m - 1]} de ${a}`; }
function dataBR(iso) { if (!iso) return ''; const [a, m, d] = iso.split('-'); return `${d}/${m}/${a}`; }
function dataHoraBR(ts) { const d = new Date(ts); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
const semAcento = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function overlay(msg) {
  const o = $('#overlay');
  if (msg === false) { o.hidden = true; return; }
  $('#overlay-msg').textContent = msg; o.hidden = false;
}

const PRAZOS = ['', 'Imediato', '7 dias', '15 dias', '30 dias', '60 dias', '90 dias', '180 dias'];

/* ---------- logos do relatório ---------- */
const LOGOS_PADRAO = {
  'p-agrohama': { id: 'p-agrohama', nome: 'Agrohama', src: 'img/logo-agrohama.jpg', w: 900, h: 505, fmt: 'JPEG' },
  'p-loren': { id: 'p-loren', nome: 'Loren Alvarenga', src: 'img/logo-loren.jpg', w: 800, h: 416, fmt: 'JPEG' },
};
const LOGOS_INICIAIS = { esq: 'p-agrohama', dir: 'p-loren', cliente: '' };
const ROTULO_SLOT = { esq: 'Esquerda', dir: 'Direita', cliente: 'Cliente (centro da capa)' };

/* Ícones do app por aparelho (cada um tem manifest-<id>.json e img/<id>-*.png) */
const ICONES_APP = [
  { id: '', nome: 'Padrão (Agrohama)', img: 'img/icon-192.png' },
  { id: 'logo-icone-loren', nome: 'logo icone loren', img: 'img/logo-icone-loren-192.png' },
  { id: 'logo-icone-loren-claro', nome: 'logo icone loren (claro)', img: 'img/logo-icone-loren-claro-192.png' },
];
function iconeDoAparelho() { try { return localStorage.getItem('icone') || ''; } catch (e) { return ''; } }
const linkInstalacao = (id) => location.origin + location.pathname + (id ? '?icone=' + id : '?icone=padrao');

/* ---------- configuração (localStorage) ---------- */
function lerConfig() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem('config') || '{}'); } catch (e) { /* vazio */ }
  return {
    emissor: { ...EMISSOR_PADRAO, ...(c.emissor || {}) },
    teams: { ...TEAMS_CONFIG_PADRAO, subpasta: 'Relatórios de Inspeção', auto: true, ...(c.teams || {}) },
    logos: c.logos || null, // { modo, slots } padrão para novas inspeções
  };
}
function salvarConfig(c) { try { localStorage.setItem('config', JSON.stringify(c)); } catch (e) { toast('Não foi possível salvar a configuração'); } }
let CONFIG = lerConfig();
const teamsConfigurado = () => !!(CONFIG.teams.clientId && CONFIG.teams.tenantId && CONFIG.teams.teamId && CONFIG.teams.channelId);

/* ---------- modelo da inspeção ---------- */
function novaInspecao() {
  return normalizar({
    id: uid(), criadoEm: Date.now(), atualizadoEm: Date.now(), status: 'andamento',
    resp: {}, instNomes: {}, secInst: {}, grpInst: {}, secNA: {},
    dados: { empresa: '', fazenda: '', data: hojeISO(), cidade: CONFIG.emissor.cidade, responsavel: '', cargoResp: 'Gerente da propriedade', obsGerais: '' },
    assinaturas: { prof: null, resp: null },
    logosModo: CONFIG.logos?.modo || 'padrao',
    logos: { ...LOGOS_INICIAIS, ...(CONFIG.logos?.slots || {}) },
    destino: null,
    teams: null,
  });
}

/** Garante os campos novos e converte inspeções da versão anterior. */
function normalizar(insp) {
  insp.resp = insp.resp || {}; insp.instNomes = insp.instNomes || {};
  insp.secInst = insp.secInst || {}; insp.grpInst = insp.grpInst || {}; insp.secNA = insp.secNA || {};
  insp.assinaturas = insp.assinaturas || { prof: null, resp: null };
  insp.logosModo = insp.logosModo || 'padrao';
  insp.logos = { ...LOGOS_INICIAIS, ...(insp.logos || {}) };
  if (insp.inst) { // versão 1: contador de blocos repetíveis -> lista de ids (mantém as chaves antigas)
    for (const [k, n] of Object.entries(insp.inst)) {
      if (!insp.grpInst[k]) insp.grpInst[k] = Array.from({ length: Math.max(0, n) }, (_, i) => String(i));
    }
    delete insp.inst;
  }
  return insp;
}

/* Cada item numerado pode ter vários "locais" (ex.: 2 postos de combustível).
 * O primeiro local usa o prefixo "<id>"; os demais "<id>~<código>".
 * Grupos repetíveis (ex.: poços) funcionam do mesmo jeito dentro de cada local. */
const prefixoLocal = (secId, sid) => (sid === '0' ? String(secId) : `${secId}~${sid}`);
const idsLocais = (insp, sec) => insp.secInst[sec.id] || ['0'];
const idsGrupo = (insp, prefixo, gIdx, g) => (g.repetivel ? (insp.grpInst[`${prefixo}:${gIdx}`] ?? ['0']) : ['0']);

function estruturaSecao(insp, sec) {
  let n = 0;
  const sids = idsLocais(insp, sec);
  return sids.map((sid, li) => {
    const prefixo = prefixoLocal(sec.id, sid);
    const blocos = [];
    sec.grupos.forEach((g, gIdx) => {
      idsGrupo(insp, prefixo, gIdx, g).forEach((gid) => {
        const instKey = `${prefixo}:${gIdx}:${gid}`;
        blocos.push({
          gIdx, gid, instKey, grpKey: `${prefixo}:${gIdx}`, repetivel: !!g.repetivel, rotulo: g.rotulo || '',
          nomeInst: insp.instNomes[instKey] || '',
          itens: g.itens.map((texto, iIdx) => ({ key: `${instKey}:${iIdx}`, num: `${sec.id}.${++n}`, texto })),
        });
      });
    });
    return { sid, prefixo, idx: li, nome: insp.instNomes['S:' + prefixo] || '', multi: sids.length > 1, blocos };
  });
}
const itensDaSecao = (insp, sec) => estruturaSecao(insp, sec).flatMap((l) => l.blocos.flatMap((b) => b.itens.map((it) => ({ ...it, bloco: b, local: l }))));

/** Descrição de onde o subitem está: "Posto de Abastecimento – Sede · Poço Artesiano – Poço 2" */
function descLocal(sec, it) {
  let s = sec.titulo + (it.local.nome ? ' – ' + it.local.nome : '');
  if (it.bloco.repetivel) s += ' · ' + it.bloco.rotulo + (it.bloco.nomeInst ? ' – ' + it.bloco.nomeInst : '');
  return s;
}

function contar(insp, sec) {
  const itens = itensDaSecao(insp, sec);
  if (insp.secNA[sec.id]) return { total: itens.length, C: 0, NC: 0, NA: itens.length, resp: itens.length };
  const c = { total: itens.length, C: 0, NC: 0, NA: 0 };
  itens.forEach((it) => { const r = insp.resp[it.key]?.r; if (r) c[r]++; });
  c.resp = c.C + c.NC + c.NA;
  return c;
}
function contarTudo(insp) {
  return CHECKLIST.reduce((acc, s) => { const c = contar(insp, s); for (const k in c) acc[k] = (acc[k] || 0) + c[k]; return acc; }, {});
}
const pctConf = (c) => (c.C + c.NC ? Math.round((c.C / (c.C + c.NC)) * 100) : null);

/** Lista numerada das não conformidades (mesma numeração no PDF e nos nomes das fotos enviadas). */
function listarNCs(insp, fotos) {
  const por = {};
  fotos.slice().sort((a, b) => a.ts - b.ts).forEach((f) => { (por[f.key] = por[f.key] || []).push(f); });
  const letra = (i) => (i < 26 ? String.fromCharCode(97 + i) : String(i + 1));
  const ncs = [];
  CHECKLIST.forEach((s) => {
    if (insp.secNA[s.id]) return;
    itensDaSecao(insp, s).forEach((it) => {
      const r = insp.resp[it.key];
      if (r?.r !== 'NC') return;
      const cod = 'NC-' + String(ncs.length + 1).padStart(2, '0');
      ncs.push({ sec: s, it, r, cod, local: descLocal(s, it), fotos: (por[it.key] || []).map((f, i) => ({ ...f, letra: letra(i) })) });
    });
  });
  return ncs;
}

/* ---------- estado atual ---------- */
let INSP = null;
let salvarTimer;
async function carregarAtual() {
  const id = localStorage.getItem('inspAtual');
  if (id) INSP = await DB.get('inspecoes', id);
  if (!INSP) { INSP = novaInspecao(); await salvarJa(); }
  normalizar(INSP);
}
async function salvarJa() {
  clearTimeout(salvarTimer);
  INSP.atualizadoEm = Date.now();
  try { await DB.put('inspecoes', INSP); localStorage.setItem('inspAtual', INSP.id); }
  catch (e) { toast('Erro ao salvar: ' + e.message, 5000); }
}
function salvarDepois() { clearTimeout(salvarTimer); salvarTimer = setTimeout(salvarJa, 500); }
function marcarEditada() { if (INSP.status === 'finalizada') INSP.status = 'andamento'; }
window.addEventListener('pagehide', () => { if (INSP) DB.put('inspecoes', INSP); });
document.addEventListener('visibilitychange', () => { if (document.hidden && INSP) DB.put('inspecoes', INSP); });

/* ---------- roteamento ---------- */
const app = $('#app');
function ir(hash) { if (location.hash === hash) render(); else location.hash = hash; }
window.addEventListener('hashchange', render);

async function render() {
  fecharSheet();
  const h = location.hash || '#/';
  const m = h.match(/^#\/s\/(\d+)/);
  window.scrollTo(0, 0);
  if (m) return telaSecao(+m[1]);
  if (h.startsWith('#/finalizar')) return telaFinalizar();
  if (h.startsWith('#/relatorio')) return telaRelatorio();
  if (h.startsWith('#/historico')) return telaHistorico();
  if (h.startsWith('#/config')) return telaConfig();
  return telaInicio();
}

/* ---------- painel inferior (menus de escolha) ---------- */
function abrirSheet(titulo, corpo) {
  fecharSheet();
  const bg = document.createElement('div');
  bg.className = 'sheet-bg'; bg.id = 'sheet';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <div class="sheet-head"><b>${esc(titulo)}</b><button class="sheet-x" data-fechar aria-label="Fechar">×</button></div>
    <div class="sheet-body">${corpo}</div></div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-fechar]')) fecharSheet(); });
  document.body.appendChild(bg);
  return bg;
}
function fecharSheet() { $('#sheet')?.remove(); }

/* =========================================================
 * TELA INICIAL – itens numerados
 * ========================================================= */
function telaInicio() {
  const tot = contarTudo(INSP);
  const pct = tot.total ? Math.round((tot.resp / tot.total) * 100) : 0;
  const ident = [INSP.dados.empresa, INSP.dados.fazenda].filter(Boolean).join(' — ');

  app.innerHTML = `
  <div class="wrap">
    <header class="hero">
      <img class="logo" src="img/logo-agrohama.jpg" alt="Agrohama">
      <h1>Check List</h1>
      <h2>Inspeção Ambiental</h2>
    </header>

    <div class="acoes">
      <button class="acao" data-acao="nova"><span>＋</span>Nova inspeção</button>
      <button class="acao" data-acao="hist"><span>🗂️</span>Inspeções salvas</button>
      <button class="acao" data-acao="config"><span>⚙️</span>Configurações</button>
    </div>

    <div class="card">
      <h3>${ident ? esc(ident) : 'Inspeção em andamento'}</h3>
      <div class="muted">${INSP.status === 'finalizada' ? '✅ Relatório gerado · ' : ''}Iniciada em ${dataHoraBR(INSP.criadoEm)}</div>
      <div class="progress"><div style="width:${pct}%"></div></div>
      <div class="stats">
        <span class="pill pend">${tot.resp}/${tot.total} respondidos</span>
        <span class="pill ok">${tot.C} conformes</span>
        <span class="pill nc">${tot.NC} não conformes</span>
        <span class="pill na">${tot.NA} N/A</span>
      </div>
    </div>

    <div class="secao-titulo">Itens da inspeção</div>
    <p class="dica-na">Toque no nome para abrir os subitens. Use <b>N/A</b> quando a estrutura não existir na propriedade.</p>
    <div class="lista-secoes">
      ${CHECKLIST.map((s) => {
        const c = contar(INSP, s), na = !!INSP.secNA[s.id];
        const locais = idsLocais(INSP, s).length;
        const cls = na ? 'na' : c.NC ? 'com-nc' : c.resp === c.total && c.total ? 'completa' : c.resp ? 'iniciada' : '';
        const meta = na
          ? '<span class="badge-na">Não se aplica</span>'
          : `${c.resp}/${c.total} respondidos ${c.NC ? `<span class="badge-nc">${c.NC} NC</span>` : ''} ${c.resp === c.total && c.total ? '✓' : ''}`;
        return `<div class="secao-linha ${cls}">
          <button class="secao-btn" data-secao="${s.id}">
            <div class="secao-num">${s.id}</div>
            <div class="secao-info">
              <div class="secao-nome">${esc(s.titulo)}</div>
              <div class="secao-meta">${meta}${locais > 1 && !na ? ` <span class="badge-loc">${locais} locais</span>` : ''}</div>
            </div>
          </button>
          <button class="na-btn ${na ? 'on' : ''}" data-na="${s.id}" aria-pressed="${na}" aria-label="${na ? 'Desfazer Não se aplica' : 'Marcar item inteiro como Não se aplica'}: ${esc(s.titulo)}">N/A</button>
        </div>`;
      }).join('')}
    </div>

    <div class="parceiro"><small>Elaborado por</small><img src="img/logo-loren.jpg" alt="Loren Alvarenga Consultoria Ambiental"></div>
  </div>
  <div class="rodape"><div class="in">
    <button class="btn btn-pri" data-acao="finalizar">📄 Finalizar e gerar relatório</button>
  </div></div>`;

  app.oninput = app.onchange = null;
  app.onclick = async (e) => {
    const na = e.target.closest('[data-na]');
    if (na) return alternarNA(+na.dataset.na);
    const s = e.target.closest('[data-secao]'); if (s) return ir('#/s/' + s.dataset.secao);
    const a = e.target.closest('[data-acao]')?.dataset.acao;
    if (a === 'finalizar') ir('#/finalizar');
    if (a === 'hist') ir('#/historico');
    if (a === 'config') ir('#/config');
    if (a === 'nova') {
      if (tot.resp && !confirm('Iniciar uma nova inspeção? A atual continua salva em "Inspeções salvas".')) return;
      await salvarJa(); INSP = novaInspecao(); await salvarJa(); toast('Nova inspeção iniciada'); render();
    }
  };
}

/** Marca/desmarca o item numerado inteiro como "Não se aplica" (as respostas dos subitens são preservadas). */
async function alternarNA(secId) {
  const sec = CHECKLIST.find((s) => s.id === secId);
  if (INSP.secNA[secId]) {
    delete INSP.secNA[secId];
    toast(`Item ${secId} voltou a ser avaliado`);
  } else {
    const c = contar(INSP, sec);
    if ((c.C || c.NC) && !confirm(`O item ${secId} já tem respostas. Marcar o item inteiro como "Não se aplica"?\n\nAs respostas ficam guardadas e voltam se você desfizer.`)) return;
    INSP.secNA[secId] = true;
    toast(`Item ${secId} marcado como Não se aplica · toque em N/A de novo para desfazer`, 3500);
  }
  marcarEditada(); await salvarJa();
  const y = window.scrollY; await render(); window.scrollTo(0, y);
}

/* =========================================================
 * TELA DA SEÇÃO – subitens com Conforme / Não conforme / N/A
 * ========================================================= */
let FOTOS_CACHE = {}; // key -> [foto]
async function carregarFotos() {
  FOTOS_CACHE = {};
  (await DB.fotosDa(INSP.id)).sort((a, b) => a.ts - b.ts).forEach((f) => { (FOTOS_CACHE[f.key] = FOTOS_CACHE[f.key] || []).push(f); });
}
function nomesResponsaveis() {
  return [...new Set(Object.values(INSP.resp).map((r) => (r?.quem || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function htmlItem(it) {
  const r = INSP.resp[it.key] || {};
  const fotos = FOTOS_CACHE[it.key] || [];
  return `<div class="item ${r.r ? 'r-' + r.r : ''}" data-key="${it.key}">
    <div class="item-txt"><span class="item-num">${it.num}</span><span>${esc(it.texto)}</span></div>
    <div class="botoes">
      <button class="b b-ok ${r.r === 'C' ? 'on' : ''}" data-r="C">✓ Conforme</button>
      <button class="b b-nc ${r.r === 'NC' ? 'on' : ''}" data-r="NC">✕ Não conforme</button>
      <button class="b b-na ${r.r === 'NA' ? 'on' : ''}" data-r="NA" title="Não se aplica">N/A</button>
    </div>
    ${r.r === 'NC' ? `<div class="nc-box">
      <div><label class="lbl" for="obs-${it.key}">Observações</label>
        <textarea id="obs-${it.key}" data-campo="obs" placeholder="Descreva a não conformidade e a ação recomendada…">${esc(r.obs || '')}</textarea></div>
      <div class="form-grid duas">
        <div><label class="lbl" for="quem-${it.key}">Responsável pela execução <span class="opc">(opcional)</span></label>
          <input type="text" id="quem-${it.key}" data-campo="quem" list="dl-quem" value="${esc(r.quem || '')}" placeholder="Nome de quem vai executar" autocomplete="off"></div>
        <div><label class="lbl" for="prz-${it.key}">Prazo para adequação</label>
          <select id="prz-${it.key}" data-campo="prazo">${PRAZOS.map((p) => `<option value="${p}" ${p === (r.prazo || '') ? 'selected' : ''}>${p || 'Não definido'}</option>`).join('')}</select></div>
      </div>
      <div class="foto-acoes">
        <button class="b-cam" data-foto="cam">📷 Tirar foto</button>
        <button class="b-gal" data-foto="gal" title="Escolher da galeria">🖼️ Galeria</button>
      </div>
      ${fotos.length ? `<div class="fotos">${fotos.map((f) => `<div class="foto"><img src="${f.data}" alt="Foto"><button data-delfoto="${f.id}" aria-label="Excluir foto">×</button></div>`).join('')}</div>` : ''}
    </div>` : ''}
  </div>`;
}

async function telaSecao(id) {
  const sec = CHECKLIST.find((s) => s.id === id);
  if (!sec) return ir('#/');
  await carregarFotos();
  const idx = CHECKLIST.indexOf(sec);
  const ant = CHECKLIST[idx - 1], prox = CHECKLIST[idx + 1];
  const na = !!INSP.secNA[id];

  let html = '';
  if (na) {
    html = `<div class="na-banner">
      <b>Este item foi marcado como “Não se aplica”.</b>
      <p>No relatório ele aparece como não aplicável à propriedade, sem os subitens. As respostas que já existiam continuam guardadas.</p>
      <button class="btn btn-ghost" data-desfazna>Desfazer e avaliar os subitens</button>
    </div>`;
  } else {
    const locais = estruturaSecao(INSP, sec);
    locais.forEach((l) => {
      html += `<div class="local-head ${l.multi ? 'multi' : ''}">
        ${l.multi ? `<div class="local-titulo">${esc(sec.titulo)}</div>` : ''}
        <div class="local-campos">
          <input type="text" data-localnome="${l.prefixo}" value="${esc(l.nome)}" placeholder="Identificação do local (opcional) – ex.: Sede, Retiro" aria-label="Identificação do local">
          ${l.multi ? `<button class="b-rem" data-remlocal="${l.sid}">Remover</button>` : ''}
        </div>
      </div>`;
      sec.grupos.forEach((g, gIdx) => {
        l.blocos.filter((b) => b.gIdx === gIdx).forEach((b) => {
          if (b.rotulo) {
            html += `<div class="grupo-rotulo">${esc(b.rotulo)}
              ${b.repetivel ? `<input type="text" data-instnome="${b.instKey}" value="${esc(b.nomeInst)}" placeholder="Identificação (opcional)" aria-label="Identificação de ${esc(b.rotulo)}">
                <button class="b-rem" data-remgrp="${b.grpKey}|${b.gid}">Remover</button>` : ''}
            </div>`;
          }
          html += b.itens.map(htmlItem).join('');
        });
        if (g.repetivel) html += `<button class="b-add" data-addgrp="${l.prefixo}:${gIdx}">＋ Adicionar ${esc(g.rotulo)}</button>`;
      });
    });
    html += `<button class="b-add b-add-local" data-addlocal>＋ Adicionar outro local: ${esc(sec.titulo)}</button>`;
  }

  const c = contar(INSP, sec);
  const nomes = nomesResponsaveis();
  app.innerHTML = `
  <div class="wrap">
    <div class="topbar">
      <button class="btn-voltar" data-nav="#/" aria-label="Voltar">‹</button>
      <h1>${sec.id}. ${esc(sec.titulo)}<span class="sub" id="sec-cont">${na ? 'Não se aplica' : `${c.resp}/${c.total} respondidos · ${c.NC} não conforme${c.NC === 1 ? '' : 's'}`}</span></h1>
    </div>
    ${sec.nota ? `<div class="nota">ℹ️ ${esc(sec.nota)}</div>` : ''}
    ${html}
    <datalist id="dl-quem">${nomes.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
  </div>
  <div class="rodape"><div class="in">
    ${ant ? `<button class="btn btn-ghost" data-nav="#/s/${ant.id}">‹ ${ant.id}</button>` : ''}
    <button class="btn btn-sec" data-nav="#/">☰ Itens</button>
    ${prox ? `<button class="btn btn-pri" data-nav="#/s/${prox.id}">${ant ? '' : 'Próximo '}${prox.id} ›</button>` : `<button class="btn btn-pri" data-nav="#/finalizar">Finalizar ›</button>`}
  </div></div>`;

  const atualizarCont = () => {
    const c2 = contar(INSP, sec);
    $('#sec-cont').textContent = `${c2.resp}/${c2.total} respondidos · ${c2.NC} não conforme${c2.NC === 1 ? '' : 's'}`;
  };
  const refazItem = (key) => {
    const el = $(`.item[data-key="${CSS.escape(key)}"]`);
    const it = itensDaSecao(INSP, sec).find((x) => x.key === key);
    if (el && it) el.outerHTML = htmlItem(it);
  };
  const redesenhar = () => { const y = window.scrollY; telaSecao(id).then(() => window.scrollTo(0, y)); };

  /** Apaga respostas, nomes, blocos e fotos cujo identificador começa com o prefixo. */
  async function apagarPrefixo(pref) {
    Object.keys(INSP.resp).forEach((k) => { if (k.startsWith(pref + ':')) delete INSP.resp[k]; });
    Object.keys(INSP.instNomes).forEach((k) => { if (k.startsWith(pref + ':') || k === 'S:' + pref) delete INSP.instNomes[k]; });
    Object.keys(INSP.grpInst).forEach((k) => { if (k.startsWith(pref + ':')) delete INSP.grpInst[k]; });
    const fotos = (await DB.fotosDa(INSP.id)).filter((f) => f.key.startsWith(pref + ':'));
    for (const f of fotos) await DB.del('fotos', f.id);
  }
  const temRespostas = (pref) => Object.keys(INSP.resp).some((k) => k.startsWith(pref + ':') && INSP.resp[k]?.r);

  app.onclick = async (e) => {
    const nav = e.target.closest('[data-nav]'); if (nav) return ir(nav.dataset.nav);
    if (e.target.closest('[data-desfazna]')) { delete INSP.secNA[id]; marcarEditada(); await salvarJa(); return telaSecao(id); }
    const itemEl = e.target.closest('.item');
    const btnR = e.target.closest('[data-r]');
    if (btnR && itemEl) {
      const key = itemEl.dataset.key, r = btnR.dataset.r;
      const atual = INSP.resp[key] || {};
      if (atual.r === r) { // tocar de novo desmarca
        if (r === 'NC' && (atual.obs || atual.quem || (FOTOS_CACHE[key] || []).length) && !confirm('Desmarcar "Não conforme"? A observação será mantida, mas não aparecerá no relatório.')) return;
        INSP.resp[key] = { ...atual, r: null };
      } else INSP.resp[key] = { ...atual, r };
      marcarEditada();
      refazItem(key); atualizarCont(); await salvarJa();
      if (r === 'NC' && INSP.resp[key].r === 'NC') setTimeout(() => $(`.item[data-key="${CSS.escape(key)}"] textarea`)?.focus({ preventScroll: true }), 50);
      return;
    }
    const bf = e.target.closest('[data-foto]');
    if (bf && itemEl) return capturarFoto(itemEl.dataset.key, bf.dataset.foto === 'cam', sec, refazItem);
    const df = e.target.closest('[data-delfoto]');
    if (df && itemEl) {
      if (!confirm('Excluir esta foto?')) return;
      await DB.del('fotos', df.dataset.delfoto);
      await carregarFotos(); refazItem(itemEl.dataset.key); return;
    }
    // locais (item inteiro repetido)
    if (e.target.closest('[data-addlocal]')) {
      INSP.secInst[id] = [...idsLocais(INSP, sec), idCurto()];
      marcarEditada(); await salvarJa();
      await telaSecao(id);
      const campos = $$('[data-localnome]'); const ult = campos[campos.length - 1];
      ult?.scrollIntoView({ block: 'center' }); ult?.focus({ preventScroll: true });
      return toast('Novo local adicionado – dê um nome a ele');
    }
    const rl = e.target.closest('[data-remlocal]');
    if (rl) {
      const sid = rl.dataset.remlocal, pref = prefixoLocal(id, sid);
      const nome = INSP.instNomes['S:' + pref];
      if (!confirm(`Remover o local${nome ? ' "' + nome + '"' : ''} e todas as respostas e fotos dele?`)) return;
      await apagarPrefixo(pref);
      INSP.secInst[id] = idsLocais(INSP, sec).filter((x) => x !== sid);
      marcarEditada(); await salvarJa(); return redesenhar();
    }
    // blocos repetíveis (ex.: poços)
    const ag = e.target.closest('[data-addgrp]');
    if (ag) {
      const k = ag.dataset.addgrp;
      INSP.grpInst[k] = [...(INSP.grpInst[k] ?? ['0']), idCurto()];
      marcarEditada(); await salvarJa(); return redesenhar();
    }
    const rg = e.target.closest('[data-remgrp]');
    if (rg) {
      const [k, gid] = rg.dataset.remgrp.split('|'), pref = `${k}:${gid}`;
      if (temRespostas(pref) && !confirm('Remover este bloco e as respostas dele?')) return;
      await apagarPrefixo(pref); delete INSP.instNomes[pref];
      INSP.grpInst[k] = (INSP.grpInst[k] ?? ['0']).filter((x) => x !== gid);
      marcarEditada(); await salvarJa(); return redesenhar();
    }
  };
  app.oninput = (e) => {
    const t = e.target;
    const itemEl = t.closest('.item');
    if (itemEl && t.dataset.campo) {
      const key = itemEl.dataset.key;
      INSP.resp[key] = { ...(INSP.resp[key] || {}), [t.dataset.campo]: t.value };
      salvarDepois();
    }
    if (t.dataset.instnome) { INSP.instNomes[t.dataset.instnome] = t.value; salvarDepois(); }
    if (t.dataset.localnome) { INSP.instNomes['S:' + t.dataset.localnome] = t.value; salvarDepois(); }
  };
  app.onchange = app.oninput;
}

/* ---------- câmera / fotos ---------- */
let ultimaPosicao = null;
function obterPosicao() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(ultimaPosicao);
    navigator.geolocation.getCurrentPosition(
      (p) => { ultimaPosicao = { lat: p.coords.latitude, lon: p.coords.longitude }; resolve(ultimaPosicao); },
      () => resolve(ultimaPosicao),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 120000 }
    );
  });
}

function escolherArquivo({ camera = false, multiplo = false } = {}) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.className = 'hidden-input';
    if (camera) inp.setAttribute('capture', 'environment');
    if (multiplo) inp.multiple = true;
    document.body.appendChild(inp);
    inp.onchange = () => { const a = [...inp.files]; inp.remove(); resolve(a); };
    inp.click();
  });
}

async function capturarFoto(key, camera, sec, refazItem) {
  const posP = obterPosicao(); // em paralelo enquanto a câmera abre
  const arquivos = await escolherArquivo({ camera, multiplo: !camera });
  if (!arquivos.length) return;
  overlay('Processando foto…');
  try {
    const pos = await Promise.race([posP, new Promise((r) => setTimeout(() => r(ultimaPosicao), 3000))]);
    const it = itensDaSecao(INSP, sec).find((x) => x.key === key);
    for (const f of arquivos) {
      const ts = camera ? Date.now() : (f.lastModified || Date.now());
      const foto = await processarImagem(f, { ts, pos, ref: it ? `Item ${it.num}` : '' });
      await DB.put('fotos', { id: uid(), inspId: INSP.id, key, ts, gps: pos, ...foto });
    }
    marcarEditada();
    await carregarFotos(); refazItem(key); salvarJa();
    toast(arquivos.length > 1 ? `${arquivos.length} fotos adicionadas` : 'Foto adicionada');
  } catch (err) {
    console.error(err); toast('Não foi possível processar a imagem: ' + err.message, 5000);
  } finally { overlay(false); }
}

function carregarImagem(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('formato de imagem não suportado')); };
    img.src = url;
  });
}

/** Redimensiona (máx. 1280 px), comprime (JPEG 70%) e grava data/hora/GPS na foto. */
async function processarImagem(file, { ts, pos, ref }) {
  const img = await carregarImagem(file);
  const MAX = 1280;
  let w = img.naturalWidth, h = img.naturalHeight;
  const k = Math.min(1, MAX / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const fs = Math.max(16, Math.round(Math.max(w, h) / 40));
  const linhas = [dataHoraBR(ts) + (ref ? '  ·  ' + ref : '')];
  if (pos) linhas.push(`GPS ${pos.lat.toFixed(6)}, ${pos.lon.toFixed(6)}`);
  const bh = linhas.length * fs * 1.35 + fs * 0.6;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, h - bh, w, bh);
  ctx.fillStyle = '#fff'; ctx.font = `600 ${fs}px sans-serif`; ctx.textBaseline = 'top';
  linhas.forEach((l, i) => ctx.fillText(l, fs * 0.6, h - bh + fs * 0.35 + i * fs * 1.35));
  return { data: cv.toDataURL('image/jpeg', 0.7), w, h };
}

/** Logo enviada: até 800 px, PNG (mantém fundo transparente) ou JPEG se ficar grande. */
async function processarLogo(file) {
  const img = await carregarImagem(file);
  const k = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  let data = cv.toDataURL('image/png'), fmt = 'PNG';
  if (data.length > 1.4e6) {
    const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    const x = c2.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(cv, 0, 0);
    data = c2.toDataURL('image/jpeg', 0.88); fmt = 'JPEG';
  }
  return { id: 'l-' + uid(), nome: (file.name || 'Logo').replace(/\.[^.]+$/, '').slice(0, 40), data, w, h, fmt, criadoEm: Date.now() };
}

/* ---------- logos: leitura ---------- */
const slotsAtivos = (insp) => (insp.logosModo === 'personalizado' ? insp.logos : LOGOS_INICIAIS);
async function infoLogo(id) {
  if (!id) return null;
  if (LOGOS_PADRAO[id]) return LOGOS_PADRAO[id];
  return (await DB.get('logos', id)) || null;
}
/** Logos prontas para o PDF: { esq, dir, cliente } com data URL, proporção e formato. */
async function logosParaPDF(insp) {
  const s = slotsAtivos(insp), out = {};
  for (const slot of ['esq', 'dir', 'cliente']) {
    const L = await infoLogo(s[slot]);
    out[slot] = L ? { data: L.data || (await urlParaDataURL(L.src)), w: L.w, h: L.h, fmt: L.fmt, alias: 'logo-' + L.id } : null;
  }
  return out;
}

/* =========================================================
 * FINALIZAR – dados da empresa, logos e assinaturas
 * ========================================================= */
async function telaFinalizar() {
  const d = INSP.dados, tot = contarTudo(INSP), pend = tot.total - tot.resp;
  const ncSemObs = listarNCs(INSP, []).filter((n) => !(n.r.obs || '').trim()).length;
  const pers = INSP.logosModo === 'personalizado';
  const slots = slotsAtivos(INSP);
  const infos = {};
  for (const k of ['esq', 'dir', 'cliente']) infos[k] = await infoLogo(slots[k]);

  const slotHtml = (k) => {
    const L = infos[k];
    return `<div class="logo-slot">
      <div class="logo-prev">${L ? `<img src="${esc(L.data || L.src)}" alt="${esc(L.nome)}">` : '<span>Nenhuma</span>'}</div>
      <div class="logo-info"><b>${ROTULO_SLOT[k]}</b><small>${L ? esc(L.nome) : k === 'cliente' ? 'Opcional' : 'Sem logo'}</small></div>
      <button class="mini" data-trocarlogo="${k}">${L ? 'Trocar' : 'Escolher'}</button>
    </div>`;
  };

  app.innerHTML = `
  <div class="wrap">
    <div class="topbar">
      <button class="btn-voltar" data-nav="#/" aria-label="Voltar">‹</button>
      <h1>Finalizar inspeção<span class="sub">Dados, logos e termo de ciência</span></h1>
    </div>

    ${pend ? `<div class="alerta" style="margin-bottom:12px">⚠️ ${pend} ${pend === 1 ? 'item ainda não foi respondido e aparecerá' : 'itens ainda não foram respondidos e aparecerão'} como <b>"Não avaliado"</b> no relatório.</div>` : ''}
    ${ncSemObs ? `<div class="alerta" style="margin-bottom:12px">⚠️ ${ncSemObs} não conformidade(s) sem observação escrita.</div>` : ''}

    <div class="card form-grid">
      <h3>Dados da empresa inspecionada</h3>
      <div><label class="lbl" for="f-empresa">Empresa (razão social) *</label><input type="text" id="f-empresa" data-d="empresa" value="${esc(d.empresa)}" autocomplete="organization"></div>
      <div><label class="lbl" for="f-fazenda">Fazenda / propriedade *</label><input type="text" id="f-fazenda" data-d="fazenda" value="${esc(d.fazenda)}"></div>
      <div class="form-grid duas">
        <div><label class="lbl" for="f-data">Data da inspeção *</label><input type="date" id="f-data" data-d="data" value="${esc(d.data)}"></div>
        <div><label class="lbl" for="f-cidade">Local de emissão</label><input type="text" id="f-cidade" data-d="cidade" value="${esc(d.cidade)}"></div>
      </div>
      <div><label class="lbl" for="f-obs">Observações gerais (opcional)</label><textarea id="f-obs" data-d="obsGerais" placeholder="Considerações gerais sobre a propriedade…">${esc(d.obsGerais)}</textarea></div>
    </div>

    <div class="card form-grid" id="card-logos">
      <h3>Logos do relatório</h3>
      <div class="segmento" role="radiogroup" aria-label="Logos do relatório">
        <button role="radio" aria-checked="${!pers}" class="${!pers ? 'on' : ''}" data-logomodo="padrao">Padrão</button>
        <button role="radio" aria-checked="${pers}" class="${pers ? 'on' : ''}" data-logomodo="personalizado">Personalizar</button>
      </div>
      ${pers
        ? `<div class="logo-slots">${slotHtml('esq')}${slotHtml('dir')}${slotHtml('cliente')}</div>
           <label class="check"><input type="checkbox" id="logo-padrao-futuro"> Usar estas logos nas próximas inspeções</label>`
        : `<div class="logo-slots">${slotHtml('esq').replace(/<button[^]*?<\/button>/, '')}${slotHtml('dir').replace(/<button[^]*?<\/button>/, '')}</div>
           <div class="muted">As logos ficam no topo de todas as páginas, nas mesmas posições. Em “Personalizar” você troca qualquer uma delas ou inclui a logo do cliente na capa.</div>`}
    </div>

    <div class="card form-grid">
      <h3>Termo de Ciência e Responsabilidade</h3>
      <div class="form-grid duas">
        <div><label class="lbl" for="f-resp">Nome do responsável pela empresa</label><input type="text" id="f-resp" data-d="responsavel" value="${esc(d.responsavel)}" autocomplete="name"></div>
        <div><label class="lbl" for="f-cargo">Cargo</label><input type="text" id="f-cargo" data-d="cargoResp" value="${esc(d.cargoResp)}"></div>
      </div>
      <div><label class="lbl">Assinatura do responsável (opcional)</label>${htmlAssin('resp')}</div>
      <div><label class="lbl">Assinatura de ${esc(CONFIG.emissor.profissional)} (opcional)</label>${htmlAssin('prof')}</div>
      <div class="muted">Se não assinar na tela, o PDF sai com a linha em branco para assinatura física.</div>
    </div>
  </div>
  <div class="rodape"><div class="in">
    <button class="btn btn-pri" id="gerar">📄 Gerar relatório PDF</button>
  </div></div>`;

  ['resp', 'prof'].forEach((q) => iniciarAssin(q));
  const redesenhar = () => { const y = window.scrollY; telaFinalizar().then(() => window.scrollTo(0, y)); };

  app.oninput = (e) => {
    const k = e.target.dataset.d; if (k) { INSP.dados[k] = e.target.value; salvarDepois(); }
  };
  app.onchange = (e) => {
    app.oninput(e);
    if (e.target.id === 'logo-padrao-futuro') {
      CONFIG.logos = e.target.checked ? { modo: INSP.logosModo, slots: { ...INSP.logos } } : null;
      salvarConfig(CONFIG); toast(e.target.checked ? 'Logos salvas como padrão' : 'Padrão restaurado para as próximas');
    }
  };
  app.onclick = async (e) => {
    const nav = e.target.closest('[data-nav]'); if (nav) return ir(nav.dataset.nav);
    const lm = e.target.closest('[data-logomodo]');
    if (lm) { INSP.logosModo = lm.dataset.logomodo; await salvarJa(); return redesenhar(); }
    const tl = e.target.closest('[data-trocarlogo]');
    if (tl) return escolherLogo(tl.dataset.trocarlogo, redesenhar);
    if (e.target.closest('#gerar')) {
      if (!INSP.dados.empresa.trim() || !INSP.dados.fazenda.trim() || !INSP.dados.data) {
        toast('Preencha empresa, fazenda e data'); (!INSP.dados.empresa.trim() ? $('#f-empresa') : !INSP.dados.fazenda.trim() ? $('#f-fazenda') : $('#f-data')).focus(); return;
      }
      await gerarRelatorio();
    }
  };
  const chk = $('#logo-padrao-futuro');
  if (chk && CONFIG.logos && CONFIG.logos.modo === 'personalizado' && JSON.stringify(CONFIG.logos.slots) === JSON.stringify(INSP.logos)) chk.checked = true;
}

async function escolherLogo(slot, depois) {
  const salvas = (await DB.all('logos')).sort((a, b) => b.criadoEm - a.criadoEm);
  const atual = INSP.logos[slot];
  const opcoes = [...Object.values(LOGOS_PADRAO), ...salvas];
  const bg = abrirSheet(`Logo – ${ROTULO_SLOT[slot]}`, `
    <div class="logo-grid">
      ${opcoes.map((o) => `<div class="logo-op ${atual === o.id ? 'on' : ''}">
        <button data-logo="${o.id}"><img src="${esc(o.data || o.src)}" alt=""><span>${esc(o.nome)}</span></button>
        ${o.src ? '' : `<button class="logo-del" data-dellogo="${o.id}" aria-label="Excluir ${esc(o.nome)}">×</button>`}
      </div>`).join('')}
    </div>
    <div class="col">
      <button class="btn btn-azul" data-uplogo>📁 Enviar imagem do celular</button>
      <button class="btn btn-ghost" data-logo="">${slot === 'cliente' ? 'Sem logo do cliente' : 'Nenhuma logo nesta posição'}</button>
    </div>
    <p class="muted">Use PNG com fundo transparente ou JPG com fundo branco. As imagens enviadas ficam salvas no celular para as próximas inspeções.</p>`);

  const definir = async (id) => {
    INSP.logos[slot] = id; marcarEditada(); await salvarJa(); fecharSheet(); depois();
  };
  bg.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-dellogo]');
    if (del) {
      if (!confirm('Excluir esta logo do celular?')) return;
      await DB.del('logos', del.dataset.dellogo);
      Object.keys(INSP.logos).forEach((k) => { if (INSP.logos[k] === del.dataset.dellogo) INSP.logos[k] = ''; });
      await salvarJa(); fecharSheet(); depois(); return;
    }
    const b = e.target.closest('[data-logo]');
    if (b) return definir(b.dataset.logo);
    if (e.target.closest('[data-uplogo]')) {
      const [f] = await escolherArquivo();
      if (!f) return;
      overlay('Preparando logo…');
      try { const L = await processarLogo(f); await DB.put('logos', L); overlay(false); await definir(L.id); toast('Logo adicionada'); }
      catch (err) { overlay(false); toast('Não foi possível usar a imagem: ' + err.message, 5000); }
    }
  });
}

function htmlAssin(q) {
  return `<div class="assin" id="assin-${q}"><canvas></canvas><button class="limpar" type="button">Limpar</button><div class="dica">${INSP.assinaturas[q] ? '' : 'Assine aqui com o dedo'}</div></div>`;
}
function iniciarAssin(q) {
  const box = $('#assin-' + q), cv = $('canvas', box), dica = $('.dica', box);
  const dpr = window.devicePixelRatio || 1;
  const r = cv.getBoundingClientRect();
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
  ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0a2540';
  if (INSP.assinaturas[q]) { const im = new Image(); im.onload = () => ctx.drawImage(im, 0, 0, r.width, r.height); im.src = INSP.assinaturas[q]; }
  let des = false, last;
  const pt = (e) => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  cv.addEventListener('pointerdown', (e) => { des = true; last = pt(e); cv.setPointerCapture(e.pointerId); dica.textContent = ''; });
  cv.addEventListener('pointermove', (e) => {
    if (!des) return; const p = pt(e);
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p;
  });
  const fim = () => { if (!des) return; des = false; INSP.assinaturas[q] = cv.toDataURL('image/png'); salvarDepois(); };
  cv.addEventListener('pointerup', fim); cv.addEventListener('pointercancel', fim);
  $('.limpar', box).onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); INSP.assinaturas[q] = null; dica.textContent = 'Assine aqui com o dedo'; salvarDepois(); };
}

const limparNomeArq = (s) => semAcento(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_');
function nomeArquivo(insp) {
  return `Relatorio_Inspecao_${limparNomeArq(insp.dados.fazenda) || 'Fazenda'}_${insp.dados.data}.pdf`;
}

async function gerarRelatorio() {
  overlay('Gerando relatório PDF…');
  try {
    await salvarJa();
    const fotos = await DB.fotosDa(INSP.id);
    const logos = await logosParaPDF(INSP);
    const blob = await gerarPDF(INSP, fotos, CONFIG.emissor, logos);
    INSP.status = 'finalizada'; INSP.teams = null; INSP.emissor = { ...CONFIG.emissor };
    await DB.put('pdfs', { inspId: INSP.id, blob, nome: nomeArquivo(INSP), geradoEm: Date.now() });
    await salvarJa();
    overlay(false);
    ir('#/relatorio'); // o envio ao Teams só acontece quando a pessoa toca em "Enviar para o Teams"
  } catch (err) {
    console.error(err); overlay(false); toast('Erro ao gerar PDF: ' + err.message, 6000);
  }
}

/* =========================================================
 * RELATÓRIO GERADO – salvar, imprimir, compartilhar, Teams
 * ========================================================= */
async function telaRelatorio() {
  const pdf = await DB.get('pdfs', INSP.id);
  if (!pdf) return ir('#/finalizar');
  const arquivo = new File([pdf.blob], pdf.nome, { type: 'application/pdf' });
  const podeCompartilhar = !!(navigator.canShare && navigator.canShare({ files: [arquivo] }));
  const url = URL.createObjectURL(pdf.blob);
  const mb = (pdf.blob.size / 1048576).toFixed(1);
  const t = INSP.teams;
  const temTeams = teamsConfigurado();
  const nFotos = listarNCs(INSP, await DB.fotosDa(INSP.id)).reduce((a, n) => a + n.fotos.length, 0);
  const ios = ehIOS();

  const statusTeams = t?.webUrl
    ? `<div class="sucesso">✅ Enviado ao canal em ${dataHoraBR(t.em)}${t.fotos ? ` (PDF + ${t.fotos} foto${t.fotos > 1 ? 's' : ''})` : ''}. <a href="${esc(t.webUrl)}" target="_blank" rel="noopener">Abrir pasta no SharePoint</a></div>`
    : !temTeams ? '<div class="alerta">Envio ao Teams não configurado. Configure em ⚙️ Configurações → Microsoft Teams.</div>'
    : '<div class="muted">Ainda não enviado. O relatório só vai para o Teams quando você tocar no botão abaixo.</div>';

  app.innerHTML = `
  <div class="wrap">
    <div class="topbar">
      <button class="btn-voltar" data-nav="#/" aria-label="Voltar">‹</button>
      <h1>Relatório gerado<span class="sub">${esc(pdf.nome)} · ${mb} MB</span></h1>
    </div>
    <div class="sucesso" style="margin-bottom:14px">✅ Relatório de <b>${esc(INSP.dados.fazenda)}</b> gerado em ${dataHoraBR(pdf.geradoEm)}.</div>

    <div class="card col">
      <h3>Salvar ou imprimir no celular</h3>
      ${podeCompartilhar ? `<button class="btn btn-azul" id="compartilhar">📤 Compartilhar / Salvar / Imprimir</button>
        <div class="muted">Abre o menu do celular: salvar em Arquivos, imprimir, enviar por WhatsApp, e-mail…</div>` : ''}
      <a class="btn ${podeCompartilhar ? 'btn-sec' : 'btn-azul'}" href="${url}" download="${esc(pdf.nome)}">⬇️ Baixar PDF</a>
      <a class="btn btn-ghost" href="${url}" target="_blank" rel="noopener">👁️ Abrir PDF</a>
    </div>

    <div class="card col">
      <h3>Fotos na galeria do celular</h3>
      ${nFotos ? `<button class="btn btn-azul" id="fotos-galeria">🖼️ Salvar ${nFotos} foto${nFotos > 1 ? 's' : ''} na galeria</button>
        <div class="muted">${ios
          ? 'Abre o menu do iPhone: toque em <b>“Salvar Imagens”</b> e as fotos vão para o app Fotos.'
          : 'As fotos são baixadas para o celular e aparecem na galeria, no álbum <b>Download</b>. Se o celular perguntar, permita baixar vários arquivos.'}
          Os nomes seguem as legendas do PDF (ex.: NC-01-a - Item 1.3).</div>
        ${!ios && navigator.canShare ? '<button class="btn btn-ghost" id="fotos-compartilhar">📤 Compartilhar fotos</button>' : ''}`
        : '<div class="muted">Esta inspeção não tem fotos de não conformidades.</div>'}
    </div>

    <div class="card col">
      <h3>Microsoft Teams</h3>
      <div id="teams-status">${statusTeams}</div>
      ${temTeams ? `<button class="btn btn-pri" id="enviar-teams">${t?.webUrl ? '🔁 Enviar novamente' : '☁️ Enviar para o Teams'}</button>` : `<button class="btn btn-ghost" data-nav="#/config">⚙️ Configurar Teams</button>`}
    </div>

    <div class="card col">
      <button class="btn btn-ghost" data-nav="#/">✏️ Voltar e editar o checklist</button>
      <div class="muted">Se editar algo depois, gere o relatório novamente em "Finalizar".</div>
    </div>
  </div>`;

  app.oninput = app.onchange = null;
  app.onclick = async (e) => {
    const nav = e.target.closest('[data-nav]'); if (nav) return ir(nav.dataset.nav);
    if (e.target.closest('#compartilhar')) {
      try { await navigator.share({ files: [arquivo], title: pdf.nome }); }
      catch (err) { if (err.name !== 'AbortError') toast('Não foi possível compartilhar: ' + err.message); }
    }
    if (e.target.closest('#enviar-teams')) enviarTeams();
    if (e.target.closest('#fotos-galeria')) salvarFotosGaleria(ios ? 'compartilhar' : 'baixar');
    if (e.target.closest('#fotos-compartilhar')) salvarFotosGaleria('compartilhar');
  };
}

const ehIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Fotos das não conformidades como arquivos JPG, com os mesmos nomes usados no Teams. */
async function arquivosDasFotos() {
  const ncs = listarNCs(INSP, await DB.fotosDa(INSP.id));
  const out = [];
  for (const n of ncs) for (const f of n.fotos) {
    const blob = await (await fetch(f.data)).blob();
    out.push(new File([blob], nomeFotoTeams(n, f), { type: 'image/jpeg', lastModified: f.ts }));
  }
  return out;
}

/**
 * Guarda as fotos no celular. Um app web não grava direto na galeria:
 *  - iPhone: menu de compartilhar → "Salvar Imagens" (vão para o app Fotos);
 *  - Android: download de cada foto (aparecem na galeria, álbum Download).
 */
async function salvarFotosGaleria(modo) {
  try {
    const arquivos = await arquivosDasFotos();
    if (!arquivos.length) return toast('Nenhuma foto para salvar');
    if (modo === 'compartilhar') {
      if (!(navigator.canShare && navigator.canShare({ files: arquivos }))) { toast('Este celular não permite compartilhar várias fotos; use o download'); return salvarFotosGaleria('baixar'); }
      await navigator.share({ files: arquivos, title: `Fotos – ${INSP.dados.fazenda || 'inspeção'}` });
      return;
    }
    toast(`Baixando ${arquivos.length} foto${arquivos.length > 1 ? 's' : ''}…`);
    for (const f of arquivos) {
      const url = URL.createObjectURL(f);
      const a = document.createElement('a');
      a.href = url; a.download = f.name; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      await new Promise((r) => setTimeout(r, 450)); // intervalo para o navegador aceitar vários downloads
    }
    toast('Fotos salvas no celular ✅');
  } catch (err) {
    if (err.name !== 'AbortError') toast('Não foi possível salvar as fotos: ' + err.message, 5000);
  }
}

/** Nome do arquivo de cada foto no Teams, igual à legenda do PDF: "NC-01-a - Item 1.3.jpg" */
const nomeFotoTeams = (n, f) => `${n.cod}-${f.letra} - Item ${n.it.num}.jpg`;

async function enviarTeams() {
  const st = () => $('#teams-status');
  const setSt = (h) => { if (st()) st().innerHTML = h; };
  try {
    if (!Teams.pronto()) await Teams.iniciar(CONFIG.teams);
    if (!Teams.conta()) {
      localStorage.setItem('teamsPendente', INSP.id);
      localStorage.setItem('voltarPara', '#/relatorio');
      return Teams.entrar();
    }
    const pdf = await DB.get('pdfs', INSP.id);
    const ncs = listarNCs(INSP, await DB.fotosDa(INSP.id));
    const fotos = ncs.flatMap((n) => n.fotos.map((f) => ({ nome: nomeFotoTeams(n, f), data: f.data })));
    setSt('<div class="muted">⏳ Enviando para o Teams…</div>');
    toast('Enviando para o Teams…');
    const res = await Teams.enviarInspecao({
      pdfBlob: pdf.blob, pdfNome: pdf.nome, fotos, cfg: CONFIG.teams,
      fazenda: INSP.dados.fazenda, data: INSP.dados.data,
      progresso: (p) => setSt(`<div class="muted">⏳ Enviando… ${p}%</div>`),
    });
    INSP.teams = { em: Date.now(), webUrl: res.pastaUrl || res.pdfUrl, fotos: fotos.length };
    await salvarJa();
    localStorage.removeItem('teamsPendente');
    if (location.hash.startsWith('#/relatorio')) telaRelatorio();
    toast('Relatório enviado ao Teams ✅');
  } catch (err) {
    if (err.redirecionando) return; // vai para o login Microsoft e volta
    console.error(err);
    const offline = !navigator.onLine;
    setSt(`<div class="alerta">❌ ${offline ? 'Sem internet. O PDF está salvo no celular; envie quando tiver sinal.' : 'Falha no envio: ' + esc(err.message)}</div>`);
  }
}

/* =========================================================
 * HISTÓRICO
 * ========================================================= */
async function telaHistorico() {
  const lista = (await DB.all('inspecoes')).map(normalizar).sort((a, b) => b.atualizadoEm - a.atualizadoEm);
  app.innerHTML = `
  <div class="wrap">
    <div class="topbar">
      <button class="btn-voltar" data-nav="#/" aria-label="Voltar">‹</button>
      <h1>Inspeções salvas<span class="sub">${lista.length} no celular</span></h1>
    </div>
    ${lista.map((i) => {
      const c = contarTudo(i);
      const nome = [i.dados.empresa, i.dados.fazenda].filter(Boolean).join(' — ') || 'Sem identificação';
      return `<div class="card hist-item">
        <div class="secao-info" data-abrir="${i.id}">
          <div class="secao-nome">${esc(nome)} ${i.id === INSP.id ? '<span class="pill pend">atual</span>' : ''}</div>
          <div class="secao-meta">${i.dados.data ? dataBR(i.dados.data) : dataHoraBR(i.criadoEm)} · ${c.resp}/${c.total} · ${c.NC} NC ${i.status === 'finalizada' ? '· 📄 relatório' : ''} ${i.teams ? '· ☁️ Teams' : ''}</div>
        </div>
        <button class="mini" data-abrir="${i.id}">Abrir</button>
        <button class="mini perigo" data-apagar="${i.id}" aria-label="Excluir">🗑</button>
      </div>`;
    }).join('') || '<div class="card muted">Nenhuma inspeção salva.</div>'}
    <div class="muted" style="margin-top:12px">As inspeções ficam salvas somente neste celular. Gere o PDF e envie ao Teams para ter a cópia na nuvem.</div>
  </div>`;
  app.oninput = app.onchange = null;
  app.onclick = async (e) => {
    const nav = e.target.closest('[data-nav]'); if (nav) return ir(nav.dataset.nav);
    const ab = e.target.closest('[data-abrir]');
    if (ab) { await salvarJa(); INSP = normalizar(await DB.get('inspecoes', ab.dataset.abrir)); localStorage.setItem('inspAtual', INSP.id); return ir('#/'); }
    const ap = e.target.closest('[data-apagar]');
    if (ap) {
      if (!confirm('Excluir esta inspeção, suas fotos e o PDF? Esta ação não pode ser desfeita.')) return;
      await DB.apagarInspecao(ap.dataset.apagar);
      if (ap.dataset.apagar === INSP.id) { INSP = novaInspecao(); await salvarJa(); }
      toast('Inspeção excluída'); telaHistorico();
    }
  };
}

/* =========================================================
 * CONFIGURAÇÕES – emissor e Microsoft Teams
 * ========================================================= */
async function telaConfig() {
  const em = CONFIG.emissor, tm = CONFIG.teams;
  const conta = Teams.pronto() ? Teams.conta() : null;
  const url = location.origin + location.pathname;
  const exemplo = `${tm.subpasta || 'Relatórios de Inspeção'} › Fazenda Boa Vista › 2026-11-28`;
  app.innerHTML = `
  <div class="wrap">
    <div class="topbar">
      <button class="btn-voltar" data-nav="#/" aria-label="Voltar">‹</button>
      <h1>Configurações</h1>
    </div>

    <div class="card form-grid">
      <h3>Dados do emissor do relatório</h3>
      ${[['consultoria', 'Empresa de consultoria'], ['cnpj', 'CNPJ'], ['profissional', 'Profissional responsável'], ['cargo', 'Cargo / formação'], ['registro', 'Registro profissional (CREA)'], ['cidade', 'Cidade padrão de emissão']]
        .map(([k, l]) => `<div><label class="lbl" for="e-${k}">${l}</label><input type="text" id="e-${k}" data-em="${k}" value="${esc(em[k])}"></div>`).join('')}
    </div>

    <div class="card form-grid">
      <h3>Microsoft Teams</h3>
      <div class="muted">Preencha com os dados do aplicativo cadastrado no Microsoft Entra ID (veja o guia LEIA-ME). Endereço de redirecionamento a cadastrar:<br><code style="word-break:break-all">${esc(url)}</code></div>
      <div><label class="lbl" for="t-client">ID do aplicativo (cliente)</label><input type="text" id="t-client" data-tm="clientId" value="${esc(tm.clientId)}" placeholder="00000000-0000-0000-0000-000000000000" autocapitalize="off" spellcheck="false"></div>
      <div><label class="lbl" for="t-tenant">ID do diretório (locatário)</label><input type="text" id="t-tenant" data-tm="tenantId" value="${esc(tm.tenantId)}" placeholder="00000000-0000-0000-0000-000000000000" autocapitalize="off" spellcheck="false"></div>
      ${conta
        ? `<div class="sucesso">Conectado como <b>${esc(conta.username)}</b></div>
           <div><label class="lbl" for="t-team">Equipe</label><select id="t-team"><option value="">Carregando…</option></select></div>
           <div><label class="lbl" for="t-canal">Canal</label><select id="t-canal"><option value="">Escolha a equipe primeiro</option></select></div>
           <div><label class="lbl" for="t-sub">Pasta principal dentro do canal</label><input type="text" id="t-sub" data-tm="subpasta" value="${esc(tm.subpasta)}" placeholder="ex.: Relatórios de Inspeção"></div>
           <div class="estrutura">
             <b>Como os arquivos ficam organizados</b>
             <code>${esc(exemplo)}</code>
             <span>📄 Relatorio_Inspecao_Fazenda_Boa_Vista_2026-11-28.pdf</span>
             <span>📁 Fotos › NC-01-a - Item 1.3.jpg, NC-01-b - Item 1.3.jpg…</span>
           </div>
           <div class="muted">O relatório só é enviado quando você toca em “Enviar para o Teams”, na tela do relatório gerado.</div>
           <button class="btn btn-ghost" id="t-sair">Desconectar conta</button>`
        : `<button class="btn btn-azul" id="t-entrar">🔑 Entrar com conta Microsoft</button>`}
    </div>
    <div class="card form-grid">
      <h3>Ícone do app neste aparelho</h3>
      <div class="muted">Cada celular pode ter um ícone. Para trocar: envie as inspeções pendentes ao Teams, remova o ícone antigo da tela inicial e instale de novo abrindo o link do ícone desejado.</div>
      ${ICONES_APP.map((i) => `<div class="icone-op ${iconeDoAparelho() === i.id ? 'on' : ''}">
        <img src="${i.img}" alt="">
        <div class="icone-info"><b>${esc(i.nome)}</b>${iconeDoAparelho() === i.id ? '<span class="pill ok">neste aparelho</span>' : ''}
          <code>${esc(linkInstalacao(i.id))}</code></div>
        <button class="mini" data-copiar="${esc(linkInstalacao(i.id))}">Copiar</button>
      </div>`).join('')}
    </div>
    <div class="muted" style="text-align:center">Versão 4.0 · dados salvos neste aparelho</div>
  </div>`;

  app.onchange = app.oninput = (e) => {
    const t = e.target;
    if (t.dataset.em) CONFIG.emissor[t.dataset.em] = t.value;
    if (t.dataset.tm) CONFIG.teams[t.dataset.tm] = t.value.trim();
    if (t.dataset.tmck) CONFIG.teams[t.dataset.tmck] = t.checked;
    salvarConfig(CONFIG);
  };
  app.onclick = async (e) => {
    const nav = e.target.closest('[data-nav]'); if (nav) return ir(nav.dataset.nav);
    const cp = e.target.closest('[data-copiar]');
    if (cp) {
      try { await navigator.clipboard.writeText(cp.dataset.copiar); toast('Link copiado'); }
      catch (err) { prompt('Copie o link:', cp.dataset.copiar); }
      return;
    }
    if (e.target.closest('#t-entrar')) {
      if (!CONFIG.teams.clientId || !CONFIG.teams.tenantId) return toast('Preencha os dois IDs primeiro');
      try { await Teams.iniciar(CONFIG.teams, true); localStorage.setItem('voltarPara', '#/config'); await Teams.entrar(); }
      catch (err) { if (!err.redirecionando) toast('Erro: ' + err.message, 6000); }
    }
    if (e.target.closest('#t-sair')) { await Teams.sair(); CONFIG.teams.channelId = ''; salvarConfig(CONFIG); telaConfig(); }
  };

  if (conta) {
    const selT = $('#t-team'), selC = $('#t-canal');
    const carregarCanais = async (teamId) => {
      selC.innerHTML = '<option>Carregando…</option>';
      try {
        const canais = await Teams.canais(teamId);
        selC.innerHTML = '<option value="">Selecione…</option>' + canais.map((c) => `<option value="${esc(c.id)}" ${c.id === CONFIG.teams.channelId ? 'selected' : ''}>${esc(c.displayName)}</option>`).join('');
      } catch (err) { selC.innerHTML = '<option value="">Erro ao carregar</option>'; toast(err.message, 5000); }
    };
    try {
      const eqs = await Teams.equipes();
      selT.innerHTML = '<option value="">Selecione…</option>' + eqs.map((t) => `<option value="${esc(t.id)}" ${t.id === CONFIG.teams.teamId ? 'selected' : ''}>${esc(t.displayName)}</option>`).join('');
      if (CONFIG.teams.teamId) carregarCanais(CONFIG.teams.teamId);
    } catch (err) { if (!err.redirecionando) { selT.innerHTML = '<option value="">Erro ao carregar</option>'; toast(err.message, 5000); } }
    selT.onchange = (e) => { e.stopPropagation(); CONFIG.teams.teamId = selT.value; CONFIG.teams.channelId = ''; salvarConfig(CONFIG); if (selT.value) carregarCanais(selT.value); };
    selC.onchange = (e) => {
      e.stopPropagation(); CONFIG.teams.channelId = selC.value;
      CONFIG.teams.channelName = selC.selectedOptions[0]?.textContent || ''; salvarConfig(CONFIG);
      if (selC.value) toast('Canal salvo ✅');
    };
  }
}

/* ---------- inicialização ---------- */
(async function iniciar() {
  try {
    // Retorno do login Microsoft (precisa rodar antes do roteador)
    if (CONFIG.teams.clientId && CONFIG.teams.tenantId) {
      try { await Teams.iniciar(CONFIG.teams); } catch (e) { console.warn('MSAL', e); }
      const voltar = localStorage.getItem('voltarPara');
      if (voltar) { localStorage.removeItem('voltarPara'); history.replaceState(null, '', location.pathname + voltar); }
    }
    await carregarAtual();
    await render();
    const pend = localStorage.getItem('teamsPendente');
    if (pend && pend === INSP.id && Teams.pronto() && Teams.conta() && location.hash.startsWith('#/relatorio')) enviarTeams();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="wrap"><div class="card alerta" style="margin-top:20px">Erro ao iniciar o app: ${esc(err.message)}</div></div>`;
  }
})();
