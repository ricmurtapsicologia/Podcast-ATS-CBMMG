from __future__ import annotations

import json
import sys
import time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"


def auth_payload() -> str:
    now = int(time.time() * 1000)
    return json.dumps({
        "authenticated": True,
        "createdAt": now,
        "expiresAt": now + 8 * 60 * 60 * 1000,
        "version": 3,
    })


def authorize(page, url: str = BASE, onboard_done: bool = True) -> None:
    page.goto(url, wait_until="networkidle")
    page.wait_for_selector('#catsAuthGate[data-gav-branded="true"]')
    page.evaluate("payload => sessionStorage.setItem('gav_auth_v1', payload)", auth_payload())
    if onboard_done:
        page.evaluate("localStorage.setItem('gav:v4:onboard-done','1')")
    page.reload(wait_until="networkidle")
    page.wait_for_selector('#catsAuthGate[data-gav-branded="true"]', state="attached")
    assert page.locator("#catsAuthGate").is_hidden(), "gate deveria estar liberado com sessão GAV válida"
    page.wait_for_function("document.querySelectorAll('.series-card').length === 3 && !document.querySelector('.page').inert")


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)

    # 1) Gate próprio: bloqueado por padrão, branding da ampulheta, acesso seguro e sem assets visuais externos.
    context = browser.new_context(viewport={"width": 1365, "height": 900})
    page = context.new_page()
    errors: list[str] = []
    external_visual_requests: list[str] = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("request", lambda req: external_visual_requests.append(req.url) if ("pinimg.com" in req.url or "images.pexels.com" in req.url) else None)

    page.goto(BASE, wait_until="networkidle")
    page.wait_for_selector('#catsAuthGate[data-gav-branded="true"]')
    gate = page.locator("#catsAuthGate")
    assert gate.is_visible(), "acesso deve iniciar bloqueado"
    assert gate.get_attribute("data-gav-branded") == "true"
    assert "Girando a Ampulheta da Vida" in (gate.locator("#catsAuthTitle").text_content() or "")
    assert (gate.locator(".cats-auth-eyebrow").text_content() or "").strip() == "Acesso à biblioteca"
    assert gate.locator("#catsAuthSubmit").count() == 1, "botão Acessar deve permanecer disponível"
    assert (gate.locator("#catsAuthHelp").text_content() or "").strip() == "Matrícula BM/PM: 7 números. CPF cadastrado: 11 números. Use o botão Acessar ou Enter."
    semantic_gate_text = gate.text_content() or ""
    for forbidden in ("validado automaticamente", "O acesso ocorre automaticamente", "Atendimento a Tentativas de Suicídio"):
        assert forbidden not in semantic_gate_text
    hero_bg = page.locator("#catsAuthGate .cats-auth-hero").evaluate("el => getComputedStyle(el).backgroundImage")
    assert "access-v5-960.webp" in hero_bg, hero_bg
    assert page.locator(".page").evaluate("el => el.inert"), "biblioteca deve permanecer inerte antes do acesso"
    assert page.locator("#episodeList audio").count() == 0
    assert not external_visual_requests, external_visual_requests

    # Wait for the canonical shared policy once; credential tests are fake and only local.
    page.wait_for_function("""() => document.querySelector('script[src*="/Curso-ATS/access-2026.js"]')?.dataset.catsLoaded === "1" """, timeout=20000)
    assert page.locator('script[src*="/Curso-ATS/access-2026.js"]').count() == 1
    # Matrícula de 7 dígitos não pode autoenviar: evita validar prematuramente os sete primeiros dígitos de um CPF.
    auth_input = page.locator("#catsAuthInput")
    auth_input.fill("0000000")
    page.wait_for_timeout(700)
    assert not page.locator("#catsAuthMessage").evaluate("el => el.classList.contains('is-visible')")
    assert auth_input.input_value() == "0000000"

    # A matrícula continua funcional por ação explícita.
    # Observe submissions without inspecting or logging credentials.
    page.evaluate("""() => { window.__gavSubmitCount=0; document.querySelector('#catsAuthForm').addEventListener('submit',()=>window.__gavSubmitCount++); }""")
    gate.locator("#catsAuthSubmit").click()
    try:
        page.wait_for_function("() => document.querySelector('#catsAuthMessage')?.classList.contains('is-visible')", timeout=15000)
    except Exception:
        print("GATE_DIAGNOSTIC",page.evaluate("""() => ({
          delegatedFormSubmits:window.__gavSubmitCount,
          delegatedBridgeBound:!!document.querySelector('#catsAuthForm')?.__gavDelegatedSubmitBound,
          gateHidden:document.querySelector('#catsAuthGate')?.hidden,
          buttonDisabled:document.querySelector('#catsAuthSubmit')?.disabled,
          visibleMessage:document.querySelector('#catsAuthMessage')?.classList.contains('is-visible')
        })"""),"errors",errors)
        raise
    assert "Credencial não localizada" in page.locator("#catsAuthMessage").inner_text()
    auth_input.fill("")
    auth_input.fill("123")
    assert auth_input.input_value() == "123"
    gate.locator("#catsAuthSubmit").click()
    page.wait_for_function("() => document.querySelector('#catsAuthMessageText')?.textContent.includes('Formato inválido')", timeout=5000)
    page.evaluate("localStorage.removeItem('gav_login_attempts_v1')")
    auth_input.fill("")

    # CPF completo mantém o autoenvio somente após os 11 dígitos.
    auth_input.fill("00000000000")
    page.wait_for_function("() => document.querySelector('#catsAuthMessage')?.classList.contains('is-visible')", timeout=15000)
    assert "Credencial não localizada" in page.locator("#catsAuthMessage").inner_text()
    page.evaluate("localStorage.removeItem('gav_login_attempts_v1')")
    auth_input.fill("")

    # 2) Isolamento: uma sessão física do Curso ATS não libera o podcast.
    ats_context = browser.new_context(viewport={"width": 1100, "height": 760})
    payload = auth_payload().replace("\\", "\\\\").replace("'", "\\'")
    ats_context.add_init_script(f"sessionStorage.setItem('curso_ats_auth_v3','{payload}')")
    ats_page = ats_context.new_page()
    ats_page.goto(BASE, wait_until="networkidle")
    ats_page.wait_for_selector('#catsAuthGate[data-gav-branded="true"]')
    assert ats_page.locator("#catsAuthGate").is_visible(), "sessão do Curso ATS não pode liberar o podcast"
    ats_context.close()

    # 3) Sessão própria libera apenas a experiência GAV.
    authorize(page)

    # Home/branding/CTA: três séries, assets locais e ação pedagógica primária.
    assert page.locator(".series-card").count() == 3
    assert page.locator("#heroPrimary").inner_text().strip() == "Explorar as séries"
    image_sources = page.locator(".series-card img").evaluate_all("els => els.map(el => el.getAttribute('src'))")
    assert image_sources == ["assets/img/anime-v51/series-1.webp", "assets/img/anime-v51/series-2.webp", "assets/img/anime-v51/series-3.webp"], image_sources

    # Série 1: lista compacta, player único, sem download/compartilhamento direto, busca e progresso por ID estável.
    page.locator('button[data-series-id="1"]').click()
    assert page.locator("#episodeIndex .episode-row").count() == 21
    assert page.locator("#episodeList audio").count() == 1
    assert page.locator("#activeEpisodeTitle").inner_text().startswith("A1 001")
    assert page.locator("#downloadActive").count() == 0

    search = page.locator("#episodeSearch")
    search.fill("Poder de Ouvir")
    assert page.locator("#episodeIndex .episode-row").count() == 1
    assert "A1 005" in page.locator("#episodeIndex .episode-row").inner_text()
    search.fill("")
    assert page.locator("#episodeIndex .episode-row").count() == 21

    page.locator('button.episode-select[data-item-id="a1-005"]').click()
    audio = page.locator("#seriesAudio")
    controls_list = audio.get_attribute("controlsList") or ""
    assert "nodownload" in controls_list and "noremoteplayback" in controls_list, controls_list
    assert audio.evaluate("el => el.disableRemotePlayback === true")
    audio.evaluate("el => new Promise((resolve, reject) => { if (el.readyState >= 1) return resolve(); const t=setTimeout(()=>reject(new Error('metadata timeout')),15000); el.addEventListener('loadedmetadata',()=>{clearTimeout(t);resolve();},{once:true}); el.load(); })")
    duration = audio.evaluate("el => el.duration")
    assert duration and duration > 0
    audio.evaluate("el => { el.currentTime = Math.min(2, Math.max(1, el.duration / 8)); }")
    audio.evaluate("el => el.play()")
    page.wait_for_timeout(450)
    audio.evaluate("el => el.pause()")
    state = json.loads(page.evaluate("localStorage.getItem('gav:v4:item:a1-005')"))
    assert state["position"] > 0, state
    assert state["completed"] is False
    assert "a1-005" in page.evaluate("localStorage.getItem('gav:v4:last-item')")

    # Exercise the real, uninterrupted end of this canonical episode at a supported rate.
    # A seek to the last audio frame can race Chromium's asynchronous seek/decode.
    audio.evaluate("""async el => {
      el.pause();
      if (el.currentTime !== 0) await new Promise((resolve,reject) => {
        const t=setTimeout(()=>reject(new Error('seek to start timeout')),10000);
        el.addEventListener('seeked',()=>{clearTimeout(t);resolve();},{once:true});
        el.currentTime=0;
      });
    }""")
    page.locator("#speedSeries").select_option("2")
    try:
        audio.evaluate("""el => new Promise((resolve,reject)=>{
          const t=setTimeout(()=>reject(new Error('natural media end timeout')),45000);
          el.addEventListener('ended',()=>{clearTimeout(t);resolve();},{once:true});
          el.play().catch(reject);
        })""")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('gav:v4:item:a1-005') || '{}').completed === true", timeout=5000)
    except Exception:
        print("PLAYER_DIAGNOSTIC",audio.evaluate("el=>({ended:el.ended,paused:el.paused,seeking:el.seeking,time:el.currentTime,duration:el.duration,readyState:el.readyState,rate:el.playbackRate})"))
        raise
    state = json.loads(page.evaluate("localStorage.getItem('gav:v4:item:a1-005')"))
    assert state["completed"] is True, state
    page.locator('[data-filter="completed"]').click()
    assert page.locator("#episodeIndex .episode-row").count() >= 1
    assert "A1 005" in page.locator("#episodeIndex").inner_text()

    # Deep link preservado sob autenticação própria.
    deep = context.new_page()
    authorize(deep, BASE + "#serie-1/a1-007")
    assert deep.locator("#libraryPanel").is_visible()
    assert deep.locator("#episodeList audio").count() == 1
    assert deep.locator("#activeEpisodeTitle").inner_text().startswith("A1 007")
    assert deep.evaluate("localStorage.getItem('gav:v4:item:a1-005')") is not None

    # Série 3: 10 cards, player único, proteção de mídia e conteúdo preservado.
    deep.locator("#backToSeries").click()
    deep.locator('button[data-series-id="3"]').click()
    deep.wait_for_selector("#pspGrid .psp-card")
    assert deep.locator("#pspGrid .psp-card").count() == 10
    assert deep.locator("#episodeList audio").count() == 1
    visible_text = deep.locator("#episodeList").inner_text()
    for forbidden in ("N2", "N3", "Em construção"):
        assert forbidden not in visible_text, (forbidden, visible_text[:500])
    deep.locator("#pspGrid .psp-card").nth(0).locator(".psp-card-toggle").click()
    assert deep.locator("#pspGrid .psp-card").nth(0).locator(".psp-card-details").is_visible()
    deep.locator("#pspGrid .psp-card").nth(0).locator(".psp-listen").click()
    psp_audio = deep.locator("#pspSharedAudio")
    psp_controls_list = psp_audio.get_attribute("controlsList") or ""
    assert "nodownload" in psp_controls_list and "noremoteplayback" in psp_controls_list, psp_controls_list
    assert psp_audio.evaluate("el => el.disableRemotePlayback === true")
    psp_audio.evaluate("el => new Promise((resolve, reject) => { if (el.readyState >= 1) return resolve(); const t=setTimeout(()=>reject(new Error('psp metadata timeout')),15000); el.addEventListener('loadedmetadata',()=>{clearTimeout(t);resolve();},{once:true}); el.load(); })")
    assert psp_audio.evaluate("el => el.duration") > 0

    psp_deep = context.new_page()
    authorize(psp_deep, BASE + "#serie-3/psp-03")
    psp_deep.wait_for_selector('[data-psp-id="psp-03"].is-open')
    assert psp_deep.locator('[data-psp-id="psp-03"] .psp-card-details').is_visible()
    assert psp_deep.locator("#episodeList audio").count() == 1

    # Check metadata for every canonical file through the actual UI/player.
    catalog = deep.evaluate("""() => GAV_APP.manifest.series.flatMap(s => s.kind === 'psp'
      ? Array.from({length:s.itemCount},(_,i)=>({series:s.id,id:'psp-'+String(i+1).padStart(2,'0')}))
      : s.items.map(item=>({series:s.id,id:item.id})))""")
    assert len(catalog) == 45
    for item in catalog:
        deep.evaluate("item => GAV_APP.openSeries(item.series,item.id,{scroll:false})", item)
        deep.wait_for_selector("#episodeList audio", state="attached")
        result = deep.locator("#episodeList audio").evaluate("""el => new Promise((resolve,reject)=>{
          const finish=()=>resolve({duration:el.duration,url:el.currentSrc});
          if(el.readyState>=1) return finish();
          const t=setTimeout(()=>reject(new Error('metadata timeout '+el.src)),15000);
          el.addEventListener('loadedmetadata',()=>{clearTimeout(t);finish();},{once:true});
          el.addEventListener('error',()=>{clearTimeout(t);reject(new Error('media error '+el.src));},{once:true});
        })""")
        assert result["duration"] > 0 and item["id"]+"-n3.mp3" in result["url"], (item, result)
        assert deep.locator("#episodeList audio").count() == 1
    print("PASS: real media metadata 45/45 through unified player.")
    # Logout must stop/unmount playback and prevent re-entry until the next valid gate session.
    deep.locator("#catsAuthLogout").click()
    deep.wait_for_function("document.querySelector('#catsAuthGate')?.hidden === false && document.querySelector('.page').inert")
    assert deep.locator("#episodeList audio").count() == 0
    deep.evaluate("GAV_APP.openSeries('1')")
    assert deep.locator("#episodeList audio").count() == 0

    # Onboarding continua funcional após autenticação.
    fresh_context = browser.new_context(viewport={"width": 1000, "height": 760})
    fresh = fresh_context.new_page()
    authorize(fresh, onboard_done=False)
    assert fresh.locator("#onboarding").get_attribute("aria-hidden") == "false"
    fresh.locator("#onboardStart").focus()
    fresh.keyboard.press("Shift+Tab")
    assert fresh.evaluate("document.activeElement.id") == "onboardSkip"
    fresh.keyboard.press("Tab")
    assert fresh.evaluate("document.activeElement.id") == "onboardStart"
    fresh.keyboard.press("Escape")
    assert fresh.locator("#onboarding").get_attribute("aria-hidden") == "true"
    assert fresh.evaluate("localStorage.getItem('gav:v4:onboard-done')") == "1"
    fresh_context.close()

    # Mobile + reduced motion.
    reduced_context = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    reduced = reduced_context.new_page()
    authorize(reduced)
    assert reduced.evaluate("getComputedStyle(document.documentElement).scrollBehavior") == "auto"
    reduced.locator('button[data-series-id="1"]').click()
    assert reduced.locator("#episodeList audio").count() == 1
    assert reduced.locator("#episodeIndex .episode-row").count() == 21
    assert "nodownload" in (reduced.locator("#seriesAudio").get_attribute("controlsList") or "")
    reduced_context.close()

    # Compact v5.1 artwork: actual images, responsive cards, and expanded PSP.
    art_context = browser.new_context(viewport={"width": 1365, "height": 900})
    art_page = art_context.new_page()
    authorize(art_page)
    art_page.locator("button[data-series-id='3']").click()
    art_page.wait_for_selector("#pspGrid .psp-card")
    assert art_page.locator(".series-card img").count() == 3
    assert art_page.locator("#pspGrid .psp-card img").count() == 10
    art_page.evaluate("""() => document.querySelectorAll('.series-card img,.psp-card img').forEach(img => img.loading='eager')""")
    art_page.wait_for_function("""() => [...document.querySelectorAll('.series-card img,.psp-card img')].every(img => img.complete && img.naturalWidth>0 && img.currentSrc.includes('/anime-v51/'))""", timeout=20000)
    for width in (320, 360, 390, 768, 1024, 1365, 1920):
        art_page.set_viewport_size({"width": width, "height": 900})
        art_page.wait_for_timeout(100)
        sizes = art_page.evaluate("""() => {
          const arts = [...document.querySelectorAll('.series-card .series-media,.psp-card .psp-media')];
          const cards = [...document.querySelectorAll('.series-card,.psp-card')];
          return {
            images: arts.length,
            maxWidth: Math.max(...arts.map(e => e.getBoundingClientRect().width)),
            overflow: cards.filter(e => e.scrollWidth > e.clientWidth+1).length,
            seriesCols: getComputedStyle(document.querySelector('.series-grid')).gridTemplateColumns.split(' ').length,
            pspCols: getComputedStyle(document.querySelector('.psp-grid')).gridTemplateColumns.split(' ').length
          };
        }""")
        expected_cols = 1 if width < 700 else 2 if width < 1040 else 3
        assert sizes["images"] == 13 and sizes["overflow"] == 0, (width, sizes)
        assert 70 <= sizes["maxWidth"] <= 120, (width, sizes)
        assert sizes["seriesCols"] == expected_cols and sizes["pspCols"] == expected_cols, (width, sizes)
        art_page.locator("#pspGrid .psp-card-toggle").first.click()
        assert art_page.locator("#pspGrid .psp-card-details").first.is_visible()
        expanded = art_page.locator("#pspGrid .psp-card .psp-media").first.bounding_box()
        assert expanded and expanded["width"] <= 191 and expanded["height"] <= 120, (width, expanded)
        art_page.locator("#pspGrid .psp-card-toggle").first.click()
    art_context.close()
    print("PASS: v5.1 — 13 ilustrações locais carregadas; 7 larguras, 320–1920 px; cards PSP expandidos; miniaturas compactas.")

    assert not errors, errors
    browser.close()

print("PASS: GAV — gate responsivo com acesso explícito em 7 dígitos e autoenvio só em CPF completo, frontend limpo, proteção de áudio, sessão isolada, players, progresso, deep links, PSP, onboarding e mobile.")
