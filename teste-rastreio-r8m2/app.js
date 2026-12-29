// Teste do rastreio: liga o motor do 8th Wall, lê a pose do celular a cada
// quadro e acha pontos do cômodo numa grade da tela. Com os pontos monta a
// caixa do cômodo; o que a câmera enquadra dessa caixa fica amarelo, e
// enquadrado de ângulos diferentes, nítido e de perto, fica verde. Mostra os números.

import {
  alvoMaisPerto, anguloDaSeta, areas, corDoCubo, distancia, enquadrar, faltando, fracaoOlhada, frente,
  inverterPose, matrizDaPose, montarCaixa, proximaPosicao, quadroTremido, situacaoNoAlvo, novaBussola, novaGrade, olhar, pedacosDaCaixa, projetar,
  quadrosPorSegundo, registrarCamera, registrarPonto, LADO,
} from "./logica.js";

const $ = (id) => document.getElementById(id);
const t = {
  grade: novaGrade(), tempos: [], inicio: 0, pose: null, projecao: null, status: "-", motivo: "",
  partida: null, medir: null, medida: null, quadros: 0, amostras: 0, perdas: 0,
  caixa: null, pedacos: [], ultimaCaixa: -1e9, poseAnterior: null, tremido: false,
  alvo: null, alvoDesde: 0, mirandoDesde: null, ultimaConta: -1e9, completo: false, alvosFeitos: 0,
  bussola: novaBussola(), ultimoNovo: 0, normalDesde: null, jaNormal: false, seta: null, aviso: null,
};
window.__teste = t; // para os testes

// Pontos da tela onde se pergunta "o que tem aqui?" (5 x 7), um lote por vez.
const AMOSTRAS = [];
for (let i = 0; i < 5; i++) for (let j = 0; j < 7; j++) AMOSTRAS.push([(i + 0.5) / 5, (j + 0.5) / 7]);

// Só pontos reais da cena (FEATURE_POINT). O "ESTIMATED_SURFACE" do motor é
// um chão estimado: apontando para a parede, ele devolveria um chão atrás
// dela. Os pontos só montam a caixa; quem pinta é o enquadramento.
function amostrar(XR8) {
  if (!t.pose) return;
  for (let k = 0; k < 7; k++) {
    const [x, y] = AMOSTRAS[(t.amostras++ * 1) % AMOSTRAS.length];
    const acertos = XR8.XrController.hitTest(x, y, ["FEATURE_POINT"]) || [];
    if (acertos[0]?.position) registrarPonto(t.grade, acertos[0].position, t.pose.p);
  }
}

// Guia (forma escolhida em 29/12): a pessoa grava livre. Quando para de
// aparecer coisa nova, aparece um alvo no chão (onde ficar) e um quadro (para
// onde apontar). Ao segurar o quadro na mira por 1,5 s, o alvo pula para o
// próximo. Antes de a caixa do cômodo existir, vale a seta das direções.
function guiar(agora) {
  t.seta = null;
  if (t.alvo) {
    const sit = situacaoNoAlvo(t.alvo, t.pose);
    t.alvo.etapa = sit.etapa;
    if (sit.etapa === "mirando" && !t.tremido) {
      t.mirandoDesde ??= agora;
      if (agora - t.mirandoDesde > 1500) { t.alvo = null; t.alvosFeitos++; t.ultimaConta = -1e9; }
    } else t.mirandoDesde = null;
    if (t.alvo && agora - t.alvoDesde > 45000) t.alvo = null; // alvo ignorado: recalcula
    if (t.alvo) return { ir: "Vá até o círculo no chão", apontar: "Aponte para o quadro", mirando: "Isso, segure assim" }[sit.etapa];
  }
  if (agora - t.ultimoNovo < 2500) return null; // aparecendo coisa nova: deixa gravar livre
  if (t.caixa && t.pedacos.length) {
    if (agora - t.ultimaConta > 2000) {
      t.ultimaConta = agora;
      const prox = proximaPosicao(t.grade, t.pedacos, t.caixa, t.pose.p);
      t.completo = !prox;
      if (prox) { t.alvo = prox; t.alvoDesde = agora; t.mirandoDesde = null; return "Vá até o círculo no chão"; }
    }
    return t.completo ? "Cômodo completo. Pode ir para o próximo" : null;
  }
  const alvo = alvoMaisPerto(t.pose.p, frente(t.pose.q), t.grade, t.bussola, null);
  if (alvo) {
    const sobe = alvo.direcao.y / (Math.hypot(alvo.direcao.x, alvo.direcao.y, alvo.direcao.z) || 1);
    t.seta = { alvo: alvo.direcao, texto: sobe > 0.8 ? "Falta o teto" : sobe < -0.8 ? "Falta o chão" : "Falta filmar ali" };
  }
  return null;
}

// Os três avisos. Só um aparece por vez, o mais importante primeiro.
function atualizarAvisos() {
  const agora = performance.now();
  t.seta = null;
  if (t.status === "NORMAL") {
    if (t.normalDesde == null) t.normalDesde = agora;
    t.jaNormal = true;
  } else t.normalDesde = null;
  let aviso = null;
  if (t.jaNormal && t.status !== "NORMAL") aviso = "Perdeu o rastreio: volte para onde já está verde";
  else if (!t.jaNormal || agora - t.normalDesde < 5000) aviso = "Comece de fora, filmando a porta de entrada: ela dá a escala";
  else if (!t.medir && t.pose) aviso = guiar(agora);
  if (aviso !== t.aviso) {
    t.aviso = aviso;
    if (aviso) ajuda(aviso);
    else if (!t.medir) $("ajuda").hidden = true;
  }
}

const modulo = (XR8) => ({
  name: "teste-rastreio",
  onStart: () => { t.inicio = performance.now(); },
  onUpdate: ({ processCpuResult }) => {
    const r = processCpuResult?.reality;
    if (!r) return;
    t.quadros++;
    t.tempos.push(performance.now());
    if (t.tempos.length > 30) t.tempos.shift();
    if (t.status === "NORMAL" && r.trackingStatus && r.trackingStatus !== "NORMAL") t.perdas++;
    t.status = r.trackingStatus ?? t.status;
    t.motivo = r.trackingReason ?? "";
    if (r.position && r.rotation) {
      const agora = { p: { ...r.position }, q: { ...r.rotation }, t: performance.now() };
      t.tremido = quadroTremido(t.poseAnterior, agora);
      t.poseAnterior = agora;
      t.pose = { p: agora.p, q: agora.q };
      if (t.partida) {
        const d = distancia(t.partida, r.position);
        t.derivaAgora = d;
      }
    }
    if (r.intrinsics) t.projecao = r.intrinsics;
    if (t.status === "NORMAL" && t.pose) {
      olhar(t.bussola, frente(t.pose.q));
      registrarCamera(t.grade, t.pose.p);
    }
    // A caixa do cômodo é refeita uma vez por segundo, com os pontos novos.
    if (performance.now() - t.ultimaCaixa > 1000) {
      t.ultimaCaixa = performance.now();
      t.caixa = montarCaixa(t.grade);
      t.pedacos = t.caixa ? pedacosDaCaixa(t.caixa) : [];
    }
    // Enquadramento a cada 3 quadros (cerca de 10 por segundo).
    if (t.status === "NORMAL" && t.pose && t.projecao && t.pedacos.length && t.quadros % 3 === 0) {
      const { w, h } = tamanho();
      const vista = inverterPose(matrizDaPose(t.pose.p, t.pose.q));
      if (enquadrar(t.grade, t.pedacos, t.pose.p, t.projecao, vista, w, h, t.tremido) > 0) t.ultimoNovo = performance.now();
    }
    atualizarAvisos();
    // Amostra um quadro sim, um não, para não esquentar o celular à toa.
    if (t.status === "NORMAL" && t.quadros % 2 === 0) amostrar(XR8);
    desenhar();
  },
  onCameraStatusChange: ({ status }) => {
    if (status === "failed") mostrarErro("a câmera não abriu. Libere a câmera para este site nos ajustes do Safari e recarregue.");
  },
  onException: (e) => mostrarErro(String(e?.message ?? e)),
});

// ---------- desenho ----------
const tela = $("verde");
const ctx = tela.getContext("2d");
// Até 2x de densidade: no iPhone, 3x deixaria a tela 2,25 vezes mais pesada.
function tamanho() {
  const escala = Math.min(2, devicePixelRatio || 1);
  return { escala, w: Math.round(innerWidth * escala), h: Math.round(innerHeight * escala) };
}

function desenhar() {
  const { escala, w, h } = tamanho();
  if (tela.width !== w || tela.height !== h) { tela.width = w; tela.height = h; }
  ctx.clearRect(0, 0, w, h);
  if (t.pose && t.projecao) {
    const vista = inverterPose(matrizDaPose(t.pose.p, t.pose.q));
    const foco = (t.projecao[5] * h) / 2;
    const CORES = { verde: "rgba(60, 220, 120, 0.38)", amarelo: "rgba(245, 200, 40, 0.42)" };
    let n = 0;
    for (const c of t.grade.cubos.values()) {
      const s = projetar(c, t.projecao, vista, w, h);
      if (!s) continue;
      ctx.fillStyle = CORES[corDoCubo(c)];
      const lado = Math.min(160, (LADO * foco) / s.profundidade);
      ctx.fillRect(s.x - lado / 2, s.y - lado / 2, lado, lado);
      if (++n > 4000) break;
    }
    if (t.alvo) desenharAlvo(vista, w, h, escala);
    if (t.seta) desenharSeta(vista, w, h, escala);
  }
  const a = areas(t.grade, t.pedacos);
  const m2 = (v) => v.toFixed(1).replace(".", ",");
  const seg = t.inicio ? Math.round((performance.now() - t.inicio) / 1000) : 0;
  $("painel").innerHTML =
    `Rastreio: <b>${t.status === "NORMAL" ? "ok" : t.status === "LIMITED" ? "fraco" : t.status}</b>${t.motivo && t.status !== "NORMAL" ? ` (${t.motivo})` : ""}` +
    ` · ${Math.round(quadrosPorSegundo(t.tempos))} quadros/s · ${seg} s · perdeu ${t.perdas}x<br>` +
    `Cômodo: ${t.caixa ? `${m2(t.caixa.area)} m² de chão` : "achando as paredes"} · olhado ${Math.round(fracaoOlhada(t.bussola) * 100)}%<br>` +
    `Alvos feitos: ${t.alvosFeitos}${t.completo ? " · cômodo completo" : ""}<br>` +
    `Verde: parede ${m2(a.parede)} m² · chão ${m2(a.chao)} m² · teto ${m2(a.teto)} m²` +
    (t.medida != null ? `<br>Medida tocada: <b>${Math.round(t.medida * 100)} cm</b>` : "") +
    (t.partida ? `<br>Distância do ponto de partida: <b>${Math.round((t.derivaAgora ?? 0) * 100)} cm</b>` : "");
}

// Círculo no chão onde ficar e quadro para onde apontar. Se o que importa
// agora está fora da tela, uma seta aponta para ele.
function desenharAlvo(vista, w, h, escala) {
  const a = t.alvo;
  const chao = t.caixa ? t.caixa.chao : a.pos.y - 1.4;
  const aro = [];
  for (let i = 0; i <= 24; i++) {
    const ang = (i / 24) * 2 * Math.PI;
    aro.push(projetar({ x: a.pos.x + Math.cos(ang) * 0.35, y: chao, z: a.pos.z + Math.sin(ang) * 0.35 }, t.projecao, vista, w, h));
  }
  if (aro.every(Boolean)) {
    ctx.strokeStyle = "rgba(245, 200, 40, 0.95)";
    ctx.lineWidth = 6 * escala;
    ctx.beginPath();
    aro.forEach((s, i) => (i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y)));
    ctx.stroke();
  }
  const mira = { x: a.pos.x + a.dir.x * 1.5, y: a.pos.y + a.dir.y * 1.5, z: a.pos.z + a.dir.z * 1.5 };
  const naTela = projetar(mira, t.projecao, vista, w, h);
  if (a.etapa !== "ir" && naTela) {
    const lado = 140 * escala;
    ctx.strokeStyle = a.etapa === "mirando" ? "rgba(60, 220, 120, 0.95)" : "rgba(255, 255, 255, 0.95)";
    ctx.lineWidth = 5 * escala;
    ctx.strokeRect(naTela.x - lado / 2, naTela.y - lado / 2, lado, lado);
  }
  const foco = a.etapa === "ir" ? { x: a.pos.x, y: chao, z: a.pos.z } : mira;
  const fp = projetar(foco, t.projecao, vista, w, h);
  const dentroDaTela = fp && fp.x > 0 && fp.y > 0 && fp.x < w && fp.y < h;
  if (!dentroDaTela) {
    const p = t.pose.p;
    t.seta = { alvo: { x: foco.x - p.x, y: foco.y - p.y, z: foco.z - p.z }, texto: "" };
  }
}

function desenharSeta(vista, w, h, escala) {
  const centro = { x: w / 2, y: h / 2 };
  const p = t.pose.p;
  const ponto = { x: p.x + t.seta.alvo.x * 2, y: p.y + t.seta.alvo.y * 2, z: p.z + t.seta.alvo.z * 2 };
  const naTela = projetar(ponto, t.projecao, vista, w, h);
  const ang = anguloDaSeta(naTela, centro, frente(t.pose.q), t.seta.alvo);
  const r = 70 * escala;
  ctx.save();
  ctx.translate(centro.x, centro.y);
  ctx.rotate(ang);
  ctx.fillStyle = "rgba(245, 200, 40, 0.95)";
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(r - 28 * escala, -18 * escala);
  ctx.lineTo(r - 28 * escala, 18 * escala);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(20 * escala, -6 * escala, r - 48 * escala, 12 * escala);
  ctx.restore();
  ctx.font = `${15 * escala}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff";
  if (t.seta.texto) ctx.fillText(t.seta.texto, centro.x, centro.y + 110 * escala);
}

// ---------- botões ----------
$("medir").addEventListener("click", () => {
  t.medir = [];
  t.medida = null;
  $("medir").classList.add("ativo");
  ajuda("Toque num lado do batente da porta");
});
$("partida").addEventListener("click", () => {
  if (!t.pose || t.status !== "NORMAL") { ajuda("Espere o rastreio ficar ok para marcar o ponto", 2500); return; }
  t.partida = { ...t.pose.p };
  t.derivaAgora = 0;
  ajuda("Dê a volta no cômodo e volte a este mesmo lugar", 3000);
});
$("limpar").addEventListener("click", () => {
  t.grade = novaGrade(); t.bussola = novaBussola(); t.caixa = null; t.pedacos = []; t.ultimaCaixa = -1e9;
  t.alvo = null; t.completo = false; t.alvosFeitos = 0;
});
tela.style.pointerEvents = "auto";
tela.addEventListener("click", (ev) => {
  if (!t.medir || !window.XR8) return;
  const acerto = window.XR8.XrController.hitTest(ev.clientX / innerWidth, ev.clientY / innerHeight, ["FEATURE_POINT"])?.[0];
  if (!acerto?.position) { ajuda("Não achei ponto aí. Toque bem na quina do batente", 2000); return; }
  t.medir.push(acerto.position);
  if (t.medir.length === 1) ajuda("Agora toque no outro lado do batente");
  else {
    t.medida = distancia(t.medir[0], t.medir[1]);
    t.medir = null;
    $("medir").classList.remove("ativo");
    ajuda(`${Math.round(t.medida * 100)} cm. A porta comum tem cerca de 80 cm por dentro do batente.`, 4000);
  }
});

let tempoAjuda = null;
function ajuda(texto, ms) {
  clearTimeout(tempoAjuda);
  $("ajuda").textContent = texto;
  $("ajuda").hidden = false;
  if (ms) tempoAjuda = setTimeout(() => { $("ajuda").hidden = true; }, ms);
}

function mostrarErro(texto) {
  $("erro").textContent = `Não deu para ligar o rastreio: ${texto}`;
  $("erro").hidden = false;
  $("inicio").hidden = false;
}

// ---------- início ----------
$("comecar").addEventListener("click", async () => {
  // O motor só liga uma vez por página: depois de uma tentativa, recarrega.
  if (t.rodou) { location.reload(); return; }
  // iPhone: giroscópio e acelerômetro só com permissão pedida no próprio
  // toque. Os dois pedidos saem juntos, antes de qualquer espera, senão o
  // Safari perde o toque e nega o segundo.
  const pedidos = [window.DeviceMotionEvent, window.DeviceOrientationEvent]
    .map((E) => E?.requestPermission?.().catch(() => "denied"));
  const respostas = await Promise.all(pedidos);
  if (respostas.includes("denied")) {
    mostrarErro("o Safari não liberou o movimento do celular. Recarregue a página e toque em Permitir.");
    return;
  }
  const XR8 = window.XR8 ?? (await Promise.race([
    new Promise((ok) => window.addEventListener("xrloaded", () => ok(window.XR8), { once: true })),
    new Promise((ok) => setTimeout(() => ok(null), 20000)),
  ]));
  if (!XR8) { mostrarErro("o motor de rastreio não carregou. Confira a internet e toque em Começar de novo."); return; }
  try {
    // Escala absoluta: metros de verdade (o motor calibra com o movimento).
    XR8.XrController.configure({ scale: "absolute", enableWorldPoints: true });
    XR8.addCameraPipelineModules([XR8.GlTextureRenderer.pipelineModule(), XR8.XrController.pipelineModule(), modulo(XR8)]);
    t.rodou = true;
    XR8.run({ canvas: $("camera") });
  } catch (e) {
    mostrarErro(String(e?.message ?? e));
    return;
  }
  $("inicio").hidden = true;
  for (const id of ["painel", "barra", "marca"]) $(id).hidden = false;
  ajuda("Mexa o celular devagar de um lado para o outro", 4000);
});
