// Finanças da Casa — planejamento do mês do casal.
// Mesmo Supabase e mesmo login do app de alimentação (mesma origem no GitHub Pages).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const folha = $('#folha');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const CATEGORIAS = ['Carro', 'Contas da casa', 'Moradia', 'Cartão', 'Dívidas', 'Educação', 'Saúde', 'Lazer', 'Mercado', 'Receita', 'Outros'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const hoje = () => new Date().toLocaleDateString('sv-SE');
const mesAtual = () => hoje().slice(0, 7) + '-01';
const nomeMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const dataCurta = (d) => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
function somaMes(m, delta) {
  const [a, mm] = m.split('-').map(Number);
  const d = new Date(a, mm - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
const diasAte = (d) => Math.round((new Date(d + 'T12:00') - new Date(hoje() + 'T12:00')) / 864e5);
const num = (v) => Number(String(v).replace(/\./g, '').replace(',', '.')) || 0;
const fmtCampo = (v) => v == null ? '' : Number(v).toFixed(2).replace('.', ',');

function guardar(k, v) { try { localStorage.setItem('fin-' + k, v); } catch {} }
function lembrar(k) { try { return localStorage.getItem('fin-' + k); } catch { return null; } }

const est = {
  eu: null, casaId: null, membros: [], pct: {},
  mes: mesAtual(), visao: lembrar('visao') || 'eu', aba: lembrar('aba') || 'mes',
  lanc: [], contas: [], envelopes: [], recorrentes: [], notas: [],
};

// ---------- sessão ----------
sb.auth.onAuthStateChange((_e, sessao) => {
  setTimeout(() => (sessao ? iniciar(sessao) : telaLogin()), 0);
});

function telaLogin() {
  app.innerHTML = `<main>
    <div class="topo"><div><p>Finanças da Casa</p><h1>Entrar</h1></div></div>
    <form class="cartao" id="login">
      <label>E-mail<input type="email" name="email" autocomplete="username" required></label>
      <label>Senha<input type="password" name="senha" autocomplete="current-password" required></label>
      <p class="erro" id="erro" hidden></p>
      <button class="botao" type="submit">Entrar</button>
    </form></main>`;
  $('#login').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    f.querySelector('button').disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value });
    if (error) { $('#erro').textContent = 'E-mail ou senha incorretos.'; $('#erro').hidden = false; f.querySelector('button').disabled = false; }
  };
}

let iniciado = false;
async function iniciar(sessao) {
  est.eu = sessao.user.id;
  if (iniciado) return;
  iniciado = true;
  try {
    const m = await sb.from('membro').select('casa_id, user_id, nome');
    if (m.error) throw m.error;
    if (!m.data.length) throw new Error('Este usuário ainda não faz parte de nenhuma casa.');
    est.casaId = m.data.find((x) => x.user_id === est.eu)?.casa_id ?? m.data[0].casa_id;
    est.membros = m.data.filter((x) => x.casa_id === est.casaId);
    const p = await sb.from('fin_participacao').select('user_id, percentual').eq('casa_id', est.casaId);
    est.pct = Object.fromEntries((p.data ?? []).map((x) => [x.user_id, Number(x.percentual) / 100]));
    for (const mb of est.membros) if (est.pct[mb.user_id] == null) est.pct[mb.user_id] = 1 / est.membros.length;
    await carregar();
    desenhar();
  } catch (e) {
    iniciado = false;
    app.innerHTML = `<main><div class="cartao"><p class="erro">${esc(e.message)}</p></div></main>`;
  }
}

// ---------- dados ----------
async function carregar() {
  await sb.rpc('fin_gerar_mes', { p_casa: est.casaId, p_mes: est.mes });
  const fimMes = somaMes(est.mes, 1);
  const [l, c, e, r, n] = await Promise.all([
    sb.from('fin_lancamento').select('*').eq('mes', est.mes).neq('status', 'cancelado').order('data', { ascending: true, nullsFirst: false }),
    sb.from('fin_conta').select('*').eq('ativo', true).order('criado_em'),
    sb.from('fin_envelope').select('*').eq('mes', est.mes).order('nome'),
    sb.from('fin_recorrente').select('*').order('descricao'),
    sb.from('nota_fiscal').select('id, data_compra, total, valor_bruto, desconto, pago_com, mercado(rede)').gte('data_compra', est.mes).lt('data_compra', fimMes).order('data_compra', { ascending: false }),
  ]);
  for (const x of [l, c, e, r]) if (x.error) throw x.error;
  est.lanc = l.data; est.contas = c.data; est.envelopes = e.data; est.recorrentes = r.data; est.notas = n.data ?? [];
}
async function recarregar() { await carregar(); desenhar(); }

// ---------- regras ----------
const nomeDe = (id) => id == null ? 'Nosso' : (id === est.eu ? 'Eu' : (est.membros.find((m) => m.user_id === id)?.nome ?? '?'));
const outro = () => est.membros.find((m) => m.user_id !== est.eu);
// quanto de um item pertence à visão atual (Nosso é dividido pela participação)
function fator(donoId) {
  if (est.visao === 'casa') return 1;
  const alvo = est.visao === 'eu' ? est.eu : outro()?.user_id;
  if (donoId == null) return est.pct[alvo] ?? 0;
  return donoId === alvo ? 1 : 0;
}
const totalNota = (n) => Number(n.total ?? (Number(n.valor_bruto ?? 0) - Number(n.desconto ?? 0)));
function gastoEnvelope(env) {
  let g = est.lanc.filter((l) => l.envelope_id === env.id).reduce((t, l) => t + Number(l.valor), 0);
  if (env.inclui_mercado) g += est.notas.filter((n) => n.pago_com === 'outro').reduce((t, n) => t + totalNota(n), 0);
  return g;
}
function resumo() {
  const ehAtual = est.mes === mesAtual();
  const saldo = est.contas.filter((c) => ['corrente', 'dinheiro'].includes(c.tipo)).reduce((t, c) => t + Number(c.saldo) * fator(c.dono_id), 0);
  const avulsos = est.lanc.filter((l) => !l.envelope_id && l.status === 'previsto');
  const pagar = avulsos.filter((l) => l.tipo === 'saida').reduce((t, l) => t + Number(l.valor) * fator(l.dono_id), 0);
  const entraCerto = avulsos.filter((l) => l.tipo === 'entrada' && l.data).reduce((t, l) => t + Number(l.valor) * fator(l.dono_id), 0);
  const entraIncerto = avulsos.filter((l) => l.tipo === 'entrada' && !l.data).reduce((t, l) => t + Number(l.valor) * fator(l.dono_id), 0);
  const envelopes = est.envelopes.reduce((t, e) => t + Math.max(Number(e.orcado) - gastoEnvelope(e), 0) * fator(e.dono_id), 0);
  const base = (ehAtual ? saldo : 0) + entraCerto - pagar - envelopes;
  return { ehAtual, saldo, pagar, entraCerto, entraIncerto, envelopes, base, comIncerto: base + entraIncerto };
}

// ---------- telas ----------
const ICONES = {
  mes: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  envelopes: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 8l9 6 9-6"/>',
  contas: '<rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20M6 15h4"/>',
  fixas: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
};
const ABAS = [['mes', 'Mês'], ['envelopes', 'Envelopes'], ['contas', 'Contas'], ['fixas', 'Fixas']];

function desenhar() {
  const nav = ABAS.map(([id, r]) => `<button data-aba="${id}" ${est.aba === id ? 'aria-current="page"' : ''}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES[id]}</svg>${r}</button>`).join('');
  app.innerHTML = `<main id="conteudo"></main><nav class="abas" aria-label="Navegação">${nav}</nav>`;
  app.querySelectorAll('nav.abas button').forEach((b) => b.onclick = () => { est.aba = b.dataset.aba; guardar('aba', est.aba); desenhar(); });
  ({ mes: telaMes, envelopes: telaEnvelopes, contas: telaContas, fixas: telaFixas })[est.aba]();
}

function cabecalho(titulo) {
  const o = outro();
  const chips = [['eu', 'Eu'], ...(o ? [['outro', o.nome]] : []), ['casa', 'Casa']]
    .map(([v, r]) => `<button class="chip" data-visao="${v}" aria-pressed="${est.visao === v}">${esc(r)}</button>`).join('');
  return `<div class="topo"><div><p>Finanças da Casa</p><h1>${esc(titulo)}</h1></div><button class="link" id="sair">Sair</button></div>
    <div class="mes-nav"><button id="mes-ant" aria-label="Mês anterior">‹</button><strong>${nomeMes(est.mes)}</strong><button id="mes-prox" aria-label="Próximo mês">›</button></div>
    <div class="chips">${chips}</div>`;
}
function ligarCabecalho() {
  $('#sair').onclick = () => sb.auth.signOut();
  $('#mes-ant').onclick = async () => { est.mes = somaMes(est.mes, -1); await recarregar(); };
  $('#mes-prox').onclick = async () => { est.mes = somaMes(est.mes, 1); await recarregar(); };
  document.querySelectorAll('[data-visao]').forEach((b) => b.onclick = () => { est.visao = b.dataset.visao; guardar('visao', est.visao); desenhar(); });
}

function linhaLanc(l) {
  const f = fator(l.dono_id);
  let marca = '', quando = 'sem data';
  if (l.status === 'pago') { marca = 'pago'; quando = `pago ${dataCurta(l.pago_em)}`; }
  else if (l.data) {
    const d = diasAte(l.data);
    if (d < 0) { marca = 'vencida'; quando = `<span class="vencida">venceu ${dataCurta(l.data)}</span>`; }
    else { if (d <= 3) marca = 'breve'; quando = d === 0 ? 'vence hoje' : `vence ${dataCurta(l.data)}`; }
  }
  const parcela = l.parcela ? ` · ${l.parcela}${l.parcelas ? '/' + l.parcelas : ''}` : '';
  const parte = l.dono_id == null && est.visao !== 'casa' ? `<small>sua parte ${brl(l.valor * f)}</small>` : '';
  return `<div class="item ${l.status === 'pago' ? 'pago' : ''} ${l.tipo}" data-lanc="${l.id}">
    <span class="marca ${marca}"></span>
    <div class="corpo"><div class="nome">${esc(l.descricao)}<span class="dono">${esc(nomeDe(l.dono_id))}</span></div>
      <div class="detalhe">${quando}${parcela}${l.categoria ? ' · ' + esc(l.categoria) : ''}</div></div>
    <div class="valor">${l.tipo === 'entrada' ? '+' : ''}${brl(l.valor)}${parte}</div></div>`;
}

function telaMes() {
  const r = resumo();
  const visiveis = est.lanc.filter((l) => !l.envelope_id && fator(l.dono_id) > 0);
  const saidas = visiveis.filter((l) => l.tipo === 'saida');
  const entradas = visiveis.filter((l) => l.tipo === 'entrada');
  const ordem = (a, b) => (a.status === 'pago') - (b.status === 'pago') || String(a.data ?? '9999').localeCompare(String(b.data ?? '9999'));
  const classe = r.base < 0 ? 'falta' : 'sobra';
  const rotulo = r.ehAtual ? (r.base < 0 ? 'Falta para fechar o mês' : 'Sobra no fim do mês') : (r.base < 0 ? 'Saldo do mês (sem o saldo atual)' : 'Sobra do mês (sem o saldo atual)');
  $('#conteudo').innerHTML = `${cabecalho('Mês')}
    <div class="cartao placar ${classe}">
      <p class="rotulo">${rotulo}</p>
      <p class="numero">${brl(Math.abs(r.base))}</p>
      ${r.entraIncerto ? `<p class="cenario">Se entrarem os ${brl(r.entraIncerto)} sem data: ${r.comIncerto < 0 ? 'faltam' : 'sobram'} <strong>${brl(Math.abs(r.comIncerto))}</strong></p>` : ''}
    </div>
    <div class="cartao"><ul class="conta-linhas">
      ${r.ehAtual ? `<li><span>Saldo nas contas</span><span>${brl(r.saldo)}</span></li>` : ''}
      <li><span>Entradas com data</span><span class="mais">+ ${brl(r.entraCerto)}</span></li>
      <li><span>Contas a pagar</span><span class="menos">− ${brl(r.pagar)}</span></li>
      <li><span>Envelopes (ainda a gastar)</span><span class="menos">− ${brl(r.envelopes)}</span></li>
      <li><span>Resultado</span><span>${brl(r.base)}</span></li>
    </ul></div>
    <h2>Contas a pagar</h2>
    <div class="cartao">${saidas.sort(ordem).map(linhaLanc).join('') || '<p class="aviso">Nada neste mês.</p>'}</div>
    <h2>Entradas</h2>
    <div class="cartao">${entradas.sort(ordem).map(linhaLanc).join('') || '<p class="aviso">Nenhuma entrada lançada.</p>'}</div>
    <button class="fab" id="novo" aria-label="Novo lançamento">+</button>`;
  ligarCabecalho();
  document.querySelectorAll('[data-lanc]').forEach((el) => el.onclick = () => folhaLanc(est.lanc.find((l) => l.id === el.dataset.lanc)));
  $('#novo').onclick = () => folhaLanc(null);
}

function telaEnvelopes() {
  const envs = est.envelopes.filter((e) => fator(e.dono_id) > 0);
  const va = est.notas.filter((n) => n.pago_com === 'va').reduce((t, n) => t + totalNota(n), 0);
  $('#conteudo').innerHTML = `${cabecalho('Envelopes')}
    <p class="aviso">Gastos do dia a dia com teto no mês. O que ainda não foi gasto entra na conta do mês.</p>
    ${envs.map((e) => {
      const g = gastoEnvelope(e), o = Number(e.orcado);
      const pct = o ? Math.min(g / o * 100, 100) : (g ? 100 : 0);
      const itens = est.lanc.filter((l) => l.envelope_id === e.id);
      return `<div class="cartao envelope">
        <div class="topo-env"><strong>${esc(e.nome)}<span class="dono">${esc(nomeDe(e.dono_id))}</span></strong><button class="link" data-editar-env="${e.id}">Editar</button></div>
        <div class="barra ${o && g > o ? 'estourou' : ''}"><span style="width:${pct}%"></span></div>
        <p class="aviso">${!o ? `gasto no mês: ${brl(g)} (sem teto definido)` : `${brl(g)} de ${brl(o)} · ${g > o ? `<span style="color:var(--vermelho)">passou ${brl(g - o)}</span>` : `restam ${brl(o - g)}`}`}</p>
        ${itens.map((l) => `<div class="item" data-gasto="${l.id}"><div class="corpo"><div class="nome">${esc(l.descricao)}</div><div class="detalhe">${dataCurta(l.pago_em || l.data)}</div></div><div class="valor">${brl(l.valor)}</div></div>`).join('')}
        ${e.inclui_mercado ? est.notas.filter((n) => n.pago_com === 'outro').map((n) => `<div class="item" data-nota="${n.id}"><div class="corpo"><div class="nome">Nota ${esc(n.mercado?.rede ?? 'mercado')}</div><div class="detalhe">${dataCurta(n.data_compra.slice(0, 10))} · do app de alimentação</div></div><div class="valor">${brl(totalNota(n))}</div></div>`).join('') : ''}
        <button class="botao secundario" data-gastar="${e.id}">Lançar gasto</button>
      </div>`;
    }).join('') || '<div class="cartao"><p class="aviso">Nenhum envelope neste mês.</p></div>'}
    <button class="botao secundario" id="novo-env">Novo envelope</button>
    <h2>Notas de mercado do mês</h2>
    <div class="cartao">
      <p class="aviso">Vêm do app de alimentação. Toque para alternar entre VA e outro pagamento. No VA neste mês: <strong>${brl(va)}</strong>.</p>
      ${est.notas.map((n) => `<div class="item" data-alternar="${n.id}"><div class="corpo"><div class="nome">${esc(n.mercado?.rede ?? 'Mercado')}</div><div class="detalhe">${dataCurta(n.data_compra.slice(0, 10))}</div></div>
        <div class="valor">${brl(totalNota(n))}<small>${n.pago_com === 'va' ? 'VA' : 'fora do VA'}</small></div></div>`).join('') || '<p class="aviso">Nenhuma nota neste mês.</p>'}
    </div>`;
  ligarCabecalho();
  document.querySelectorAll('[data-gastar]').forEach((b) => b.onclick = () => folhaGasto(est.envelopes.find((e) => e.id === b.dataset.gastar)));
  document.querySelectorAll('[data-editar-env]').forEach((b) => b.onclick = () => folhaEnvelope(est.envelopes.find((e) => e.id === b.dataset.editarEnv)));
  document.querySelectorAll('[data-gasto]').forEach((el) => el.onclick = () => folhaLanc(est.lanc.find((l) => l.id === el.dataset.gasto)));
  document.querySelectorAll('[data-alternar]').forEach((el) => el.onclick = async () => {
    const n = est.notas.find((x) => x.id === el.dataset.alternar);
    await executar(sb.from('nota_fiscal').update({ pago_com: n.pago_com === 'va' ? 'outro' : 'va' }).eq('id', n.id));
  });
  $('#novo-env').onclick = () => folhaEnvelope(null);
}

function telaContas() {
  const tipos = { corrente: 'Conta corrente', cartao: 'Cartão de crédito', va: 'Vale-alimentação', dinheiro: 'Dinheiro', poupanca: 'Reserva' };
  const meus = est.membros.find((m) => m.user_id === est.eu);
  $('#conteudo').innerHTML = `${cabecalho('Contas')}
    <p class="aviso">Atualize o saldo quando abrir o app do banco. Ao marcar uma conta como paga, o saldo é descontado sozinho.</p>
    <div class="cartao">${est.contas.filter((c) => fator(c.dono_id) > 0).map((c) => `<div class="item" data-conta="${c.id}">
      <div class="corpo"><div class="nome">${esc(c.nome)}<span class="dono">${esc(nomeDe(c.dono_id))}</span></div>
      <div class="detalhe">${tipos[c.tipo]}${c.dia_vencimento ? ' · vence dia ' + c.dia_vencimento : ''} · atualizado ${dataCurta(c.saldo_atualizado_em.slice(0, 10))}</div></div>
      <div class="valor">${['corrente', 'dinheiro', 'poupanca'].includes(c.tipo) ? brl(c.saldo) : ''}</div></div>`).join('') || '<p class="aviso">Nenhuma conta.</p>'}</div>
    <button class="botao secundario" id="nova-conta">Nova conta ou cartão</button>
    <h2>Divisão das contas "Nosso"</h2>
    <div class="cartao">
      ${est.membros.map((m) => `<label>${esc(m.user_id === est.eu ? (meus?.nome ?? 'Eu') : m.nome)} (%)<input type="number" inputmode="decimal" min="0" max="100" data-pct="${m.user_id}" value="${Math.round((est.pct[m.user_id] ?? 0) * 100)}"></label>`).join('')}
      <button class="botao" id="salvar-pct">Salvar divisão</button><p class="erro" id="erro-pct" hidden></p>
    </div>`;
  ligarCabecalho();
  document.querySelectorAll('[data-conta]').forEach((el) => el.onclick = () => folhaConta(est.contas.find((c) => c.id === el.dataset.conta)));
  $('#nova-conta').onclick = () => folhaConta(null);
  $('#salvar-pct').onclick = async () => {
    const linhas = [...document.querySelectorAll('[data-pct]')].map((i) => ({ casa_id: est.casaId, user_id: i.dataset.pct, percentual: num(i.value) }));
    if (Math.round(linhas.reduce((t, l) => t + l.percentual, 0)) !== 100) { $('#erro-pct').textContent = 'A soma precisa dar 100%.'; $('#erro-pct').hidden = false; return; }
    const { error } = await sb.from('fin_participacao').upsert(linhas);
    if (error) { $('#erro-pct').textContent = error.message; $('#erro-pct').hidden = false; return; }
    linhas.forEach((l) => est.pct[l.user_id] = l.percentual / 100);
    desenhar();
  };
}

function telaFixas() {
  const lista = est.recorrentes.filter((r) => fator(r.dono_id) > 0);
  $('#conteudo').innerHTML = `${cabecalho('Fixas')}
    <p class="aviso">Contas que se repetem. Entram sozinhas em cada mês; mudar o valor aqui vale para os meses ainda não pagos a partir de agora.</p>
    <div class="cartao">${lista.map((r) => `<div class="item" data-rec="${r.id}" style="${r.ativo ? '' : 'opacity:.5'}">
      <div class="corpo"><div class="nome">${esc(r.descricao)}<span class="dono">${esc(nomeDe(r.dono_id))}</span></div>
      <div class="detalhe">${r.dia ? 'dia ' + r.dia : 'sem dia fixo'}${r.parcelas_total ? ` · até a parcela ${r.parcelas_total}` : ''}${r.ativo ? '' : ' · encerrada'}</div></div>
      <div class="valor">${r.tipo === 'entrada' ? '+' : ''}${brl(r.valor)}</div></div>`).join('') || '<p class="aviso">Nenhuma conta fixa.</p>'}</div>`;
  ligarCabecalho();
  document.querySelectorAll('[data-rec]').forEach((el) => el.onclick = () => folhaRecorrente(est.recorrentes.find((r) => r.id === el.dataset.rec)));
}

// ---------- folhas (formulários) ----------
function abrir(html, ligar) {
  $('#folha-corpo').innerHTML = html + '<button class="link" data-fechar>Cancelar</button>';
  $('[data-fechar]', folha).onclick = () => folha.close();
  folha.onclick = (e) => { if (e.target === folha) folha.close(); };
  ligar?.();
  folha.showModal();
}
async function executar(...promessas) {
  for (const p of promessas) { const { error } = await p; if (error) { alertaErro(error.message); return false; } }
  folha.open && folha.close();
  await recarregar();
  return true;
}
function alertaErro(msg) { const e = $('#folha-erro'); if (e) { e.textContent = msg; e.hidden = false; } else console.error(msg); }

function segmento(nome, opcoes, atual) {
  return `<div class="segmento" data-seg="${nome}">${opcoes.map(([v, r]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(atual)}">${esc(r)}</button>`).join('')}</div>`;
}
function ligarSegmentos() {
  document.querySelectorAll('[data-seg]').forEach((s) => s.querySelectorAll('button').forEach((b) => b.onclick = () => {
    s.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true');
  }));
}
const lerSeg = (nome) => $(`[data-seg="${nome}"] [aria-pressed="true"]`)?.dataset.v;
const opcoesDono = () => [['eu', 'Eu'], ...(outro() ? [['outro', outro().nome]] : []), ['nosso', 'Nosso']];
const donoParaSeg = (id) => id == null ? 'nosso' : (id === est.eu ? 'eu' : 'outro');
const segParaDono = (v) => v === 'nosso' ? null : (v === 'eu' ? est.eu : outro()?.user_id);
const contasPagamento = () => est.contas.filter((c) => ['corrente', 'dinheiro'].includes(c.tipo));
const opcoesConta = (sel, donoId) => {
  const lista = contasPagamento();
  const padrao = sel ?? lista.find((c) => c.dono_id === (donoId ?? est.eu))?.id;
  return `<option value="">Não descontar de conta</option>` + lista.map((c) => `<option value="${c.id}" ${c.id === padrao ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
};

// movimenta o saldo de uma conta (pagar = −, receber = +)
function moverSaldo(contaId, delta) {
  const c = est.contas.find((x) => x.id === contaId);
  if (!c || !['corrente', 'dinheiro', 'poupanca'].includes(c.tipo)) return Promise.resolve({ error: null });
  return sb.from('fin_conta').update({ saldo: Number(c.saldo) + delta }).eq('id', c.id);
}

function folhaLanc(l) {
  const novo = !l;
  l = l ?? { tipo: 'saida', descricao: '', valor: '', data: null, dono_id: est.eu, categoria: '', status: 'previsto' };
  const rec = l.recorrente_id ? est.recorrentes.find((r) => r.id === l.recorrente_id) : null;
  const sinal = l.tipo === 'entrada' ? 1 : -1;
  abrir(`<h3>${novo ? 'Novo lançamento' : esc(l.descricao)}</h3>
    ${novo ? segmento('tipo', [['saida', 'Conta a pagar'], ['entrada', 'Entrada']], 'saida') : ''}
    <label>Descrição<input name="descricao" value="${esc(l.descricao)}" maxlength="80"></label>
    <div class="duas"><label>Valor (R$)<input name="valor" inputmode="decimal" value="${fmtCampo(l.valor === '' ? null : l.valor)}"></label>
      <label>Vencimento<input type="date" name="data" value="${l.data ?? ''}"></label></div>
    <p class="aviso">Deixe o vencimento vazio para "sem data" (entrada incerta não entra no resultado principal).</p>
    <label>Categoria<input name="categoria" list="cats" value="${esc(l.categoria ?? '')}"><datalist id="cats">${CATEGORIAS.map((c) => `<option value="${c}">`).join('')}</datalist></label>
    <label>De quem</label>${segmento('dono', opcoesDono(), donoParaSeg(l.dono_id))}
    ${novo ? `<label class="linha-check"><input type="checkbox" name="repete"> <span class="nome">Repetir todo mês</span></label>
      <label id="campo-parcelas" hidden>Até a parcela (vazio = sem fim)<div class="duas"><input name="parcela_atual" inputmode="numeric" placeholder="Parcela atual: 1"><input name="parcelas" inputmode="numeric" placeholder="Total"></div></label>` : ''}
    ${rec ? `<p class="aviso">Conta fixa${l.parcela ? ` · parcela ${l.parcela}${l.parcelas ? '/' + l.parcelas : ''}` : ''}. Editar aqui muda só este mês.</p>` : ''}
    <p class="erro" id="folha-erro" hidden></p>
    ${!novo && l.status !== 'pago' ? `<label>Pagar com<select name="conta">${opcoesConta(null, l.dono_id)}</select></label>
      <button class="botao" id="pagar">${l.tipo === 'entrada' ? 'Marcar como recebida' : 'Marcar como paga'}</button>` : ''}
    ${!novo && l.status === 'pago' ? `<button class="botao secundario" id="desfazer">Desfazer pagamento</button>` : ''}
    <button class="botao ${novo ? '' : 'secundario'}" id="salvar">${novo ? 'Adicionar' : 'Salvar alterações'}</button>
    ${!novo ? `<button class="botao perigo" id="excluir">${rec ? 'Tirar só deste mês' : 'Excluir'}</button>` : ''}
    ${rec?.ativo ? `<button class="link" id="encerrar">Encerrar repetição a partir deste mês</button>` : ''}`, () => {
    ligarSegmentos();
    const rep = $('[name=repete]');
    if (rep) rep.onchange = () => $('#campo-parcelas').hidden = !rep.checked;
    const dados = () => ({
      descricao: $('[name=descricao]').value.trim(), valor: num($('[name=valor]').value), data: $('[name=data]').value || null,
      categoria: $('[name=categoria]').value.trim() || null, dono_id: segParaDono(lerSeg('dono')),
    });
    $('#salvar').onclick = async () => {
      const d = dados();
      if (!d.descricao || !d.valor) return alertaErro('Preencha descrição e valor.');
      if (!novo) return executar(sb.from('fin_lancamento').update(d).eq('id', l.id));
      const tipo = lerSeg('tipo');
      if (rep?.checked) {
        const atual = parseInt($('[name=parcela_atual]').value) || 1, total = parseInt($('[name=parcelas]').value) || null;
        const { error } = await sb.from('fin_recorrente').insert({ casa_id: est.casaId, tipo, descricao: d.descricao, categoria: d.categoria, valor: d.valor,
          dia: d.data ? Number(d.data.slice(8, 10)) : null, dono_id: d.dono_id, mes_inicio: est.mes, parcela_inicial: atual, parcelas_total: total });
        if (error) return alertaErro(error.message);
        return executar(Promise.resolve({ error: null }));
      }
      return executar(sb.from('fin_lancamento').insert({ ...d, tipo, casa_id: est.casaId, mes: est.mes }));
    };
    $('#pagar') && ($('#pagar').onclick = () => {
      const conta = $('[name=conta]').value || null;
      return executar(sb.from('fin_lancamento').update({ status: 'pago', pago_em: hoje(), conta_id: conta }).eq('id', l.id), moverSaldo(conta, sinal * Number(l.valor)));
    });
    $('#desfazer') && ($('#desfazer').onclick = () => executar(
      sb.from('fin_lancamento').update({ status: 'previsto', pago_em: null, conta_id: null }).eq('id', l.id), moverSaldo(l.conta_id, -sinal * Number(l.valor))));
    $('#excluir') && ($('#excluir').onclick = () => {
      if (l.status === 'pago' && l.conta_id && !confirm('Este lançamento já foi pago. Devolver o valor ao saldo da conta?')) return;
      const volta = l.status === 'pago' ? moverSaldo(l.conta_id, -sinal * Number(l.valor)) : Promise.resolve({ error: null });
      return executar(rec ? sb.from('fin_lancamento').update({ status: 'cancelado' }).eq('id', l.id) : sb.from('fin_lancamento').delete().eq('id', l.id), volta);
    });
    $('#encerrar') && ($('#encerrar').onclick = () => executar(
      sb.from('fin_recorrente').update({ ativo: false }).eq('id', rec.id),
      sb.from('fin_lancamento').delete().eq('recorrente_id', rec.id).eq('status', 'previsto').gte('mes', est.mes)));
  });
}

function folhaGasto(env) {
  abrir(`<h3>Gasto em ${esc(env.nome)}</h3>
    <div class="duas"><label>Valor (R$)<input name="valor" inputmode="decimal" autofocus></label><label>Data<input type="date" name="data" value="${hoje()}"></label></div>
    <label>Descrição<input name="descricao" placeholder="${esc(env.nome)}"></label>
    <label>Pago com<select name="conta">${opcoesConta(null, env.dono_id)}</select></label>
    <p class="erro" id="folha-erro" hidden></p><button class="botao" id="salvar">Lançar</button>`, () => {
    $('#salvar').onclick = () => {
      const v = num($('[name=valor]').value);
      if (!v) return alertaErro('Informe o valor.');
      const conta = $('[name=conta]').value || null, data = $('[name=data]').value || hoje();
      return executar(sb.from('fin_lancamento').insert({ casa_id: est.casaId, tipo: 'saida', descricao: $('[name=descricao]').value.trim() || env.nome,
        categoria: env.inclui_mercado ? 'Mercado' : env.nome, valor: v, mes: est.mes, data, status: 'pago', pago_em: data, conta_id: conta, dono_id: env.dono_id, envelope_id: env.id }),
      moverSaldo(conta, -v));
    };
  });
}

function folhaEnvelope(e) {
  const novo = !e;
  e = e ?? { nome: '', orcado: '', dono_id: est.eu, inclui_mercado: false };
  abrir(`<h3>${novo ? 'Novo envelope' : esc(e.nome)}</h3>
    <label>Nome<input name="nome" value="${esc(e.nome)}" maxlength="40" placeholder="Combustível, lazer, farmácia…"></label>
    <label>Teto no mês (R$)<input name="orcado" inputmode="decimal" value="${fmtCampo(e.orcado === '' ? null : e.orcado)}"></label>
    <label>De quem</label>${segmento('dono', opcoesDono(), donoParaSeg(e.dono_id))}
    <label class="linha-check"><input type="checkbox" name="mercado" ${e.inclui_mercado ? 'checked' : ''}> <span class="nome">Somar notas de mercado pagas fora do VA</span></label>
    <p class="erro" id="folha-erro" hidden></p>
    <button class="botao" id="salvar">${novo ? 'Criar' : 'Salvar'}</button>
    ${novo ? '' : '<button class="botao perigo" id="excluir">Excluir envelope e seus gastos</button>'}
    <button class="link" id="copiar">Copiar envelopes do mês anterior</button>`, () => {
    ligarSegmentos();
    $('#salvar').onclick = () => {
      const d = { nome: $('[name=nome]').value.trim(), orcado: num($('[name=orcado]').value), dono_id: segParaDono(lerSeg('dono')), inclui_mercado: $('[name=mercado]').checked };
      if (!d.nome) return alertaErro('Dê um nome ao envelope.');
      return executar(novo ? sb.from('fin_envelope').insert({ ...d, casa_id: est.casaId, mes: est.mes }) : sb.from('fin_envelope').update(d).eq('id', e.id));
    };
    $('#excluir') && ($('#excluir').onclick = () => confirm('Excluir o envelope e os gastos lançados nele?') && executar(sb.from('fin_envelope').delete().eq('id', e.id)));
    $('#copiar').onclick = async () => {
      const { data, error } = await sb.from('fin_envelope').select('nome, orcado, dono_id, inclui_mercado').eq('mes', somaMes(est.mes, -1));
      if (error) return alertaErro(error.message);
      if (!data.length) return alertaErro('O mês anterior não tem envelopes.');
      return executar(sb.from('fin_envelope').upsert(data.map((x) => ({ ...x, casa_id: est.casaId, mes: est.mes })), { onConflict: 'casa_id,mes,nome', ignoreDuplicates: true }));
    };
  });
}

function folhaConta(c) {
  const novo = !c;
  c = c ?? { nome: '', tipo: 'corrente', saldo: 0, dono_id: est.eu, dia_vencimento: null };
  abrir(`<h3>${novo ? 'Nova conta' : esc(c.nome)}</h3>
    <label>Nome<input name="nome" value="${esc(c.nome)}" maxlength="60"></label>
    ${segmento('tipo', [['corrente', 'Conta'], ['cartao', 'Cartão'], ['va', 'VA'], ['dinheiro', 'Dinheiro']], c.tipo)}
    <div class="duas"><label>Saldo hoje (R$)<input name="saldo" inputmode="decimal" value="${fmtCampo(c.saldo)}"></label>
      <label>Vencimento (cartão)<input name="dia" inputmode="numeric" value="${c.dia_vencimento ?? ''}" placeholder="dia"></label></div>
    <label>De quem</label>${segmento('dono', opcoesDono(), donoParaSeg(c.dono_id))}
    <p class="erro" id="folha-erro" hidden></p>
    <button class="botao" id="salvar">${novo ? 'Criar' : 'Salvar'}</button>
    ${novo ? '' : '<button class="botao perigo" id="arquivar">Arquivar</button>'}`, () => {
    ligarSegmentos();
    $('#salvar').onclick = () => {
      const d = { nome: $('[name=nome]').value.trim(), tipo: lerSeg('tipo'), saldo: num($('[name=saldo]').value), dono_id: segParaDono(lerSeg('dono')),
        dia_vencimento: parseInt($('[name=dia]').value) || null, saldo_atualizado_em: new Date().toISOString() };
      if (!d.nome) return alertaErro('Dê um nome à conta.');
      return executar(novo ? sb.from('fin_conta').insert({ ...d, casa_id: est.casaId }) : sb.from('fin_conta').update(d).eq('id', c.id));
    };
    $('#arquivar') && ($('#arquivar').onclick = () => executar(sb.from('fin_conta').update({ ativo: false }).eq('id', c.id)));
  });
}

function folhaRecorrente(r) {
  abrir(`<h3>${esc(r.descricao)}</h3>
    <label>Descrição<input name="descricao" value="${esc(r.descricao)}" maxlength="80"></label>
    <div class="duas"><label>Valor (R$)<input name="valor" inputmode="decimal" value="${fmtCampo(r.valor)}"></label>
      <label>Dia do vencimento<input name="dia" inputmode="numeric" value="${r.dia ?? ''}"></label></div>
    <label>Última parcela (vazio = sem fim)<input name="parcelas" inputmode="numeric" value="${r.parcelas_total ?? ''}"></label>
    <label>De quem</label>${segmento('dono', opcoesDono(), donoParaSeg(r.dono_id))}
    <p class="erro" id="folha-erro" hidden></p>
    <button class="botao" id="salvar">Salvar (vale de ${nomeMes(mesAtual())} em diante)</button>
    <button class="botao ${r.ativo ? 'perigo' : 'secundario'}" id="ativo">${r.ativo ? 'Encerrar' : 'Reativar'}</button>`, () => {
    ligarSegmentos();
    $('#salvar').onclick = () => {
      const d = { descricao: $('[name=descricao]').value.trim(), valor: num($('[name=valor]').value), dia: parseInt($('[name=dia]').value) || null,
        parcelas_total: parseInt($('[name=parcelas]').value) || null, dono_id: segParaDono(lerSeg('dono')) };
      return executar(sb.from('fin_recorrente').update(d).eq('id', r.id),
        sb.from('fin_lancamento').update({ descricao: d.descricao, valor: d.valor, dono_id: d.dono_id }).eq('recorrente_id', r.id).eq('status', 'previsto').gte('mes', mesAtual()));
    };
    $('#ativo').onclick = () => executar(sb.from('fin_recorrente').update({ ativo: !r.ativo }).eq('id', r.id),
      ...(r.ativo ? [sb.from('fin_lancamento').delete().eq('recorrente_id', r.id).eq('status', 'previsto').gt('mes', mesAtual())] : []));
  });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
