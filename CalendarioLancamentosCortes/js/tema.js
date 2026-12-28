// ============================================================
// tema.js — alterna entre modo noturno (padrão) e diurno
// A escolha fica salva no navegador (localStorage).
// ============================================================
(function () {
  const CHAVE = "agenda_tema";
  const raiz = document.documentElement;
  const botao = document.getElementById("btn-tema");
  if (!botao) return;

  function atualizarBotao() {
    const claro = raiz.dataset.tema === "claro";
    botao.textContent = claro ? "🌙 Modo noturno" : "☀️ Modo diurno";
  }

  botao.addEventListener("click", () => {
    const claro = raiz.dataset.tema !== "claro";
    if (claro) raiz.dataset.tema = "claro";
    else delete raiz.dataset.tema;
    try {
      localStorage.setItem(CHAVE, claro ? "claro" : "escuro");
    } catch (e) {
      // navegador sem armazenamento: o tema vale só nesta visita
    }
    atualizarBotao();
  });

  atualizarBotao();
})();
