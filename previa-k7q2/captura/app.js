// Captura guiada do anúncio: a tela. Uma gravação contínua da casa; cada
// cômodo tem seu anel de direções, que fica verde quando a câmera aprova.
// Se um cômodo não ficou bom, a pessoa volta nele e diz o nome de novo, na
// mesma gravação, e o anel daquele cômodo continua de onde parou.
//
// Dois modos:
// - medidas (Android com ARCore, pelo WebXR): a câmera sabe onde está em
//   metros, a altura do chão e a distância das paredes. Dá escala real.
// - vídeo (iPhone e o resto): câmera + giroscópio. A escala sai depois, no
//   processamento, cruzando réguas padrão (porta, espelho de tomada...).

import {
  FATIAS, COMODO_COMPLETO, arredondar, areaDoContorno, avisoDeAltura, comodoDaFala,
  direcaoDaCamera, direcaoDoQuaternion, fatiasCompletas, formatoDoVideo, fracao,
  lerFotoDeMedida, nitidez, novaCobertura, novoAvaliadorDeNitidez, registrar,
} from "./logica.js";
import * as envio3d from "./envio3d.js";

const $ = (id) => document.getElementById(id);
const AVISOS = {
  devagar: "Mais devagar",
  levante: "Aponte um pouco mais para cima",
  abaixe: "Aponte um pouco mais para baixo",
  tremida: "Imagem tremida, segure firme",
  suba: "Levante o celular até o peito",
  desca: "Abaixe o celular até o rosto",
};
const NOMES_RAPIDOS = ["Sala", "Cozinha", "Quarto", "Quarto 2", "Suíte", "Banheiro", "Varanda", "Área de serviço", "Corredor"];

let estado = null;

// ---------- posição do celular e mão ----------
function lerPostura() {
  const retrato = window.matchMedia?.("(orientation: portrait)").matches ?? true;
  document.body.classList.toggle("retrato", retrato);
  document.body.classList.toggle("paisagem", !retrato);
  if (estado) estado.posturas.push({ t: segundos(), retrato });
}
window.matchMedia?.("(orientation: portrait)").addEventListener?.("change", lerPostura);
$("canhoto").addEventListener("change", (e) => document.body.classList.toggle("canhoto", e.target.checked));
lerPostura();

// ---------- modo ----------
let temAR = false;
(async () => {
  try {
    temAR = !!(await navigator.xr?.isSessionSupported?.("immersive-ar"));
  } catch { temAR = false; }
  $("modo-texto").textContent = temAR
    ? "Este celular mede o cômodo em metros enquanto você grava."
    : "Este celular grava o vídeo; as medidas saem depois, no processamento.";
})();

const segundos = () => (estado?.inicio != null ? (performance.now() - estado.inicio) / 1000 : 0);

function novoEstado(modo) {
  return {
    modo, inicio: null, inicioISO: null, fimISO: null, gravando: false,
    comodos: new Map(), atual: null, posturas: [], poses: [], gps: [],
    alturaChao: null, avisos: {}, porta: null, pedacos: [], tremida: false, ultimoAviso: null,
    avaliar: novoAvaliadorDeNitidez(),
  };
}

// ---------- cômodos ----------
function entrarNoComodo(nome, origem) {
  const e = estado;
  if (!nome || e.atual === nome) return;
  const t = segundos();
  // O trecho da porta de entrada (filmada de fora) vai do início até o
  // primeiro cômodo dito. O tour 3D abre com essa porta (Johann, 25/12).
  if (e.porta && e.porta.ate == null) e.porta.ate = arredondar(t, 1);
  const anterior = e.comodos.get(e.atual);
  if (anterior) anterior.trechos.at(-1).ate = arredondar(t, 1);
  let c = e.comodos.get(nome);
  if (!c) {
    c = { nome, cobertura: novaCobertura(), trechos: [], paredes: [], disse: [] };
    e.comodos.set(nome, c);
  }
  c.trechos.push({ de: arredondar(t, 1), ate: null });
  c.disse.push({ t: arredondar(t, 1), como: origem });
  c.cobertura = { ...c.cobertura, ultima: null };
  e.atual = nome;
  $("escolher-comodo").hidden = true;
  mostrarPergunta();
  desenharAnel();
}

function mostrarPergunta() {
  const p = $("pergunta");
  const c = estado?.comodos.get(estado.atual);
  p.classList.toggle("ok", !!c && fracao(c.cobertura) >= COMODO_COMPLETO);
  const faltam = [...(estado?.comodos.values() ?? [])]
    .filter((x) => x !== c && fracao(x.cobertura) < COMODO_COMPLETO).map((x) => x.nome);
  const resto = faltam.length ? ` · falta: ${faltam.join(", ")}` : "";
  let texto;
  if (!c && estado?.gravando) texto = "Filme a porta de entrada, de fora, e entre. Lá dentro, diga o nome do cômodo.";
  else if (!c) texto = "Comece do lado de fora, filmando a porta de entrada.";
  else if (fracao(c.cobertura) >= COMODO_COMPLETO) texto = `${c.nome} aprovado. No próximo, diga o nome.${resto}`;
  else texto = `${c.nome}: ${Math.round(fracao(c.cobertura) * 100)}%${resto}`;
  if ($("pergunta-texto").textContent !== texto) $("pergunta-texto").textContent = texto;
}

$("pergunta").addEventListener("click", () => {
  const caixa = $("escolher-comodo");
  if (!caixa.hidden) { caixa.hidden = true; return; }
  const ja = [...(estado?.comodos.keys() ?? [])];
  caixa.replaceChildren(
    ...[...new Set([...ja, ...NOMES_RAPIDOS])].map((nome) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = nome;
      b.addEventListener("click", () => estado && entrarNoComodo(nome, "toque"));
      return b;
    }),
  );
  caixa.hidden = false;
});

// ---------- fala ----------
let ouvinte = null;
function ouvir() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $("pergunta").classList.remove("ouvindo"); return; }
  ouvinte = new SR();
  ouvinte.lang = "pt-BR";
  ouvinte.continuous = true;
  ouvinte.interimResults = false;
  ouvinte.onresult = (ev) => {
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const nome = comodoDaFala(ev.results[i][0].transcript);
      if (nome && estado?.gravando) entrarNoComodo(nome, "fala");
    }
  };
  // O Chrome encerra a escuta depois de um silêncio; enquanto grava, volta a ouvir.
  ouvinte.onend = () => { if (estado?.gravando) try { ouvinte.start(); } catch {} };
  ouvinte.onerror = (ev) => {
    if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
      ouvinte = null;
      $("pergunta").classList.remove("ouvindo");
    }
  };
  try { ouvinte.start(); $("pergunta").classList.add("ouvindo"); } catch {}
}
function pararDeOuvir() {
  const o = ouvinte;
  ouvinte = null;
  $("pergunta").classList.remove("ouvindo");
  try { o?.stop(); } catch {}
}

// ---------- anel ----------
function desenharAnel() {
  const c = estado?.comodos.get(estado.atual);
  const feitas = c ? fatiasCompletas(c.cobertura) : new Array(FATIAS).fill(false);
  const atual = c?.cobertura.ultima && c.cobertura.origem != null
    ? Math.floor((((c.cobertura.ultima.rumo - c.cobertura.origem) % 360) + 360) % 360 / (360 / FATIAS)) : -1;
  const r = 46;
  const ponto = (a) => `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`;
  $("anel").innerHTML = feitas.map((f, i) => {
    const a0 = ((i * 360) / FATIAS - 90 + 1.5) * (Math.PI / 180);
    const a1 = (((i + 1) * 360) / FATIAS - 90 - 1.5) * (Math.PI / 180);
    return `<path class="fatia${f ? " feita" : ""}${i === atual ? " atual" : ""}" d="M ${ponto(a0)} A ${r} ${r} 0 0 1 ${ponto(a1)}"/>`;
  }).join("");
}

function mostrarAviso(chave) {
  const el = $("aviso");
  if (chave) estado.avisos[chave] = (estado.avisos[chave] ?? 0) + 1;
  if (chave === estado.ultimoAviso) return;
  estado.ultimoAviso = chave;
  el.hidden = !chave;
  if (chave) el.textContent = AVISOS[chave];
}

// Uma leitura de direção (giroscópio ou pose do AR).
// conta: no Android só pinta a direção em que a câmera achou parede há pouco.
function leitura(dir, conta = true) {
  if (!estado?.gravando || !dir) return;
  const c = estado.comodos.get(estado.atual);
  const altura = avisoDeAltura(estado.alturaAgora);
  if (!c) { mostrarAviso(altura); return; }
  c.cobertura = registrar(c.cobertura, { ...dir, quando: segundos(), tremida: estado.tremida, conta });
  mostrarAviso(c.cobertura.aviso ?? altura);
  mostrarPergunta();
  desenharAnel();
}

function aoGirar(ev) {
  if (estado?.modo !== "video") return;
  leitura(direcaoDaCamera(ev.alpha, ev.beta, ev.gamma));
}
window.addEventListener("deviceorientation", aoGirar);

// ---------- nitidez (modo vídeo) ----------
function medirNitidez() {
  const v = $("previa");
  if (!estado?.gravando || estado.modo !== "video" || !v.videoWidth) return;
  const tela = $("amostra");
  const ctx = tela.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(v, 0, 0, tela.width, tela.height);
  const { data } = ctx.getImageData(0, 0, tela.width, tela.height);
  const cinza = new Float32Array(tela.width * tela.height);
  for (let i = 0; i < cinza.length; i++) cinza[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  estado.tremida = estado.avaliar(nitidez(cinza, tela.width, tela.height));
}

// ---------- GPS e horário (selo "Anunciante esteve no local") ----------
function pegarGps() {
  navigator.geolocation?.getCurrentPosition(
    (p) => estado?.gps.push({
      t: arredondar(segundos(), 1), lat: arredondar(p.coords.latitude, 6),
      lon: arredondar(p.coords.longitude, 6), precisao: Math.round(p.coords.accuracy),
    }),
    () => {},
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

// ---------- início ----------
$("comecar").addEventListener("click", async () => {
  $("erro-inicio").hidden = true;
  // iPhone: giroscópio só com permissão pedida num toque.
  try { await window.DeviceOrientationEvent?.requestPermission?.(); } catch {}
  if (temAR) {
    try { await iniciarAR(); return; } catch (erro) {
      console.warn("modo de medidas falhou, indo para o vídeo", erro);
    }
  }
  try { await iniciarVideo(); } catch {
    $("erro-inicio").textContent = "Não deu para abrir a câmera. Libere a câmera para este site e tente de novo.";
    $("erro-inicio").hidden = false;
  }
});

function mostrarTela(id) {
  for (const t of ["tela-inicio", "tela-gravar", "tela-resumo"]) $(t).hidden = t !== id;
}

async function iniciarVideo() {
  const fluxo = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false, // o vídeo não precisa de som; o microfone fica para a fala
  });
  estado = novoEstado("video");
  estado.fluxo = fluxo;
  $("previa").srcObject = fluxo;
  document.body.classList.remove("modo-ar");
  prepararGravacao(fluxo);
}

function prepararGravacao(fluxo) {
  const tipo = formatoDoVideo();
  estado.gravador = new MediaRecorder(fluxo, tipo ? { mimeType: tipo, videoBitsPerSecond: 8e6 } : undefined);
  estado.tipo = tipo || estado.gravador.mimeType || "video/webm";
  estado.gravador.ondataavailable = (ev) => ev.data?.size && estado.pedacos.push(ev.data);
  estado.gravador.onstop = terminar;
  mostrarTela("tela-gravar");
  mostrarPergunta();
  desenharAnel();
}

$("gravar").addEventListener("click", () => {
  if (!estado) return;
  if (!estado.gravando) comecarGravacao();
  else pararGravacao();
});

function comecarGravacao() {
  estado.gravando = true;
  estado.inicio = performance.now();
  estado.inicioISO = new Date().toISOString();
  estado.gravador.start(1000);
  estado.porta = { de: 0, ate: null };
  mostrarPergunta();
  $("gravar").classList.add("gravando");
  $("gravar").setAttribute("aria-label", "Terminar");
  pegarGps();
  estado.relogio = setInterval(() => {
    const s = Math.floor(segundos());
    $("tempo").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    medirNitidez();
  }, 400);
  ouvir();
}

function pararGravacao() {
  estado.gravando = false;
  estado.fimISO = new Date().toISOString();
  const c = estado.comodos.get(estado.atual);
  if (c) c.trechos.at(-1).ate = arredondar(segundos(), 1);
  if (estado.porta?.ate == null) estado.porta = { de: 0, ate: null, faltou: true };
  clearInterval(estado.relogio);
  pararDeOuvir();
  pegarGps();
  $("gravar").classList.remove("gravando");
  try { estado.gravador.stop(); } catch { terminar(); }
  estado.sessaoAR?.end().catch(() => {});
}

// ---------- resumo ----------
function pacote() {
  const e = estado;
  return {
    versao: 1,
    modo: e.modo,
    inicio: e.inicioISO,
    fim: e.fimISO,
    duracao: arredondar(segundos(), 1),
    tipoDoVideo: e.tipo,
    mao: document.body.classList.contains("canhoto") ? "esquerda" : "direita",
    posturas: e.posturas,
    porta: e.porta,
    comodos: [...e.comodos.values()].map((c) => ({
      nome: c.nome,
      aprovado: fracao(c.cobertura) >= COMODO_COMPLETO,
      cobertura: arredondar(fracao(c.cobertura), 2),
      trechos: c.trechos,
      disse: c.disse,
      areaMedida: c.paredes.length >= 6 ? arredondar(areaDoContorno(c.paredes), 1) : null,
      paredes: c.paredes.map(([x, z]) => [arredondar(x, 2), arredondar(z, 2)]),
    })),
    avisos: e.avisos,
    // Regra do Johann (24/12): com o 3D e a planta prontos, apaga-se tudo o
    // que é bruto (vídeo, fotos de medida); fica só o resultado.
    apagarBrutosDepoisDo3d: true,
    // Pontos de GPS ficam só até a conferência com o endereço do anúncio;
    // depois guarda-se só o resultado (selo), não os pontos.
    gps: e.gps,
    medidas: e.modo === "ar"
      ? { alturaMediaDoCelular: e.alturas?.length ? arredondar(e.alturas.reduce((s, a) => s + a, 0) / e.alturas.length, 2) : null, poses: e.poses }
      : null,
  };
}

function terminar() {
  if (estado.terminou) return;
  estado.terminou = true;
  estado.fluxo?.getTracks().forEach((t) => t.stop());
  const dados = pacote();
  const lista = $("lista-comodos");
  lista.replaceChildren(...(dados.comodos.length ? dados.comodos : [{ nome: "Nenhum cômodo marcado", cobertura: 0, trechos: [] }]).map((c) => {
    const li = document.createElement("li");
    const tempo = c.trechos.reduce((s, t) => s + ((t.ate ?? dados.duracao) - t.de), 0);
    li.innerHTML = `<b>${c.aprovado ? "✓ " : ""}${c.nome}</b><small>${Math.round(c.cobertura * 100)}% das direções` +
      `${c.trechos.length ? ` · ${Math.round(tempo)} s` : ""}${c.trechos.length > 1 ? ` · ${c.trechos.length} passagens` : ""}` +
      `${c.areaMedida ? ` · cerca de ${c.areaMedida} m²` : ""}${c.aprovado || !c.trechos.length ? "" : " · faltou completar"}</small>`;
    return li;
  }));
  const p = dados.porta;
  const portaOk = p && !p.faltou && p.ate - p.de >= 3;
  const portaLi = document.createElement("li");
  portaLi.innerHTML = `<b>${portaOk ? "✓ " : ""}Porta de entrada</b><small>${portaOk ? `${Math.round(p.ate - p.de)} s, filmada de fora` : "faltou filmar a porta de fora antes de entrar"}</small>`;
  lista.prepend(portaLi);
  const linhas = [
    ["Duração", `${Math.floor(dados.duracao / 60)} min ${Math.round(dados.duracao % 60)} s`],
    ["Início", new Date(dados.inicio).toLocaleString("pt-BR")],
    ["Modo", dados.modo === "ar" ? "com medidas" : "vídeo"],
    ["GPS", dados.gps.length ? `pego (precisão de ${Math.min(...dados.gps.map((g) => g.precisao))} m)` : "não pego"],
  ];
  if (dados.medidas?.alturaMediaDoCelular) linhas.push(["Altura do celular", `${dados.medidas.alturaMediaDoCelular.toFixed(2).replace(".", ",")} m do chão`]);
  $("dados").innerHTML = linhas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
  const video = new Blob(estado.pedacos, { type: estado.tipo });
  const ext = /mp4/.test(estado.tipo) ? "mp4" : "webm";
  const nome = `entre-aqui-${(dados.inicio ?? "").slice(0, 16).replace(/[:T]/g, "-")}`;
  const bv = $("baixar-video");
  bv.hidden = !video.size;
  bv.href = URL.createObjectURL(video);
  bv.download = `${nome}.${ext}`;
  $("baixar-dados").download = `${nome}.json`;
  estado.dados = dados;
  guardarDados();
  const sel = $("trena-comodo");
  sel.replaceChildren(...dados.comodos.map((c) => Object.assign(document.createElement("option"), { value: c.nome, textContent: c.nome })));
  $("trena").hidden = !dados.comodos.length;
  $("fotos").hidden = !/iPhone|iPad/.test(navigator.userAgent);
  $("fotos-lista").replaceChildren();
  estado.fotos = [];
  $("trena-ok").hidden = true;
  $("trena-cm").value = "";
  estado.video = video;
  $("teste3d").hidden = !(video.size && envio3d.config() && envio3d.temConta());
  $("teste3d-mandar").hidden = false;
  $("teste3d-mandar").disabled = false;
  $("teste3d-nota").hidden = true;
  $("teste3d-ver").hidden = true;
  mostrarTela("tela-resumo");
}

$("teste3d-mandar").addEventListener("click", async () => {
  const botao = $("teste3d-mandar");
  const nota = $("teste3d-nota");
  botao.disabled = true;
  nota.hidden = false;
  try {
    const nome = (estado.dados?.comodos ?? []).map((c) => c.nome).slice(0, 3).join(", ");
    const id = await envio3d.mandar(estado.video, {
      nome,
      aoAndar: ({ parte, total }) => { nota.textContent = total > 1 ? `Enviando a parte ${parte} de ${total}…` : "Enviando…"; },
    });
    nota.textContent = "Enviado. A GPU pega um vídeo por vez, de hora em hora, e monta as versões em algumas horas.";
    botao.hidden = true;
    const ver = $("teste3d-ver");
    ver.href = `../#teste-3d?id=${id}`;
    ver.hidden = false;
  } catch (erro) {
    nota.textContent = `Não deu para enviar: ${erro?.message ?? erro}. Tente de novo.`;
    botao.disabled = false;
  }
});

function guardarDados() {
  $("baixar-dados").href = URL.createObjectURL(new Blob([JSON.stringify(estado.dados, null, 1)], { type: "application/json" }));
  window.__ultimaCaptura = estado.dados; // para os testes
}

// Fotos Retrato (iPhone). O campo aceita qualquer arquivo, sem "só imagem",
// para o iPhone mandar o original (HEIC) e não converter para JPEG, que perde
// a profundidade. O arquivo fica cru, sem reduzir nem recomprimir.
$("fotos-arquivo").addEventListener("change", async (ev) => {
  for (const arquivo of [...ev.target.files].slice(0, 3 - estado.fotos.length)) {
    const info = lerFotoDeMedida(new Uint8Array(await arquivo.arrayBuffer()));
    estado.fotos.push({ arquivo, ...info });
    const li = document.createElement("li");
    li.innerHTML = `<b>${info.profundidade ? "✓ com profundidade" : "sem profundidade"}</b><small>${info.formato.toUpperCase()} · ${(arquivo.size / 1e6).toFixed(1).replace(".", ",")} MB` +
      `${info.profundidade ? "" : info.formato === "jpeg" ? " · o iPhone converteu para JPEG" : " · tire no modo Retrato"}</small>`;
    $("fotos-lista").append(li);
  }
  estado.dados.fotosDeMedida = estado.fotos.map(({ arquivo, formato, profundidade }) => ({ nome: arquivo.name, bytes: arquivo.size, formato, profundidade }));
  guardarDados();
  ev.target.value = "";
});

// Trena (opcional): largura de uma porta, de batente a batente. É fácil de
// medir e de achar no vídeo pelo nome do cômodo.
$("trena-salvar").addEventListener("click", () => {
  const cm = Number(String($("trena-cm").value).replace(",", "."));
  if (!(cm >= 40 && cm <= 300)) {
    $("trena-ok").textContent = "Digite a largura em centímetros, entre 40 e 300.";
    $("trena-ok").hidden = false;
    return;
  }
  estado.dados.trena = { tipo: "porta-largura", comodo: $("trena-comodo").value, metros: cm / 100 };
  guardarDados();
  $("trena-ok").textContent = `Guardado: porta de ${$("trena-comodo").value}, ${cm} cm.`;
  $("trena-ok").hidden = false;
});

$("de-novo").addEventListener("click", () => {
  estado = null;
  $("tempo").textContent = "0:00";
  $("aviso").hidden = true;
  mostrarTela("tela-inicio");
});

// ---------- modo de medidas (WebXR + ARCore, Android) ----------
// A câmera aparece por trás da camada da tela (dom-overlay). Cada quadro dá a
// pose do celular em metros; o "local-floor" põe o chão em y = 0, então a
// altura do celular é o próprio y. Um raio para frente (hit-test) acha a
// parede: esses pontos desenham o contorno do cômodo. O vídeo é gravado
// copiando a imagem da câmera (camera-access) para uma tela que vira vídeo.
async function iniciarAR() {
  const sessao = await navigator.xr.requestSession("immersive-ar", {
    requiredFeatures: ["dom-overlay", "camera-access"],
    optionalFeatures: ["local-floor", "hit-test"],
    domOverlay: { root: $("tela-gravar") },
  });
  estado = novoEstado("ar");
  estado.sessaoAR = sessao;
  estado.alturas = [];
  document.body.classList.add("modo-ar");
  const tela = document.createElement("canvas");
  const gl = tela.getContext("webgl", { xrCompatible: true, preserveDrawingBuffer: true });
  await gl.makeXRCompatible?.();
  sessao.updateRenderState({ baseLayer: new XRWebGLLayer(sessao, gl) });
  const binding = new XRWebGLBinding(sessao, gl);
  let espaco;
  let chao = true;
  try { espaco = await sessao.requestReferenceSpace("local-floor"); } catch {
    espaco = await sessao.requestReferenceSpace("local");
    chao = false;
  }
  let raio = null;
  try {
    raio = await sessao.requestHitTestSource({ space: await sessao.requestReferenceSpace("viewer") });
  } catch {}
  const copiar = copiadorDeCamera(gl, tela);
  let ultimaPose = 0;
  sessao.addEventListener("end", () => { if (estado?.gravando) pararGravacao(); });
  const quadro = (_t, frame) => {
    if (!estado || estado.sessaoAR !== sessao) return;
    sessao.requestAnimationFrame(quadro);
    const pose = frame.getViewerPose(espaco);
    if (!pose) return;
    const view = pose.views[0];
    if (view.camera) copiar(binding.getCameraImage(view.camera), view.camera.width, view.camera.height);
    const { position: p, orientation: q } = pose.transform;
    if (chao) {
      estado.alturaAgora = p.y;
      if (estado.gravando) estado.alturas.push(p.y);
    }
    if (raio && estado.gravando) {
      const hit = frame.getHitTestResults(raio)[0]?.getPose(espaco)?.transform.position;
      const c = estado.comodos.get(estado.atual);
      // Parede: ponto a mais de 30 cm, quase na altura do celular.
      if (hit && c && Math.hypot(hit.x - p.x, hit.z - p.z) > 0.3 && Math.abs(hit.y - p.y) < 0.6) {
        c.paredes.push([hit.x, hit.z]);
        estado.paredeEm = segundos();
      }
    }
    const agora = segundos();
    if (estado.gravando && agora - ultimaPose >= 0.1) {
      ultimaPose = agora;
      estado.poses.push([arredondar(agora, 2), arredondar(p.x), arredondar(p.y), arredondar(p.z), arredondar(q.x), arredondar(q.y), arredondar(q.z), arredondar(q.w)]);
      const alt = estado.alturaAgora;
      $("medidas").hidden = !chao;
      if (chao) $("medidas").textContent = `Celular a ${alt.toFixed(2).replace(".", ",")} m do chão`;
    }
    // Sem hit-test, pinta como no iPhone; com ele, só onde a parede foi vista.
    leitura(direcaoDoQuaternion([q.x, q.y, q.z, q.w]), !raio || segundos() - (estado.paredeEm ?? -9) < 0.3);
  };
  sessao.requestAnimationFrame(quadro);
  prepararGravacao(tela.captureStream(30));
}

// Desenha a textura da câmera numa tela comum, que o MediaRecorder grava.
function copiadorDeCamera(gl, tela) {
  const sombreador = (tipo, fonte) => {
    const s = gl.createShader(tipo);
    gl.shaderSource(s, fonte);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sombreador(gl.VERTEX_SHADER, "attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0,1);}"));
  gl.attachShader(prog, sombreador(gl.FRAGMENT_SHADER, "precision mediump float;varying vec2 uv;uniform sampler2D t;void main(){gl_FragColor=texture2D(t,uv);}"));
  gl.linkProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  return (textura, largura, altura) => {
    if (!textura) return;
    if (tela.width !== largura || tela.height !== altura) { tela.width = largura; tela.height = altura; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, largura, altura);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textura);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}
