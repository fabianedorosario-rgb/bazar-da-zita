/* =====================================================================
   Bazar da Zita · ponte entre o painel e o Supabase
   O painel foi feito para gravar no Claude. Este arquivo oferece as mesmas
   funções (db, fotos, downloads), só que gravando no seu Supabase.
   Não precisa mexer aqui: as chaves ficam em config.js.
   ===================================================================== */
(function () {
  'use strict';

  // link de convite ou de "esqueci a senha" chega com #...type=invite|recovery
  const hashInicial = new URLSearchParams(location.hash.replace(/^#/, ''));
  const tipoLink = hashInicial.get('type');
  const erroLink = hashInicial.get('error_description');
  const cfg = window.BZ_CONFIG || {};
  const configurado = cfg.url && cfg.chave && !/COLE_AQUI/.test(cfg.url + cfg.chave);
  const sb = window.BZ_CLIENT || (configurado && window.supabase ? window.supabase.createClient(cfg.url, cfg.chave) : null);
  const BUCKET = 'fotos';

  /* ---------- utilidades ---------- */
  const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
  const novoId = () => hex(10);                       // 20 caracteres, como o painel já usa
  const erro = (e, code) => { const x = new Error((e && e.message) || String(e)); x.code = code || (e && e.code) || 'erro'; x.original = e; return x; };
  const traduz = e => {
    const m = String((e && e.message) || '');
    if (/JWT|not authorized|permission|row-level|violates row/i.test(m)) return erro(e, 'permission_denied');
    if (/quota|exceeded|too large|Payload/i.test(m)) return erro(e, 'quota_exceeded');
    return erro(e, e && e.code);
  };

  window.bzFotoUrl = id => (cfg.url || '') + '/storage/v1/object/public/' + BUCKET + '/' + id + '.jpg';

  /* ---------- login ---------- */
  let sessaoPronta = null;
  function estilos() {
    if (document.getElementById('bz-login-css')) return;
    const st = document.createElement('style'); st.id = 'bz-login-css';
    st.textContent = `
      #bz-login{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:16px;overflow-y:auto;background:#FDF3EA}
      #bz-login form{width:100%;max-width:380px;background:#FDF3EA;border:1px solid var(--line,#EED9C8);border-radius:18px;padding:26px 22px;box-shadow:var(--shadow,0 8px 24px rgba(0,0,0,.08))}
      #bz-login h2{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
      #bz-login .logo{display:block;width:220px;max-width:70%;height:auto;margin:-6px auto 6px}
      #bz-login input{background:#fff}
      #bz-login p{margin:0 0 18px;color:var(--muted,#5E4540);text-align:center;font-size:14px}
      #bz-login label{display:block;font-weight:600;font-size:14px;margin:12px 0 4px}
      #bz-login input{width:100%;font:inherit;font-size:16px;padding:12px;border:1px solid var(--line,#EED9C8);border-radius:10px}
      #bz-login button{width:100%;margin-top:18px;padding:14px;border:0;border-radius:12px;background:var(--rose,#9E4F5B);color:#fff;font:700 16px var(--f-body,system-ui);cursor:pointer}
      #bz-login button:disabled{opacity:.6}
      #bz-login .msg{min-height:20px;margin-top:12px;color:var(--bad,#8A3F4C);font-size:14px;text-align:center}
      .bz-sair{background:none;border:0;padding:0;margin-left:8px;color:var(--rose,#9E4F5B);text-decoration:underline;cursor:pointer;font:inherit}`;
    document.head.appendChild(st);
  }
  function telaLogin(msgInicial) {
    estilos();
    return new Promise(resolve => {
      const box = document.createElement('div'); box.id = 'bz-login';
      box.innerHTML = `<form novalidate>
        <img class="logo" src="logo.jpg?v=3" alt=""><h2>Bazar da Zita</h2><p>Entre para abrir o painel</p>
        <label for="bz-email">E-mail</label><input id="bz-email" type="email" autocomplete="username" required>
        <label for="bz-senha">Senha</label><input id="bz-senha" type="password" autocomplete="current-password" required>
        <button type="submit">Entrar</button><div class="msg" role="alert"></div>
        <p style="margin:14px 0 0"><a href="#" id="bz-esqueci">Esqueci a senha</a></p></form>`;
      document.body.appendChild(box);
      const f = box.querySelector('form'), msg = box.querySelector('.msg'), btn = box.querySelector('button');
      msg.textContent = msgInicial || '';
      box.querySelector('#bz-esqueci').onclick = async ev => {
        ev.preventDefault();
        const email = f.querySelector('#bz-email').value.trim();
        if (!email) { msg.textContent = 'Digite o seu e-mail acima e clique de novo em "Esqueci a senha".'; return; }
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
        msg.style.color = error ? '' : 'var(--ok,#5F5520)';
        msg.textContent = error ? 'Não foi possível enviar agora. Tente de novo em alguns minutos.' : 'Se o e-mail tiver acesso, chega um link para criar uma senha nova.';
      };
      f.onsubmit = async ev => {
        ev.preventDefault();
        const email = f.querySelector('#bz-email').value.trim(), password = f.querySelector('#bz-senha').value;
        if (!email || !password) { msg.textContent = 'Preencha e-mail e senha.'; return; }
        btn.disabled = true; btn.textContent = 'Entrando…'; msg.textContent = '';
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) { msg.textContent = /invalid/i.test(error.message) ? 'E-mail ou senha incorretos.' : 'Não foi possível entrar. Verifique a internet.'; btn.disabled = false; btn.textContent = 'Entrar'; return; }
        box.remove(); resolve(data.session);
      };
    });
  }
  function telaNovaSenha() {
    estilos();
    return new Promise(resolve => {
      const box = document.createElement('div'); box.id = 'bz-login';
      box.innerHTML = `<form novalidate>
        <img class="logo" src="logo.jpg?v=3" alt=""><h2>Bazar da Zita</h2><p>Crie a sua senha de acesso ao painel</p>
        <label for="bz-s1">Nova senha (mínimo 8 caracteres)</label><input id="bz-s1" type="password" autocomplete="new-password" required>
        <label for="bz-s2">Repita a senha</label><input id="bz-s2" type="password" autocomplete="new-password" required>
        <button type="submit">Salvar senha e entrar</button><div class="msg" role="alert"></div></form>`;
      document.body.appendChild(box);
      const f = box.querySelector('form'), msg = box.querySelector('.msg'), btn = box.querySelector('button');
      f.onsubmit = async ev => {
        ev.preventDefault();
        const s1 = f.querySelector('#bz-s1').value, s2 = f.querySelector('#bz-s2').value;
        if (s1.length < 8) { msg.textContent = 'Use pelo menos 8 caracteres.'; return; }
        if (s1 !== s2) { msg.textContent = 'As duas senhas não são iguais.'; return; }
        btn.disabled = true; btn.textContent = 'Salvando…'; msg.textContent = '';
        const { error } = await sb.auth.updateUser({ password: s1 });
        if (error) { msg.textContent = /different|same/i.test(error.message) ? 'Use uma senha diferente da anterior.' : 'Não foi possível salvar. Tente de novo.'; btn.disabled = false; btn.textContent = 'Salvar senha e entrar'; return; }
        history.replaceState(null, '', location.pathname);
        box.remove(); resolve();
      };
    });
  }
  async function membro() {
    const { data, error } = await sb.from('membros').select('email').limit(1);
    return !error && data && data.length > 0;
  }
  function botaoSair(email) {
    const st = document.getElementById('status'); if (!st || document.querySelector('.bz-sair')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'bz-sair';
    b.textContent = 'Sair'; b.title = 'Sair da conta ' + email;
    b.onclick = async () => { await sb.auth.signOut(); location.reload(); };
    st.insertAdjacentElement('afterend', b);
  }
  function garantirSessao() {
    if (sessaoPronta) return sessaoPronta;
    sessaoPronta = (async () => {
      let { data: { session } } = await sb.auth.getSession();
      let aviso = erroLink ? 'O link do e-mail expirou ou já foi usado. Clique em "Esqueci a senha" para receber outro.' : '';
      if (erroLink) history.replaceState(null, '', location.pathname);
      if (session && (tipoLink === 'invite' || tipoLink === 'recovery')) await telaNovaSenha();
      for (;;) {
        if (!session) session = await telaLogin(aviso);
        if (await membro()) break;
        await sb.auth.signOut(); session = null;
        aviso = 'Este e-mail não tem acesso ao painel. Peça para incluir na lista de membros.';
      }
      estilos(); botaoSair(session.user.email);
      sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.reload(); });
      return session;
    })();
    return sessaoPronta;
  }

  /* ---------- banco de dados (mesmo formato que o painel usa) ---------- */
  const caches = {};      // tabela -> Map(id -> dados)
  const ouvintes = {};    // tabela -> [callback]

  function snapshot(t) {
    const docs = Array.from(caches[t].entries()).map(([id, d]) => ({ id, data: () => d }));
    return { docs, metadata: { fromCache: false } };
  }
  const agendados = new Set();
  function avisar(t) {
    if (agendados.has(t)) return; agendados.add(t);
    queueMicrotask(() => { agendados.delete(t); (ouvintes[t] || []).forEach(o => { try { o.ok(snapshot(t)); } catch (e) { console.error(e); } }); });
  }
  async function carregarTudo(t) {
    const m = new Map(), passo = 1000;
    for (let de = 0; ; de += passo) {
      const { data, error } = await sb.from(t).select('id,dados').order('id').range(de, de + passo - 1);
      if (error) throw traduz(error);
      data.forEach(r => m.set(r.id, r.dados || {}));
      if (data.length < passo) break;
    }
    caches[t] = m; avisar(t);
  }
  const canais = {};
  function ouvirMudancas(t) {
    if (canais[t]) return;
    let caiu = false;
    canais[t] = sb.channel('bz-' + t)
      .on('postgres_changes', { event: '*', schema: 'public', table: t }, p => {
        if (!caches[t]) return;
        if (p.eventType === 'DELETE') caches[t].delete(p.old && p.old.id);
        else if (p.new && p.new.id) caches[t].set(p.new.id, p.new.dados || {});
        avisar(t);
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED' && caiu) { caiu = false; carregarTudo(t).catch(e => console.error(e)); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') caiu = true;
      });
  }
  // ao voltar para o painel (celular que ficou bloqueado), recarrega os dados
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') Object.keys(caches).forEach(t => carregarTudo(t).catch(e => console.error(e)));
  });

  function referencia(t, id) {
    id = id || novoId();
    return {
      id,
      async set(dados) {
        const limpo = JSON.parse(JSON.stringify(dados || {}));
        const { error } = await sb.from(t).upsert({ id, dados: limpo });
        if (error) throw traduz(error);
        if (caches[t]) { caches[t].set(id, limpo); avisar(t); }
      },
      async update(campos) {
        const limpo = JSON.parse(JSON.stringify(campos || {}));
        const { error } = await sb.rpc('bz_atualizar', { p_tabela: t, p_id: id, p_campos: limpo });
        if (error) throw traduz(error);
        if (caches[t]) { caches[t].set(id, { ...(caches[t].get(id) || {}), ...limpo }); avisar(t); }
      },
      async delete() {
        const { error } = await sb.from(t).delete().eq('id', id);
        if (error) throw traduz(error);
        if (caches[t]) { caches[t].delete(id); avisar(t); }
      }
    };
  }
  const db = {
    collection(t) {
      return {
        doc: id => referencia(t, id),
        onSnapshot(ok, falha) {
          (ouvintes[t] = ouvintes[t] || []).push({ ok, falha });
          if (caches[t]) { ok(snapshot(t)); return () => {}; }
          ouvirMudancas(t);
          carregarTudo(t).catch(e => { console.error(e); if (falha) falha(e); });
          return () => {};
        }
      };
    }
  };

  /* ---------- fotos ---------- */
  const fotos = {
    async upload(blob, opts) {
      const id = (opts && opts.id && /^[0-9a-f]{32}$/.test(opts.id)) ? opts.id : hex(16);
      const { error } = await sb.storage.from(BUCKET).upload(id + '.jpg', blob, {
        contentType: (opts && opts.type) || blob.type || 'image/jpeg', upsert: !!(opts && opts.id), cacheControl: '31536000'
      });
      if (error) throw traduz(error);
      return { id };
    }
  };

  /* ---------- downloads (planilhas, PDF, backup) ---------- */
  const TIPOS = { json: 'application/json', csv: 'text/csv;charset=utf-8', pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const downloads = {
    async save({ filename, data }) {
      const ext = String(filename).split('.').pop().toLowerCase();
      const blob = data instanceof Blob ? data : new Blob([data], { type: TIPOS[ext] || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  };

  /* ---------- o painel pede as funções por aqui ---------- */
  window.claude = {
    async use(nome) {
      if (nome === 'downloads') return downloads;
      if (!sb) {
        if (nome === 'db') {
          const st = document.getElementById('status');
          setTimeout(() => { if (st) { st.textContent = 'Falta configurar o Supabase no arquivo config.js.'; st.className = 'status bad'; } }, 0);
        }
        return null;
      }
      await garantirSessao();
      if (nome === 'db') return db;
      if (nome === 'assets') return fotos;
      if (nome === 'user') return { can: async () => true };
      return null;
    }
  };
  window.bzSupabase = sb;
})();
