(() => {
  "use strict";

  const manifest = window.GAV_MANIFEST;
  if (!manifest?.series?.length) throw new Error("GAV_MANIFEST ausente ou inválido.");

  const seriesById = Object.fromEntries(manifest.series.map(series => [series.id, series]));
  const itemById = new Map();
  manifest.series.forEach(series => (series.items || []).forEach(item => itemById.set(item.id, {series, item})));

  const LS = {
    ONBOARD: "gav:v4:onboard-done",
    LAST: "gav:v4:last-item",
    FILTER: seriesId => `gav:v4:filter:${seriesId}`,
    ITEM: itemId => `gav:v4:item:${itemId}`,
    LEGACY_LAST: "gav:last_series_v2",
    LEGACY_PROGRESS: url => `gav:progress:${url}`
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  const smooth = () => reducedMotion() ? "auto" : "smooth";
  const formatTime = seconds => {
    const value = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  };

  const dom = {
    body: document.body,
    onboarding: $("#onboarding"),
    onboardStart: $("#onboardStart"),
    onboardSkip: $("#onboardSkip"),
    aboutOpen: $("#aboutOpen"),
    aboutToggle: $("#aboutToggle"),
    aboutContent: $("#aboutContent"),
    heroPrimary: $("#heroPrimary"),
    heroProgress: $("#heroProgress"),
    seriesGrid: $("#seriesGrid"),
    panel: $("#libraryPanel"),
    kicker: $("#activeSeriesKicker"),
    title: $("#activeSeriesTitle"),
    desc: $("#activeSeriesDescription"),
    list: $("#episodeList"),
    tip: $("#audioTip"),
    back: $("#backToSeries"),
    live: $("#appStatus")
  };

  let lastFocus = null;
  let activeSeries = null;
  let activeItem = null;
  let playerController = null;
  let searchQuery = "";
  let filterMode = "all";
  let navigationEpoch = 0;
  let pspCatalog = [];
  let accessGranted = false;
  let experienceBound = false;
  const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

  const storage = {
    get(itemId) {
      try {
        const raw = localStorage.getItem(LS.ITEM(itemId));
        if (!raw) return {position:0, completed:false, lastPlayedAt:null,duration:0};
        const parsed = JSON.parse(raw);
        return {
          position: Math.max(0, Number(parsed.position) || 0),
          completed: Boolean(parsed.completed),
          lastPlayedAt: parsed.lastPlayedAt || null,
          duration: Number.isFinite(Number(parsed.duration)) ? Math.max(0,Number(parsed.duration)) : 0
        };
      } catch {
        return {position:0, completed:false, lastPlayedAt:null,duration:0};
      }
    },
    set(itemId, patch) {
      try {
        const current = this.get(itemId);
        const next = {...current, ...patch, completed: current.completed || Boolean(patch.completed)};
        localStorage.setItem(LS.ITEM(itemId), JSON.stringify(next));
        return next;
      } catch {
        const current = this.get(itemId);
        return {...current, ...patch, completed: current.completed || Boolean(patch.completed)};
      }
    },
    setLast(seriesId, itemId) {
      try {
        localStorage.setItem(LS.LAST, JSON.stringify({seriesId, itemId, at:new Date().toISOString()}));
      } catch {}
    },
    getLast() {
      try {
        const raw = localStorage.getItem(LS.LAST);
        if (raw) {
          const value = JSON.parse(raw);
          if (seriesById[value.seriesId]) return value;
        }
      } catch {}
      return null;
    },
    migrateLegacy() {
      manifest.series.forEach(series => {
        (series.items || []).forEach(item => {
          try {
            if (localStorage.getItem(LS.ITEM(item.id))) return;
            const raw = localStorage.getItem(LS.LEGACY_PROGRESS(item.url));
            if (raw == null) return;
            const position = Math.max(0, parseFloat(raw) || 0);
            if (position > 0) this.set(item.id, {position, completed:false, lastPlayedAt:null});
          } catch {}
        });
      });
      try {
        if (!localStorage.getItem(LS.LAST)) {
          const legacySeries = localStorage.getItem(LS.LEGACY_LAST);
          const series = seriesById[legacySeries];
          if (series?.items?.length) {
            const candidate = series.items.find(item => this.get(item.id).position > 0) || series.items[0];
            this.setLast(series.id, candidate.id);
          }
        }
      } catch {}
    },
    seriesStats(series) {
      const items = series.kind === "psp" ? Array.from({length:series.itemCount || 0}, (_,i)=>({id:`psp-${String(i+1).padStart(2,"0")}`})) : (series.items || []);
      if (!items.length) return {completed:0, started:0, total:series.itemCount || 0, percent:0};
      let completed = 0;
      let started = 0;
      items.forEach(item => {
        const state = this.get(item.id);
        if (state.completed) completed += 1;
        if (state.completed || state.position > 1) started += 1;
      });
      return {completed, started, total:items.length, percent:Math.round((completed / items.length) * 100)};
    }
  };

  function announce(message) {
    if (!dom.live) return;
    dom.live.textContent = "";
    requestAnimationFrame(() => { dom.live.textContent = message; });
  }

  function scrollTo(element, block = "start") {
    element?.scrollIntoView({behavior:smooth(), block});
  }

  function setAbout(open) {
    dom.aboutContent?.classList.toggle("is-open", open);
    dom.aboutToggle?.setAttribute("aria-expanded", String(open));
    if (dom.aboutToggle) dom.aboutToggle.textContent = open ? "Ocultar proposta" : "Entenda a proposta";
  }

  function getFocusable(root) {
    return $$("a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])", root)
      .filter(el => !el.hidden && el.offsetParent !== null);
  }

  function openOnboard() {
    if (!dom.onboarding) return;
    lastFocus = document.activeElement;
    dom.onboarding.classList.add("is-open");
    dom.onboarding.setAttribute("aria-hidden", "false");
    document.documentElement.style.overflow = "hidden";
    window.setTimeout(() => { if (accessGranted && dom.onboarding?.classList.contains("is-open")) dom.onboardStart?.focus(); }, 40);
  }

  function closeOnboard() {
    try { localStorage.setItem(LS.ONBOARD, "1"); } catch {}
    dom.onboarding?.classList.remove("is-open");
    dom.onboarding?.setAttribute("aria-hidden", "true");
    document.documentElement.style.overflow = "";
    lastFocus?.focus?.();
  }

  function trapOnboardFocus(event) {
    if (event.key !== "Tab" || !dom.onboarding?.classList.contains("is-open")) return;
    const focusable = getFocusable(dom.onboarding);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function seriesStatus(series) {
    if (series.status === "available") return {label:"Disponível", className:"available"};
    if (series.status === "maintenance") return {label:"Em manutenção", className:"building"};
    return {label:"Em preparação", className:"building"};
  }

  function renderSeries() {
    if (!dom.seriesGrid) return;
    dom.seriesGrid.innerHTML = "";
    manifest.series.forEach(series => {
      const status = seriesStatus(series);
      const stats = storage.seriesStats(series);
      const total = series.items?.length || series.itemCount || 0;
      const progressText = stats.completed > 0 ? `${stats.completed} de ${total} concluídos` : `${total} ${series.kind === "psp" ? "cards" : "episódios"}`;
      const action = series.status === "available" ? (stats.started > 0 ? "Continuar trilha" : (series.kind === "psp" ? "Abrir trilha" : "Explorar episódios")) : "Disponível em breve";
      const card = document.createElement("article");
      card.className = "series-card";
      card.dataset.series = series.id;
      card.innerHTML = `
        <div class="series-media"><picture>${series.imageWebp ? `<source type="image/webp" srcset="${series.imageSmall} 192w, ${series.imageWebp} 384w" sizes="(max-width: 359px) 80px, (max-width: 699px) 94px, 112px">` : ""}<img src="${series.image}" alt="${series.alt}" width="384" height="576" loading="lazy" decoding="async"></picture></div>
        <div class="series-body">
          <span class="series-badge">Série ${series.id}</span>
          <h3>${series.title}</h3>
          <p>${series.description}</p>
          <div class="series-meta"><span class="pill ${status.className}">${status.label}</span><span class="pill">${progressText}</span></div>
          ${stats.total ? `<div class="series-progress" aria-label="Progresso: ${stats.percent}%"><span style="width:${stats.percent}%"></span></div>` : ""}
          <div class="series-actions"><button class="btn ${series.status === "available" ? "" : "ghost"}" type="button" data-series-id="${series.id}" ${series.status === "available" ? "" : "disabled"}>${action}</button></div>
        </div>`;
      const button = $("button", card);
      if (series.status === "available") button?.addEventListener("click", () => openSeries(series.id));
      dom.seriesGrid.appendChild(card);
    });
  }

  const durationFor = (id,state) => state.duration || manifest.durations?.[id] || 0;
  function allStudyItems() {
    const pspSeries=seriesById["3"];
    return [...itemById.values(), ...Array.from({length:pspSeries.itemCount},(_,i)=>({
      series:pspSeries,item:{id:"psp-"+String(i+1).padStart(2,"0"),code:"PSP "+String(i+1).padStart(2,"0"),title:pspCatalog[i]?.title || "Microaula "+(i+1)}
    }))];
  }
  function studySnapshot() {
    const entries=allStudyItems().map(record=>({...record,state:storage.get(record.item.id)}));
    const history=entries.filter(({state})=>state.completed || state.position>1 || !!state.lastPlayedAt)
      .sort((a,b)=>(Date.parse(b.state.lastPlayedAt)||0)-(Date.parse(a.state.lastPlayedAt)||0));
    const completed=entries.filter(({state})=>state.completed).length;
    const inProgress=history.filter(({state})=>!state.completed).length;
    return {entries,history,completed,inProgress,total:entries.length};
  }
  function updateStudy() {
    const summary=$("#studySummary"), history=$("#studyHistory"), resume=$("#studyResume");
    if(!summary || !history || !resume) return;
    const snapshot=studySnapshot();
    summary.textContent=snapshot.completed+" de "+snapshot.total+" concluídos · "+snapshot.inProgress+" em andamento";
    const bar=$("#studyProgress"); if(bar){bar.max=snapshot.total;bar.value=snapshot.completed;}
    const last=storage.getLast();
    const target=snapshot.entries.find(({series,item})=>series.id===last?.seriesId && item.id===last?.itemId) || snapshot.history[0];
    resume.href=target?"#serie-"+target.series.id+"/"+target.item.id:"#series";
    resume.textContent=target?"Retomar: "+target.item.code:"Iniciar os estudos";
    history.replaceChildren();
    if(!snapshot.history.length) {const p=document.createElement("li");p.textContent="Ainda não há histórico de escuta neste dispositivo.";history.append(p);return;}
    snapshot.history.forEach(({series,item,state})=>{
      const row=document.createElement("li"), link=document.createElement("a"), meta=document.createElement("span");
      link.href="#serie-"+series.id+"/"+item.id;link.textContent=item.code+" — "+item.title;
      meta.textContent=(state.completed?"Concluído":state.position>1?"Posição "+formatTime(state.position):"Iniciado")+(durationFor(item.id,state)>0?" · "+formatTime(durationFor(item.id,state)):"");
      row.append(link,meta);history.append(row);
    });
  }
  function updateHero() {
    updateStudy();
    const last = storage.getLast();
    const target = last?.itemId ? itemById.get(last.itemId) : null;
    if (last?.seriesId === "3" && last.itemId) {
      const series = seriesById["3"];
      dom.body?.classList.add("has-progress");
      if (dom.heroPrimary) {
        dom.heroPrimary.textContent = "Continuar de onde parei";
        dom.heroPrimary.href = `#serie-3/${last.itemId}`;
      }
      if (dom.heroProgress) {
        dom.heroProgress.hidden = false;
        dom.heroProgress.textContent = `Última trilha: ${series.shortTitle}`;
      }
      return;
    }
    if (target) {
      const state = storage.get(target.item.id);
      dom.body?.classList.add("has-progress");
      if (dom.heroPrimary) {
        dom.heroPrimary.textContent = "Continuar de onde parei";
        dom.heroPrimary.href = `#serie-${target.series.id}/${target.item.id}`;
      }
      if (dom.heroProgress) {
        dom.heroProgress.hidden = false;
        dom.heroProgress.textContent = `${target.series.shortTitle} · ${target.item.code}${state.position > 1 ? ` · ${formatTime(state.position)}` : ""}`;
      }
    } else {
      dom.body?.classList.remove("has-progress");
      if (dom.heroPrimary) {
        dom.heroPrimary.textContent = "Explorar as séries";
        dom.heroPrimary.href = "#series";
      }
      if (dom.heroProgress) dom.heroProgress.hidden = true;
    }
  }

  function stateLabel(item) {
    const state = storage.get(item.id);
    if (state.completed) return "Concluído";
    if (state.position > 1) return `Retomar em ${formatTime(state.position)}`;
    return "Novo";
  }

  function matchesFilter(item) {
    const state = storage.get(item.id);
    if (filterMode === "new" && (state.completed || state.position > 1)) return false;
    if (filterMode === "progress" && (state.completed || state.position <= 1)) return false;
    if (filterMode === "completed" && !state.completed) return false;
    if (searchQuery) {
      const haystack = normalize(`${item.code} ${item.title}`);
      if (!haystack.includes(searchQuery)) return false;
    }
    return true;
  }

  function audioSeriesMarkup(series) {
    const stats = storage.seriesStats(series);
    return `
      <div class="learning-toolbar">
        <div class="learning-progress-summary">
          <strong>${stats.completed} de ${stats.total} concluídos</strong>
          <span>${stats.percent}% da série</span>
          <div class="learning-progress-track" aria-label="Progresso da série: ${stats.percent}%"><span style="width:${stats.percent}%"></span></div>
        </div>
        <label class="episode-search"><span>Buscar episódio</span><input type="search" id="episodeSearch" placeholder="Título, tema ou número" autocomplete="off"></label>
      </div>
      <div class="filter-row" role="group" aria-label="Filtrar episódios">
        <button type="button" data-filter="all" aria-pressed="true" class="filter-chip is-active">Todos</button>
        <button type="button" data-filter="new" aria-pressed="false" class="filter-chip">Não iniciados</button>
        <button type="button" data-filter="progress" aria-pressed="false" class="filter-chip">Em andamento</button>
        <button type="button" data-filter="completed" aria-pressed="false" class="filter-chip">Concluídos</button>
      </div>
      <section class="active-player" id="activePlayer" aria-labelledby="activeEpisodeTitle">
        <div class="active-player-copy">
          <span class="section-kicker">Agora</span>
          <h3 id="activeEpisodeTitle">Selecione um episódio</h3>
          <p id="activeEpisodeDuration" class="episode-duration">Duração disponível após carregar os metadados.</p><p id="activeEpisodeStatus">Escolha um item abaixo para começar ou retomar.</p>
        </div>
        <div id="seriesPlayerMount"></div><label class="playback-speed">Velocidade <select id="speedSeries"><option value="0.75">0,75×</option><option value="1" selected>1×</option><option value="1.25">1,25×</option><option value="1.5">1,5×</option><option value="2">2×</option></select></label>
        <div class="player-actions"><button class="text-action" type="button" id="seekBack">Voltar 15 s</button><button class="text-action" type="button" id="seekForward">Avançar 15 s</button>
          <button id="resetActive" class="text-action" type="button" hidden>Reiniciar episódio</button>
          <button id="nextEpisode" class="btn secondary" type="button" hidden>Próximo episódio</button>
        </div>
      </section>
      <details class="learning-details" id="episodeDetails"><summary>Conteúdo e revisão</summary>
        <div id="episodeLearning" aria-label="Material complementar"></div>
      </details>
      <div class="episode-index-head"><strong>Episódios</strong><span id="episodeResultCount"></span></div>
      <div class="episode-index" id="episodeIndex"></div>
      <div class="series-end-action"><button class="btn ghost" type="button" data-close-series>Fechar esta série e voltar às trilhas</button></div>`;
  }

  function renderEpisodeRows(series) {
    const root = $("#episodeIndex", dom.list);
    const count = $("#episodeResultCount", dom.list);
    if (!root) return;
    root.innerHTML = "";
    const visible = series.items.filter(matchesFilter);
    if (count) count.textContent = `${visible.length} de ${series.items.length}`;
    visible.forEach((item, index) => {
      const state = storage.get(item.id);
      const originalIndex = series.items.findIndex(candidate => candidate.id === item.id);
      const row = document.createElement("article");
      row.className = `episode-row${activeItem?.id === item.id ? " is-active" : ""}${state.completed ? " is-complete" : ""}`;
      row.dataset.itemId = item.id;
      row.innerHTML = `
        <button class="episode-select" type="button" data-item-id="${item.id}">
          <span class="episode-number">${String(originalIndex + 1).padStart(2, "0")}</span>
          <span class="episode-row-copy"><strong>${item.code}: ${item.title}</strong><span>${stateLabel(item)}${durationFor(item.id,state) > 0 ? " · "+formatTime(durationFor(item.id,state)) : ""}</span></span>
          <span class="episode-row-action">${state.completed ? "Reouvir" : state.position > 1 ? "Continuar" : "Ouvir"}</span>
        </button>`;
      $("button", row)?.addEventListener("click", () => selectAudioItem(series, item, {updateHash:true, focusPlayer:true, play:true}));
      root.appendChild(row);
    });
    if (!visible.length) root.innerHTML = `<p class="empty-state">Nenhum episódio corresponde a este filtro.</p>`;
  }

  function updateAudioPlayerUi(series, item) {
    if (!item) return;
    const state = storage.get(item.id);
    const title = $("#activeEpisodeTitle", dom.list);
    const status = $("#activeEpisodeStatus", dom.list);
    const duration=$("#activeEpisodeDuration",dom.list); if(duration)duration.textContent=durationFor(item.id,state)>0?"Duração: "+formatTime(durationFor(item.id,state)):"Duração disponível após carregar os metadados.";
    const reset = $("#resetActive", dom.list);
    const next = $("#nextEpisode", dom.list);
    if (title) title.textContent = `${item.code}: ${item.title}`;
    if (status) status.textContent = state.completed ? "Concluído. Você pode reouvir ou seguir para o próximo episódio." : state.position > 1 ? `Progresso salvo em ${formatTime(state.position)}.` : "Pronto para ouvir.";
    if (reset) reset.hidden = !(state.completed || state.position > 1);
    const index = series.items.findIndex(candidate => candidate.id === item.id);
    if (next) {
      next.hidden = index >= series.items.length - 1;
      next.textContent = index < series.items.length - 1 ? `Próximo: ${series.items[index + 1].code}` : "";
    }
  }

  function ensurePlayer() {
    if (!playerController) playerController=window.GAV_createPlayer(storage);
    return playerController;
  }

  function selectAudioItem(series, item, options = {}) {
    activeItem=item;
    window.GAV_LEARNING?.render($("#episodeLearning",dom.list),item.id);
    const controller=ensurePlayer();
    controller.select({id:item.id,seriesId:series.id,url:item.url,play:options.play===true,onUpdate(event) {
      if(activeSeries!==series || activeItem?.id!==item.id) return;
      updateAudioPlayerUi(series,item);
      if(event==="error" || event==="play-rejected") {
        const status=$("#activeEpisodeStatus",dom.list);
        if(status) status.textContent="Não foi possível reproduzir; tente novamente.";
        return;
      }
      if(event!=="progress") {renderEpisodeRows(series);renderSeries();updateHero();}
      if(event==="play") announce("Reproduzindo "+item.code);
      if(event==="ended") announce(item.code+" concluído.");
    }});
    updateAudioPlayerUi(series,item);
    renderEpisodeRows(series); renderSeries(); updateHero();
    if(options.updateHash) history.replaceState(null,"","#serie-"+series.id+"/"+item.id);
    if(options.focusPlayer) scrollTo($("#activePlayer",dom.list),"center");
  }

  function bindAudioSeries(series) {
    filterMode = "all";
    searchQuery = "";
    const controller=ensurePlayer();
    controller.mount($("#seriesPlayerMount",dom.list),"seriesAudio","Player da série");
    $("#seekBack",dom.list)?.addEventListener("click",()=>{if(controller.seek(-15))announce("Retrocedeu 15 segundos.");});
    $("#seekForward",dom.list)?.addEventListener("click",()=>{if(controller.seek(15))announce("Avançou até 15 segundos.");});
    const speed=$("#speedSeries",dom.list); if(speed){speed.value=String(controller.rate);speed.addEventListener("change",e=>controller.speed(Number(e.target.value)));}
    const search = $("#episodeSearch", dom.list);
    search?.addEventListener("input", event => {
      searchQuery = normalize(event.target.value.trim());
      renderEpisodeRows(series);
    });
    $$('[data-filter]', dom.list).forEach(button => {
      button.addEventListener("click", () => {
        filterMode = button.dataset.filter || "all";
        $$('[data-filter]', dom.list).forEach(candidate => {candidate.classList.toggle("is-active", candidate === button); candidate.setAttribute("aria-pressed", String(candidate === button));});
        renderEpisodeRows(series);
      });
    });
    $("#resetActive", dom.list)?.addEventListener("click", () => {
      if (!activeItem) return;
      controller.reset();
      updateAudioPlayerUi(series, activeItem);
      renderEpisodeRows(series);
      renderSeries();
      updateHero();
      announce(`${activeItem.code} reiniciado.`);
    });
    $("#nextEpisode", dom.list)?.addEventListener("click", () => {
      if (!activeItem) return;
      const index = series.items.findIndex(item => item.id === activeItem.id);
      const next = series.items[index + 1];
      if (next) selectAudioItem(series, next, {updateHash:true, focusPlayer:true});
    });
    $("[data-close-series]", dom.list)?.addEventListener("click", closeSeries);
    renderEpisodeRows(series);
  }

  async function renderPspSeries(series, targetItemId = null, epoch) {
    if (!window.GAV_PSP?.render) {
      dom.list.innerHTML = `<p class="empty-state">A trilha de PSP não pôde ser carregada.</p>`;
      announce("Falha ao carregar a trilha de PSP.");
      return;
    }
    await window.GAV_PSP.render({
      series,
      root: dom.list,
      storage,
      controller:ensurePlayer(),
      targetItemId,
      isCurrent: () => epoch === navigationEpoch,
      onStateChange() { renderSeries(); updateHero(); },
      onNavigate(itemId) {
        storage.setLast(series.id, itemId);
        history.replaceState(null, "", `#serie-3/${itemId}`);
        updateHero();
      },
      onClose: closeSeries,
      announce
    });
  }

  async function openSeries(id, targetItemId = null, options = {}) {
    const series = seriesById[String(id)];
    if (!accessGranted || !series || series.status !== "available") return;
    const epoch = ++navigationEpoch;
    playerController?.clear();
    activeSeries = series;
    activeItem = null;
    dom.panel?.classList.add("is-open");
    if (dom.tip) dom.tip.hidden = true;
    if (dom.kicker) dom.kicker.textContent = `Série ${series.id} • ${series.items?.length || series.itemCount || 0} ${series.kind === "psp" ? "cards" : "episódios"}`;
    if (dom.title) dom.title.textContent = series.title;
    if (dom.desc) dom.desc.textContent = series.description;
    if (series.kind === "audio") {
      dom.list.innerHTML = audioSeriesMarkup(series);
      bindAudioSeries(series);
      const desired = targetItemId ? series.items.find(item => item.id === targetItemId) : null;
      const last = storage.getLast();
      const resume = last?.seriesId === series.id ? series.items.find(item => item.id === last.itemId) : null;
      selectAudioItem(series, desired || resume || series.items[0], {updateHash:options.updateHash !== false, focusPlayer:false});
    } else {
      dom.list.innerHTML = `<p class="loading-state">Carregando trilha…</p>`;
      try { await renderPspSeries(series, targetItemId, epoch); } catch { if(epoch===navigationEpoch) dom.list.textContent="Não foi possível carregar a trilha. Abra novamente para tentar."; }
      if (epoch !== navigationEpoch) return;
      if (!targetItemId && options.updateHash !== false) history.replaceState(null, "", `#serie-${series.id}`);
    }
    announce(`${series.title} aberta.`);
    if (options.scroll !== false) window.setTimeout(() => scrollTo(dom.panel), 40);
  }

  function closeSeries() {
    navigationEpoch++;
    playerController?.clear();
    activeItem = null;
    activeSeries = null;
    dom.panel?.classList.remove("is-open");
    if (dom.list) dom.list.innerHTML = "";
    updateHero();
    history.replaceState(null, "", `${location.pathname}${location.search}#series`);
    announce("Trilha fechada. Séries disponíveis.");
    window.setTimeout(() => scrollTo($("#series")), 20);
  }

  function parseHash() {
    let hash; try { hash = decodeURIComponent(location.hash.replace(/^#/, "")); } catch { return null; }
    const match = hash.match(/^serie-(\d)(?:\/([a-z0-9-]+))?$/i);
    if (!match) return null;
    return {seriesId:match[1], itemId:match[2] || null};
  }

  async function restoreFromHash() {
    const route = parseHash();
    if (!route) return false;
    await openSeries(route.seriesId, route.itemId, {updateHash:false, scroll:true});
    return true;
  }

  function bindGlobalSearch() {
    const input = $("#globalSearch");
    const results = $("#globalResults");
    if (!input || !results) return;
    fetch("psp-cards.json?v="+encodeURIComponent(manifest.release)).then(r => {if(!r.ok) throw Error(); return r.json();}).then(cards => {pspCatalog = Array.isArray(cards)?cards:[]; updateStudy(); render();}).catch(()=>{});
    function render() {
      const q = normalize(input.value.trim());
      results.replaceChildren();
      if (!q) return;
      const records = [...itemById.values(), ...pspCatalog.map((card,i)=>({series:seriesById["3"], item:{id:"psp-"+String(i+1).padStart(2,"0"),code:"PSP "+card.n,title:card.title,keywords:[card.phase,card.tag,card.objective].join(" ")}}))];
      const found = records.filter(({series,item}) => q.split(/\s+/).every(token=>normalize([series.shortTitle,item.code,item.title,item.keywords].join(" ")).includes(token)));
      const count = document.createElement("p");
      count.textContent = found.length + " resultado(s)" + (!pspCatalog.length ? " — PSP ainda não disponível na busca." : "");
      results.append(count);
      found.forEach(({series,item})=>{
        const link = document.createElement("a");
        link.className = "global-result";
        link.href = "#serie-"+series.id+"/"+item.id;
        link.textContent = item.code+" · "+item.title;
        results.append(link);
      });
    }
    input.addEventListener("input",render);
  }

  function bind() {
    bindGlobalSearch();
    $("#meu-estudo")?.addEventListener("click",event=>{
      const link=event.target.closest?.("a[href]");
      const route=link?.getAttribute("href")?.match(/^#serie-(\d)(?:\/([a-z0-9-]+))?$/i);
      if(!route)return;
      event.preventDefault();
      openSeries(route[1],route[2]||null,{updateHash:true,scroll:true});
    });
    dom.aboutToggle?.addEventListener("click", () => setAbout(!dom.aboutContent.classList.contains("is-open")));
    dom.aboutOpen?.addEventListener("click", () => { setAbout(true); scrollTo($("#sobre")); });
    dom.back?.addEventListener("click", closeSeries);
    dom.onboardStart?.addEventListener("click", () => { closeOnboard(); scrollTo($("#series")); });
    dom.onboardSkip?.addEventListener("click", closeOnboard);
    dom.heroPrimary?.addEventListener("click", event => {
      const route = dom.heroPrimary.getAttribute("href")?.match(/^#serie-(\d)(?:\/([a-z0-9-]+))?$/i);
      if (!route) return;
      event.preventDefault();
      openSeries(route[1], route[2] || null, {updateHash:true, scroll:true});
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && dom.onboarding?.classList.contains("is-open")) closeOnboard();
      trapOnboardFocus(event);
    });
    window.addEventListener("hashchange", () => {
      if (!accessGranted) return;
      const route = parseHash();
      if (route && (activeSeries?.id !== route.seriesId || (route.itemId && activeItem?.id !== route.itemId))) openSeries(route.seriesId, route.itemId, {updateHash:false, scroll:true});
    });
  }

  async function startExperience() {
    if (!experienceBound) {
      experienceBound = true;
      storage.migrateLegacy();
      bind();
    }
    renderSeries();
    updateHero();
    const routed = await restoreFromHash();
    if (!routed && accessGranted) {
      try { if (localStorage.getItem(LS.ONBOARD) !== "1") openOnboard(); } catch { openOnboard(); }
    }
  }

  function init() {
    // Follow the existing ATS/CATS access gate; no change to policy or credentials.
    // Fixtures that omit the gate are isolated browser tests only.
    const fixture = document.documentElement.dataset.syntheticSession === "true";
    const hasGate = !fixture;
    let previous = null;
    function syncAccess() {
      const gate = document.getElementById("catsAuthGate");
      const html = document.documentElement;
      const granted = !hasGate || (gate?.hidden === true && gate.dataset.gavBranded === "true" &&
        !html.classList.contains("gav-auth-pending") && !html.classList.contains("gav-auth-failed") &&
        !html.classList.contains("cats-auth-locked"));
      if (granted === previous) return;
      previous = granted;
      accessGranted = granted;
      for (const element of [$(".page"), $(".skip-link"), dom.onboarding]) {
        if (element) element.inert = !granted;
      }
      if (granted) {
        startExperience().catch(() => announce("Não foi possível inicializar a biblioteca. Atualize a página."));
      } else {
        navigationEpoch++;
        playerController?.clear();
        activeSeries = null;
        activeItem = null;
        dom.panel?.classList.remove("is-open");
        dom.list?.replaceChildren();
        dom.onboarding?.classList.remove("is-open");
        dom.onboarding?.setAttribute("aria-hidden", "true");
        document.documentElement.style.overflow = "";
      }
    }
    if (hasGate) {
      new MutationObserver(syncAccess).observe(document.documentElement, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ["hidden", "class", "data-gav-branded"]
      });
    }
    syncAccess();
  }

  window.GAV_APP = Object.freeze({openSeries, closeSeries, storage, manifest, studySnapshot});
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", init, {once:true}) : init();
})();
