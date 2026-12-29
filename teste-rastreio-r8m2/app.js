// Teste do rastreio: liga o motor do 8th Wall, lê a pose do celular a cada
// quadro, pergunta à cena onde estão as superfícies numa grade de pontos da
// tela e pinta de verde os cubinhos já vistos. Mostra os números do teste.

import {
  areas, distancia, inverterPose, marcar, matrizDaPose, novaGrade, projetar,
  quadrosPorSegundo, registrarAltura, LADO,
} from "./logica.js";

const $ = (id) => document.getElementById(id);
const t = {
  grade: novaGrade(), tempos: [], inicio: 0, pose: null, projecao: null, status: "-", motivo: "",
  partida: null, medir: null, medida: null, maiorDeriva: null, quadros: 0,
};
window.__teste = t; // para os testes

// Pontos da tela onde se pergunta "o que tem aqui?" (5 x 7), um lote por vez.
const AMOSTRAS = [];
for (let i = 0; i < 5; i++) for (let j = 0; j < 7; j++) AMOSTRAS.push([(i + 0.5) / 5, (j + 0.5) / 7]);

function amostrar(XR8) {
  if (!t.pose) return;
  for (let k = 0; k < 7; k++) {
    const [x, y] = AMOSTRAS[(t.quadros * 7 + k) % AMOSTRAS.length];
    const acertos = XR8.XrController.hitTest(x, y, ["FEATURE_POINT", "ESTIMATED_SURFACE"]) || [];
    if (acertos[0]?.position) marcar(t.grade, acertos[0].position, t.pose.p);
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
    t.status = r.trackingStatus ?? t.status;
    t.motivo = r.trackingReason ?? "";
    if (r.position && r.rotation) {
      t.pose = { p: { ...r.position }, q: { ...r.rotation } };
      registrarAltura(t.grade, r.position.y);
      if (t.partida) {
        const d = distancia(t.partida, r.position);
        t.derivaAgora = d;
      }
    }
    if (r.intrinsics) t.projecao = r.intrinsics;
    if (t.status === "NORMAL") amostrar(XR8);
    desenhar();
  },
  onException: (e) => mostrarErro(String(e?.message ?? e)),
});

// ---------- desenho ----------
const tela = $("verde");
const ctx = tela.getContext("2d");
function desenhar() {
  const w = (tela.width = innerWidth * devicePixelRatio);
  const h = (tela.height = innerHeight * devicePixelRatio);
  ctx.clearRect(0, 0, w, h);
  if (t.pose && t.projecao) {
    const vista = inverterPose(matrizDaPose(t.pose.p, t.pose.q));
    const foco = (t.projecao[5] * h) / 2;
    ctx.fillStyle = "rgba(60, 220, 120, 0.38)";
    let n = 0;
    for (const c of t.grade.cubos.values()) {
      const s = projetar(c, t.projecao, vista, w, h);
      if (!s) continue;
      const lado = Math.min(160, (LADO * foco) / s.profundidade);
      ctx.fillRect(s.x - lado / 2, s.y - lado / 2, lado, lado);
      if (++n > 4000) break;
    }
  }
  const a = areas(t.grade);
  const m2 = (v) => v.toFixed(1).replace(".", ",");
  const seg = t.inicio ? Math.round((performance.now() - t.inicio) / 1000) : 0;
  $("painel").innerHTML =
    `Rastreio: <b>${t.status === "NORMAL" ? "ok" : t.status === "LIMITED" ? "fraco" : t.status}</b>${t.motivo && t.status !== "NORMAL" ? ` (${t.motivo})` : ""}` +
    ` · ${Math.round(quadrosPorSegundo(t.tempos))} quadros/s · ${seg} s<br>` +
    `Visto: parede ${m2(a.parede)} m² · chão ${m2(a.chao)} m² · teto ${m2(a.teto)} m²` +
    (t.medida != null ? `<br>Medida tocada: <b>${Math.round(t.medida * 100)} cm</b>` : "") +
    (t.partida ? `<br>Distância do ponto de partida: <b>${Math.round((t.derivaAgora ?? 0) * 100)} cm</b>` : "");
}

// ---------- botões ----------
$("medir").addEventListener("click", () => {
  t.medir = [];
  t.medida = null;
  $("medir").classList.add("ativo");
  ajuda("Toque num lado do batente da porta");
});
$("partida").addEventListener("click", () => {
  if (!t.pose) return;
  t.partida = { ...t.pose.p };
  t.derivaAgora = 0;
  ajuda("Dê a volta no cômodo e volte a este mesmo lugar", 3000);
});
$("limpar").addEventListener("click", () => { t.grade = novaGrade(); });
tela.style.pointerEvents = "auto";
tela.addEventListener("click", (ev) => {
  if (!t.medir || !window.XR8) return;
  const acerto = window.XR8.XrController.hitTest(ev.clientX / innerWidth, ev.clientY / innerHeight, ["FEATURE_POINT", "ESTIMATED_SURFACE"])?.[0];
  if (!acerto?.position) { ajuda("Não achei superfície aí. Toque de novo, mais perto da porta", 2000); return; }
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
  // iPhone: giroscópio e acelerômetro só com permissão pedida num toque.
  try { await window.DeviceMotionEvent?.requestPermission?.(); } catch {}
  try { await window.DeviceOrientationEvent?.requestPermission?.(); } catch {}
  const XR8 = window.XR8 ?? (await Promise.race([
    new Promise((ok) => window.addEventListener("xrloaded", () => ok(window.XR8), { once: true })),
    new Promise((ok) => setTimeout(() => ok(null), 20000)),
  ]));
  if (!XR8) { mostrarErro("o motor de rastreio não carregou. Confira a internet e toque em Começar de novo."); return; }
  try {
    // Escala absoluta: metros de verdade (o motor calibra com o movimento).
    XR8.XrController.configure({ scale: "absolute", enableWorldPoints: true });
    XR8.addCameraPipelineModules([XR8.GlTextureRenderer.pipelineModule(), XR8.XrController.pipelineModule(), modulo(XR8)]);
    XR8.run({ canvas: $("camera") });
  } catch (e) {
    mostrarErro(String(e?.message ?? e));
    return;
  }
  $("inicio").hidden = true;
  for (const id of ["painel", "barra", "marca"]) $(id).hidden = false;
  ajuda("Mexa o celular devagar de um lado para o outro", 4000);
});
