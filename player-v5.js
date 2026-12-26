(() => {
  "use strict";
  window.GAV_createPlayer = function(storage) {
    const media = document.createElement("audio");
    media.controls = true;
    media.preload = "none";
    media.setAttribute("controlsList", "nodownload noremoteplayback");
    media.setAttribute("disableRemotePlayback", "");
    media.setAttribute("draggable", "false");
    try { media.disableRemotePlayback = true; } catch {}
    let current = null, ready = false, tick = 0, rate = 1, played = false;
    const matches = () => current && media.isConnected && media.src === current.url && (!media.currentSrc || media.currentSrc === current.url);
    const notify = event => { if (matches()) current.onUpdate?.(event); };
    const save = () => {
      if (!matches() || !ready || !played || media.ended || !Number.isFinite(media.currentTime)) return;
      storage.set(current.id, {position:media.currentTime, lastPlayedAt:new Date().toISOString()});
    };
    window.addEventListener?.("pagehide", save);
    document.addEventListener?.("visibilitychange", () => { if (document.hidden) save(); });
    media.addEventListener("seeked", () => { if (matches() && ready) { save(); notify("seek"); } });
    media.addEventListener("loadedmetadata", () => {
      if (!matches()) return;
      ready = true;
      if (Number.isFinite(media.duration) && media.duration > 0) storage.set(current.id,{duration:media.duration});
      const saved = storage.get(current.id).position;
      if (saved > 1 && saved < media.duration - 2) media.currentTime = saved;
      media.playbackRate = rate;
      notify("metadata");
    });
    media.addEventListener("play", () => {
      if (!matches() || media.paused) return;
      played=true;
      storage.set(current.id, {lastPlayedAt:new Date().toISOString()});
      storage.setLast(current.seriesId, current.id);
      notify("play");
    });
    media.addEventListener("timeupdate", () => {
      if (!matches() || !ready || media.paused || Date.now()-tick < 1400) return;
      tick = Date.now(); save(); notify("progress");
    });
    media.addEventListener("pause", () => {
      if (!matches() || !ready || !media.paused || media.ended) return;
      save(); notify("pause");
    });
    media.addEventListener("ended", () => {
      if (!matches() || !ready || !media.ended) return;
      storage.set(current.id, {position:0, completed:true, lastPlayedAt:new Date().toISOString()});
      notify("ended");
    });
    media.addEventListener("error", () => { if(matches() && media.error) notify("error"); });
    function clear() {
      save();
      current = null; ready = false; tick = 0; played=false;
      media.pause(); media.removeAttribute("src"); media.load();
      media.remove();
    }
    function mount(host, id, label) {
      if (!host) throw Error("Player host ausente");
      media.id = id; media.setAttribute("aria-label", label);
      host.replaceChildren(media);
      return media;
    }
    function start() {
      const item=current;
      media.play().catch(()=>{if(current===item)notify("play-rejected");});
    }
    function select({id,seriesId,url,onUpdate,play=false}) {
      const absolute = new URL(url,document.baseURI).href;
      if(current?.id===id && current.url===absolute && !media.error) {
        current.onUpdate=onUpdate;
        if(play) start();
        return;
      }
      save(); current=null; ready=false; tick=0; played=false;
      media.pause();
      current={id,seriesId,url:absolute,onUpdate};
      media.src=absolute; media.preload="metadata"; media.load(); media.playbackRate=rate;
      storage.setLast(seriesId,id);
      notify("select");
      if(play) start();
    }
    function reset() {
      if (!current) return;
      media.pause();
      if (ready) media.currentTime=0;
      storage.set(current.id,{position:0});
      notify("reset");
    }
    function seek(delta) {
      if(!current || !ready || !Number.isFinite(media.duration) || !Number.isFinite(delta)) return false;
      const limit=Math.max(0,media.duration-.25);
      media.currentTime=Math.min(limit,Math.max(0,media.currentTime+delta));
      if(played) save();
      notify("seek"); return true;
    }
    function speed(value) {
      if (![.75,1,1.25,1.5,2].includes(value)) return;
      rate=value; media.playbackRate=value;
    }
    return Object.freeze({mount, select, clear, reset, seek, speed, get rate(){return rate;}, get media(){return media;}});
  };
})();
