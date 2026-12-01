/* Envio do PDF para a pasta de um canal do Microsoft Teams (SharePoint) via Microsoft Graph.
 * Usa login delegado (a própria conta Microsoft da profissional) — sem servidor, sem custo extra. */
const Teams = (() => {
  const ESCOPOS = ['User.Read', 'Team.ReadBasic.All', 'Channel.ReadBasic.All', 'Files.ReadWrite.All'];
  const GRAPH = 'https://graph.microsoft.com/v1.0';
  let pca = null;
  let cfgAtual = '';

  function redirecionando() { const e = new Error('Redirecionando para login Microsoft'); e.redirecionando = true; return e; }

  async function iniciar(cfg, forcar) {
    const chave = cfg.clientId + '|' + cfg.tenantId;
    if (pca && chave === cfgAtual && !forcar) return;
    if (!window.msal) throw new Error('Biblioteca de login não carregada');
    pca = new msal.PublicClientApplication({
      auth: {
        clientId: cfg.clientId,
        authority: `https://login.microsoftonline.com/${cfg.tenantId}`,
        redirectUri: location.origin + location.pathname,
        navigateToLoginRequestUrl: false,
      },
      cache: { cacheLocation: 'localStorage' },
    });
    await pca.initialize();
    cfgAtual = chave;
    const r = await pca.handleRedirectPromise();
    if (r && r.account) pca.setActiveAccount(r.account);
    else if (!pca.getActiveAccount() && pca.getAllAccounts().length) pca.setActiveAccount(pca.getAllAccounts()[0]);
    if (location.hash.includes('code=') || location.hash.includes('error=')) history.replaceState(null, '', location.pathname);
  }

  const pronto = () => !!pca;
  const conta = () => (pca ? pca.getActiveAccount() : null);

  async function entrar() {
    await pca.loginRedirect({ scopes: ESCOPOS, prompt: 'select_account' });
    throw redirecionando();
  }
  async function sair() { if (pca) { await pca.clearCache(); } }

  async function token() {
    const account = conta();
    if (!account) { await entrar(); }
    try {
      const r = await pca.acquireTokenSilent({ scopes: ESCOPOS, account });
      return r.accessToken;
    } catch (e) {
      if (e instanceof msal.InteractionRequiredAuthError || /interaction_required|login_required|consent_required/.test(e.errorCode || '')) {
        if (!localStorage.getItem('voltarPara')) localStorage.setItem('voltarPara', location.hash || '#/');
        await pca.acquireTokenRedirect({ scopes: ESCOPOS, account });
        throw redirecionando();
      }
      throw e;
    }
  }

  async function graph(path, opts = {}) {
    const t = await token();
    const res = await fetch(path.startsWith('http') ? path : GRAPH + path, {
      ...opts,
      headers: { Authorization: 'Bearer ' + t, ...(opts.body && !(opts.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    });
    if (opts.aceitar404 && res.status === 404) return null;
    if (!res.ok) {
      let msg = res.status + ' ' + res.statusText;
      try { const j = await res.json(); msg = j.error?.message || msg; } catch (e) { /* sem json */ }
      if (res.status === 403) msg = 'Sem permissão (' + msg + '). Verifique o consentimento de administrador no Entra ID e se a conta é membro da equipe.';
      throw new Error(msg);
    }
    return res.status === 204 ? null : res.json();
  }

  const equipes = async () => (await graph('/me/joinedTeams?$select=id,displayName')).value.sort((a, b) => a.displayName.localeCompare(b.displayName));
  const canais = async (teamId) => (await graph(`/teams/${teamId}/channels?$select=id,displayName`)).value;

  const limparNome = (s) => (s || '').replace(/["*:<>?/\\|#%]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120);

  async function garantirPasta(driveId, parentId, nome) {
    const enc = encodeURIComponent(nome);
    const existente = await graph(`/drives/${driveId}/items/${parentId}:/${enc}`, { aceitar404: true });
    if (existente) return existente;
    try {
      return await graph(`/drives/${driveId}/items/${parentId}/children`, {
        method: 'POST', body: JSON.stringify({ name: nome, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
      });
    } catch (e) { // criada em paralelo
      return graph(`/drives/${driveId}/items/${parentId}:/${enc}`);
    }
  }

  /** Arquivo grande (PDF): sessão de upload em pedaços. Substitui se já existir. */
  async function enviarGrande(driveId, pastaId, nome, blob, avancar) {
    const sessao = await graph(`/drives/${driveId}/items/${pastaId}:/${encodeURIComponent(nome)}:/createUploadSession`, {
      method: 'POST', body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }),
    });
    const PEDACO = 327680 * 10; // múltiplo de 320 KiB exigido pela API
    let ini = 0, resultado = null;
    while (ini < blob.size) {
      const fim = Math.min(ini + PEDACO, blob.size);
      const res = await fetch(sessao.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${ini}-${fim - 1}/${blob.size}` },
        body: blob.slice(ini, fim),
      });
      if (!res.ok && res.status !== 202) throw new Error('Falha no envio do PDF (' + res.status + ')');
      if (res.status === 200 || res.status === 201) resultado = await res.json();
      avancar(fim - ini);
      ini = fim;
    }
    return resultado || {};
  }

  /**
   * Envia a inspeção organizada assim:
   *   Canal › [pasta principal] › [Fazenda] › [AAAA-MM-DD] › Relatorio.pdf
   *                                                       › Fotos › NC-01-a - Item 1.3.jpg …
   * Reenviar a mesma inspeção substitui o PDF e recria a pasta Fotos (sem deixar fotos antigas).
   */
  async function enviarInspecao({ pdfBlob, pdfNome, fotos, cfg, fazenda, data, progresso }) {
    if (!cfg.teamId || !cfg.channelId) throw new Error('Escolha a equipe e o canal em Configurações');
    const raiz = await graph(`/teams/${cfg.teamId}/channels/${encodeURIComponent(cfg.channelId)}/filesFolder`);
    const driveId = raiz.parentReference.driveId;
    let pasta = raiz;
    const partes = (cfg.subpasta || '').split('/').map(limparNome).filter(Boolean);
    partes.push(limparNome(fazenda) || 'Fazenda', data);
    for (const p of partes) pasta = await garantirPasta(driveId, pasta.id, p);

    const blobsFotos = await Promise.all(fotos.map(async (f) => ({ nome: limparNome(f.nome), blob: await (await fetch(f.data)).blob() })));
    const total = pdfBlob.size + blobsFotos.reduce((a, f) => a + f.blob.size, 0);
    let feito = 0;
    const avancar = (n) => { feito += n; progresso && progresso(Math.min(100, Math.round((feito / total) * 100))); };

    const pdf = await enviarGrande(driveId, pasta.id, pdfNome, pdfBlob, avancar);

    const antiga = await graph(`/drives/${driveId}/items/${pasta.id}:/Fotos`, { aceitar404: true });
    if (antiga) await graph(`/drives/${driveId}/items/${antiga.id}`, { method: 'DELETE' });
    if (blobsFotos.length) {
      const pf = await garantirPasta(driveId, pasta.id, 'Fotos');
      for (const f of blobsFotos) {
        await graph(`/drives/${driveId}/items/${pf.id}:/${encodeURIComponent(f.nome)}:/content`, {
          method: 'PUT', body: f.blob, headers: { 'Content-Type': 'image/jpeg' },
        });
        avancar(f.blob.size);
      }
    }
    return { pastaUrl: pasta.webUrl, pdfUrl: pdf.webUrl };
  }

  return { iniciar, pronto, conta, entrar, sair, equipes, canais, enviarInspecao };
})();
