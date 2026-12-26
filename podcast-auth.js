(() => {
  "use strict";

  function loadSharedAccessPolicy() {
    if (document.querySelector('script[data-ats-shared-access]')) return;
    const script = document.createElement("script");
    script.src = "https://ricmurtapsicologia.github.io/Curso-ATS/auth-extra.js?v=20261012-cfsd";
    script.async = false;
    script.dataset.atsSharedAccess = "true";
    // Only if the shared loader itself fails, load the current canonical policy once.
    script.addEventListener("error", () => {
      if (document.querySelector('script[src*="/Curso-ATS/access-2026.js"]')) return;
      const fallback = document.createElement("script");
      fallback.src = "https://ricmurtapsicologia.github.io/Curso-ATS/access-2026.js?v=20261012-cfsd";
      fallback.async = false;
      fallback.dataset.catsAccess = "fallback";
      fallback.addEventListener("load", () => { fallback.dataset.catsLoaded = "1"; }, {once:true});
      document.head.appendChild(fallback);
    }, {once:true});
    document.head.appendChild(script);
  }

  loadSharedAccessPolicy();

  const KEY_MAP = Object.freeze({
    curso_ats_auth_v3: "gav_auth_v1",
    ats_login_attempts_v3: "gav_login_attempts_v1"
  });

  const storageProto = Storage.prototype;
  if (!window.__gavAuthStorageMapped) {
    const original = Object.freeze({
      getItem: storageProto.getItem,
      setItem: storageProto.setItem,
      removeItem: storageProto.removeItem
    });

    const mapKey = key => KEY_MAP[String(key)] || String(key);
    storageProto.getItem = function (key) { return original.getItem.call(this, mapKey(key)); };
    storageProto.setItem = function (key, value) { return original.setItem.call(this, mapKey(key), value); };
    storageProto.removeItem = function (key) { return original.removeItem.call(this, mapKey(key)); };

    Object.defineProperty(window, "__gavAuthStorageMapped", { value: true });
  }

  const hourglassSvg = `
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="#07101f"/>
      <path d="M20 13h24M20 51h24" stroke="#ffdd00" stroke-width="4" stroke-linecap="round"/>
      <path d="M23 16c0 9 5 12 9 16-4 4-9 7-9 16h18c0-9-5-12-9-16 4-4 9-7 9-16H23Z" fill="none" stroke="#fff" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M27 23h10c-1.7 3.2-3.4 4.7-5 6.3-1.7-1.6-3.3-3.1-5-6.3Zm2.2 18c.9-2 1.8-3 2.8-4 1 1 1.9 2 2.8 4h-5.6Z" fill="#ffdd00"/>
    </svg>`;

  let autoTimer = 0;
  const onlyDigits = value => String(value || "").replace(/\D/g, "");

  function setText(root, selector, value) {
    const node = root.querySelector(selector);
    if (node && node.textContent !== value) node.textContent = value;
  }

  function bindAutoAccess(gate) {
    const form = gate.querySelector("#catsAuthForm");
    const input = gate.querySelector("#catsAuthInput");
    if (!form || !input) return;

    // The canonical supplemental validator requests a second submit only when it
    // has explicitly delegated to the original ATS validator. Dispatch that
    // delegated submit directly: native requestSubmit can be ignored while an
    // earlier submission is still being processed. The ATS validation handler
    // still decides access; no credentials, hashes or sessions are changed here.
    if (!form.__gavDelegatedSubmitBound && typeof form.requestSubmit === "function") {
      const nativeSubmit = form.requestSubmit.bind(form);
      Object.defineProperty(form, "__gavDelegatedSubmitBound", {value:true});
      Object.defineProperty(form, "requestSubmit", {configurable:true, value:function(submitter) {
        if (form.dataset.catsAccessBypass === "1") {
          form.dispatchEvent(new SubmitEvent("submit", {bubbles:true,cancelable:true,submitter:submitter || null}));
          return;
        }
        return submitter ? nativeSubmit(submitter) : nativeSubmit();
      }});
    }

    if (input.dataset.autoAccessBound === "1") return;
    input.dataset.autoAccessBound = "1";

    setText(gate, "#catsAuthHelp", "Matrícula BM/PM: 7 números. CPF cadastrado: 11 números. Use o botão Acessar ou Enter.");

    const trySubmit = delay => {
      window.clearTimeout(autoTimer);
      const current = onlyDigits(input.value);
      if (current.length !== 11) return;
      autoTimer = window.setTimeout(() => {
        if (input.disabled) return;
        const latest = onlyDigits(input.value);
        if (latest !== current || latest.length !== 11) return;
        form.requestSubmit();
      }, delay);
    };

    input.addEventListener("input", () => {
      const length = onlyDigits(input.value).length;
      window.clearTimeout(autoTimer);
      if (length === 11) trySubmit(0);
    });
  }

  function maintainDynamicBranding(gate) {
    bindAutoAccess(gate);

    const messageText = gate.querySelector("#catsAuthMessageText");
    if (messageText?.textContent?.includes("Abrindo o ambiente")) {
      messageText.textContent = messageText.textContent.replace("Abrindo o ambiente", "Abrindo a biblioteca");
    }
  }

  function rebrandGate() {
    const gate = document.getElementById("catsAuthGate");
    if (!gate) return false;

    gate.removeAttribute("data-gav-branded");
    gate.setAttribute("aria-label", "Acesso ao Girando a Ampulheta da Vida");

    const brand = gate.querySelector(".cats-auth-brand");
    if (brand) brand.innerHTML = `${hourglassSvg}<span>CBMMG • Biblioteca de apoio</span>`;

    const title = gate.querySelector("#catsAuthTitle");
    if (title) title.innerHTML = `Girando a <span class="cats-auth-accent">Ampulheta</span> da Vida`;

    setText(gate, ".cats-auth-kicker", "Biblioteca sonora e trilhas de aprendizagem");
    setText(gate, ".cats-auth-hero-text", "Conteúdos complementares para escuta, reflexão técnica, aprofundamento em abordagem e Primeiros Socorros Psicológicos.");
    setText(gate, ".cats-auth-hero-foot span", "Identifique-se para acessar a biblioteca.");
    setText(gate, ".cats-auth-eyebrow", "Acesso à biblioteca");

    const loginTitle = gate.querySelector("#catsAuthLoginTitle");
    if (loginTitle) loginTitle.innerHTML = `Entre na <span class="cats-auth-accent">biblioteca</span>`;

    setText(gate, ".cats-auth-subtitle", "Informe sua credencial de acesso.");
    setText(gate, ".cats-auth-course-title", "Girando a Ampulheta da Vida");
    setText(gate, ".cats-auth-course-note", "Biblioteca de apoio às aulas e à formação em ATS.");
    setText(gate, ".cats-auth-note", "Acesso individual para pessoas previamente cadastradas.");

    const logo = gate.querySelector(".cats-auth-logo");
    if (logo) logo.innerHTML = hourglassSvg;

    const footerSpans = gate.querySelectorAll(".cats-auth-footer span");
    if (footerSpans[0]) footerSpans[0].textContent = "© 2026 Corpo de Bombeiros Militar de Minas Gerais. Todos os direitos reservados.";
    if (footerSpans[1]) footerSpans[1].textContent = "Girando a Ampulheta da Vida";

    maintainDynamicBranding(gate);
    if (!gate.__gavBrandObserver) {
      const brandingObserver = new MutationObserver(() => maintainDynamicBranding(gate));
      brandingObserver.observe(gate, { childList: true, subtree: true, characterData: true });
      Object.defineProperty(gate, "__gavBrandObserver", { value: brandingObserver });
    }

    gate.dataset.gavBranded = "true";
    document.documentElement.classList.remove("gav-auth-pending", "gav-auth-failed");
    return true;
  }

  function observeGate() {
    if (rebrandGate()) return;
    const observer = new MutationObserver(() => {
      if (rebrandGate()) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    window.setTimeout(() => {
      if (document.getElementById("catsAuthGate")) return;
      // Keep observing: a slow network may deliver the shared gate after the timeout.
      document.documentElement.classList.remove("gav-auth-pending");
      document.documentElement.classList.add("gav-auth-failed");
    }, 5000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", observeGate, { once: true });
  } else {
    observeGate();
  }
})();
