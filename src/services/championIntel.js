/**
 * Champion intel: a playbook for the champion you play, and a scouting card for every other champion in the game.
 *
 * Nothing ships with the app. The first time Rift SensAI meets a champion it asks the AI (web-search grounded)
 * once, saves the result on this PC, and reuses it until the next patch. So it knows more champions the more you play.
 *
 *  - Playbook (yours, per champion + role): identity, power spikes, combo, laning rules, roaming, teamfights,
 *    common mistakes, and one measurable goal for the game.
 *  - Scouting card (the other 9, per champion): identity, strengths, weaknesses, spikes, the ability to respect,
 *    how to beat them, and how to play with them. Perspective (enemy or ally) is chosen when it is used.
 *
 * Pure logic only (no Electron, no network): used by main.js (require) and by the overlay bar (window.ChampionIntel).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.ChampionIntel = factory()
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE_VERSION = 1
  const MAX_CARDS_PER_CALL = 5
  const GOAL_KINDS = ['roam_after_6', 'safe_early', 'cs_at_10', 'vision']
  const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY', 'ARAM', 'ANY']
  const ROLE_WORD = { TOP: 'top lane', JUNGLE: 'jungle', MIDDLE: 'mid lane', BOTTOM: 'bot lane (ADC)', UTILITY: 'support', ARAM: 'ARAM', ANY: 'any role' }

  /** "Kai'Sa" / "kaisa" / "Nunu & Willump" -> "kaisa" / "nunuwillump": the key for everything. */
  const norm = (name) => String(name || '').toLowerCase().replace(/[^a-z]/g, '')
  /** "16.24.1" -> "16.24". */
  const patchOf = (version) => {
    const m = String(version || '').match(/^(\d+)\.(\d+)/)
    return m ? `${m[1]}.${m[2]}` : null
  }
  const roleOf = (r) => {
    const u = String(r || '').toUpperCase()
    return ROLES.includes(u) ? u : 'ANY'
  }
  const playbookKey = (champ, role) => `${norm(champ)}|${roleOf(role)}`

  function emptyStore() {
    return { version: STORE_VERSION, playbooks: {}, cards: {} }
  }

  /** Loaded JSON is untrusted (older versions, hand edits): keep only well-formed entries. */
  function sanitizeStore(raw) {
    const s = emptyStore()
    if (!raw || typeof raw !== 'object') return s
    for (const [k, v] of Object.entries(raw.playbooks || {})) {
      const p = cleanPlaybook(v)
      if (p && typeof v.patch === 'string') s.playbooks[k] = { ...p, patch: v.patch, savedAt: v.savedAt || null }
    }
    for (const [k, v] of Object.entries(raw.cards || {})) {
      const c = cleanCard(v)
      if (c && typeof v.patch === 'string') s.cards[k] = { ...c, patch: v.patch, savedAt: v.savedAt || null }
    }
    return s
  }

  // ── Cleaning AI output ─────────────────────────────────────────────────────
  const clip = (s, n = 170) => {
    if (typeof s !== 'string') return ''
    const t = s.replace(/\*\*?|__|`|#+\s/g, '').replace(/\s+/g, ' ').trim()
    return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t
  }
  const list = (a, max = 3, n = 150) => (Array.isArray(a) ? a.map((x) => clip(x, n)).filter(Boolean).slice(0, max) : [])

  function cleanSpikes(a) {
    if (!Array.isArray(a)) return []
    const out = []
    for (const s of a) {
      if (!s || typeof s !== 'object') continue
      const note = clip(s.note, 140)
      if (!note) continue
      const level = Number.isInteger(s.level) && s.level >= 2 && s.level <= 18 ? s.level : null
      const item = Number.isInteger(s.item) && s.item >= 1 && s.item <= 3 ? s.item : null
      if (level === null && item === null) continue
      out.push({ level, item, note })
    }
    return out.slice(0, 4)
  }

  function cleanGoal(g) {
    if (!g || typeof g !== 'object' || !GOAL_KINDS.includes(g.kind)) return null
    const text = clip(g.text, 110)
    if (!text) return null
    const target = Number.isFinite(g.target) ? g.target : null
    return { kind: g.kind, target, text }
  }

  function cleanPlaybook(p) {
    if (!p || typeof p !== 'object') return null
    const out = {
      champion: clip(p.champion, 40),
      role: roleOf(p.role),
      identity: clip(p.identity),
      spikes: cleanSpikes(p.spikes),
      combo: clip(p.combo),
      laning: list(p.laning),
      roaming: clip(p.roaming),
      teamfight: clip(p.teamfight),
      mistakes: list(p.mistakes),
      goal: cleanGoal(p.goal),
    }
    return out.champion && out.identity ? out : null
  }

  function cleanCard(c) {
    if (!c || typeof c !== 'object') return null
    const out = {
      champion: clip(c.champion, 40),
      identity: clip(c.identity, 140),
      strengths: list(c.strengths, 2, 110),
      weaknesses: list(c.weaknesses, 2, 110),
      spikes: cleanSpikes(c.spikes),
      respect: clip(c.respect, 140),
      beat: clip(c.beat, 150),
      withTip: clip(c.withTip, 150),
    }
    return out.champion && out.identity ? out : null
  }

  // ── What is missing ────────────────────────────────────────────────────────
  const fresh = (entry, patch) => !!entry && (!patch || entry.patch === patch)

  /**
   * Which playbook and cards need asking for. `others` = the other champions in the game (allies and enemies).
   * Stale entries (older patch) count as missing; they are still used until the new ones arrive.
   */
  function findMissing(store, { me, role, others = [] }, patch) {
    const needPlaybook = !!me && !fresh(store.playbooks[playbookKey(me, role)], patch)
    const seen = new Set([norm(me)])
    const cards = []
    for (const name of others) {
      const k = norm(name)
      if (!k || seen.has(k)) continue
      seen.add(k)
      if (!fresh(store.cards[k], patch)) cards.push(name)
    }
    return { playbook: needPlaybook ? { champion: me, role: roleOf(role) } : null, cards }
  }

  /** Split the missing work into AI calls of at most MAX_CARDS_PER_CALL cards; the playbook rides in the first. */
  function planCalls(missing) {
    const calls = []
    const cards = [...missing.cards]
    if (!missing.playbook && !cards.length) return calls
    calls.push({ playbook: missing.playbook, cards: cards.splice(0, missing.playbook ? MAX_CARDS_PER_CALL - 1 : MAX_CARDS_PER_CALL) })
    while (cards.length) calls.push({ playbook: null, cards: cards.splice(0, MAX_CARDS_PER_CALL) })
    return calls
  }

  // ── Asking the AI ──────────────────────────────────────────────────────────
  const SYSTEM_PROMPT = [
    'You are a League of Legends coach with live web search. Research the champions given on the CURRENT patch',
    '(abilities, power spikes, how they are played and countered right now) and reply with ONLY one JSON object, no markdown.',
    'Write for a player in the middle of a game: short, concrete, plain words. Name abilities by key and name, like "E (Unraveled Earth)".',
    'Never invent abilities; if a champion was reworked recently, use the new kit. Every text field is at most 20 words.',
  ].join(' ')

  function buildRequest({ playbook, cards }, patch) {
    const parts = []
    if (playbook) {
      parts.push(
        `PLAYBOOK for ${playbook.champion} played in ${ROLE_WORD[playbook.role]} (the player's own champion):`,
        '"playbook": { "champion", "role", "identity": what this champion does in one sentence,',
        '"spikes": up to 4 of { "level": 2-18 or null, "item": 1-3 (1 = first completed legendary item) or null, "note": what becomes possible },',
        '"combo": the main ability combo and when to use it, "laning": 2-3 rules for lane (or early jungle clears for junglers),',
        '"roaming": when and how to move around the map, "teamfight": the job in fights, "mistakes": 2-3 common mistakes on this champion,',
        `"goal": one measurable goal for this game: { "kind": one of ${GOAL_KINDS.join(' | ')}, "target": number or null, "text": the goal in under 12 words } }.`,
        'Goal kinds: roam_after_6 = take part in a kill outside your own lane within 3 minutes of reaching level 6; safe_early = at most 1 death before 10:00;',
        'cs_at_10 = at least "target" CS at 10:00; vision = vision score of at least "target" per minute. Pick the one this champion most needs.',
      )
    }
    if (cards.length) {
      parts.push(
        `SCOUTING CARDS for: ${cards.join(', ')}.`,
        '"cards": { "<champion name exactly as given>": { "champion", "identity": one sentence,',
        '"strengths": 2 short items, "weaknesses": 2 short items, "spikes": up to 3 of { "level", "item", "note" } as above,',
        '"respect": the one ability or moment an enemy must respect, "beat": how to play against them,',
        '"withTip": how a teammate plays with them } }.',
      )
    }
    parts.push(`Current patch: ${patch || 'latest'}. Reply with one JSON object holding ${[playbook && '"playbook"', cards.length && '"cards"'].filter(Boolean).join(' and ')}.`)
    const maxTokens = (playbook ? 420 : 0) + cards.length * 170 + 60
    return { systemText: SYSTEM_PROMPT, userText: parts.join('\n'), maxTokens }
  }

  /** Pull the JSON object out of an AI reply (tolerates code fences, prose around it, trailing commas). */
  function extractJSON(text) {
    if (typeof text !== 'string') return null
    const start = text.indexOf('{'), end = text.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    const body = text.slice(start, end + 1)
    try { return JSON.parse(body) } catch {}
    try { return JSON.parse(body.replace(/,\s*([}\]])/g, '$1')) } catch {}
    return null
  }

  /**
   * Merge one AI reply into the store. Returns { store, added: { playbook: bool, cards: [names] } }.
   * Card keys are matched by normalized name, so "Kai'Sa" and "Kaisa" land in the same place.
   */
  function mergeReply(store, call, replyText, patch, now = new Date().toISOString()) {
    const parsed = extractJSON(replyText)
    const next = { ...store, playbooks: { ...store.playbooks }, cards: { ...store.cards } }
    const added = { playbook: false, cards: [] }
    if (!parsed) return { store: next, added }
    if (call.playbook && parsed.playbook) {
      const p = cleanPlaybook({ ...parsed.playbook, champion: parsed.playbook.champion || call.playbook.champion, role: call.playbook.role })
      if (p) {
        next.playbooks[playbookKey(call.playbook.champion, call.playbook.role)] = { ...p, champion: call.playbook.champion, patch, savedAt: now }
        added.playbook = true
      }
    }
    const wanted = new Map(call.cards.map((n) => [norm(n), n]))
    for (const [name, raw] of Object.entries(parsed.cards || {})) {
      const k = norm(name)
      if (!wanted.has(k)) continue
      const c = cleanCard({ ...raw, champion: wanted.get(k) })
      if (c) {
        next.cards[k] = { ...c, patch, savedAt: now }
        added.cards.push(wanted.get(k))
      }
    }
    return { store: next, added }
  }

  // ── Using it ───────────────────────────────────────────────────────────────
  function getPlaybook(store, champ, role) {
    return store.playbooks[playbookKey(champ, role)] || store.playbooks[playbookKey(champ, 'ANY')] || null
  }
  const getCard = (store, champ) => store.cards[norm(champ)] || null

  const spikeLabel = (s) => (s.level ? `L${s.level}` : `item ${s.item}`)

  /** Compact text for the AI coaching prompts. `full` adds the parts only the game-start plan needs. */
  function formatForPrompt(store, { me, role, allies = [], enemies = [] }, { full = false } = {}) {
    const out = []
    const p = me ? getPlaybook(store, me, role) : null
    if (p) {
      const bits = [
        `${p.identity}`,
        p.spikes.length ? `Spikes: ${p.spikes.map((s) => `${spikeLabel(s)} ${s.note}`).join('; ')}` : '',
        p.combo ? `Combo: ${p.combo}` : '',
        p.laning.length ? `Laning: ${p.laning.join('; ')}` : '',
        p.roaming ? `Roaming: ${p.roaming}` : '',
        p.teamfight ? `Teamfights: ${p.teamfight}` : '',
        p.mistakes.length ? `Avoid: ${p.mistakes.join('; ')}` : '',
        p.goal ? `Goal this game: ${p.goal.text}` : '',
      ].filter(Boolean)
      out.push(`MY CHAMPION PLAYBOOK (${p.champion}, ${ROLE_WORD[p.role] || p.role}): ${bits.join(' | ')}`)
    }
    const enemyCards = enemies.map((n) => getCard(store, n)).filter(Boolean)
    if (enemyCards.length) {
      out.push('ENEMY SCOUTING: ' + enemyCards.map((c) => {
        const spikes = c.spikes.length ? ` Spikes ${c.spikes.map(spikeLabel).join('/')}.` : ''
        const sw = full ? ` Strong: ${c.strengths.join(', ')}. Weak: ${c.weaknesses.join(', ')}.` : ''
        return `${c.champion}: respect ${c.respect || '?'}; beat by ${c.beat || '?'}.${spikes}${sw}`
      }).join(' | '))
    }
    const allyCards = allies.filter((n) => norm(n) !== norm(me)).map((n) => getCard(store, n)).filter(Boolean)
    if (allyCards.length) {
      out.push('ALLY NOTES: ' + allyCards.map((c) => `${c.champion}: ${c.withTip || c.identity}`).join(' | '))
    }
    return out.join('\n')
  }

  /**
   * Champion moments, from one poll to the next. Pure: give it the previous and current snapshot,
   * get back the alerts that just became true. The caller dedupes with `key`.
   *
   * snapshot = { myLevel, myBigItems, players: { [championName]: { level, bigItems, team: 'ally'|'enemy', lane: bool, jungle: bool, partner: bool } } }
   */
  function detectMoments(store, ctx, prev, curr) {
    const out = []
    if (!prev || !curr) return out
    const p = ctx.me ? getPlaybook(store, ctx.me, ctx.role) : null
    if (p) {
      for (const s of p.spikes) {
        if (s.level && prev.myLevel < s.level && curr.myLevel >= s.level) {
          out.push({ key: `me-L${s.level}`, kind: 'my-spike', pri: s.level === 6 ? 'urgent' : 'warning', msg: `📘 Level ${s.level}: ${s.note}` })
        }
        if (s.item && prev.myBigItems < s.item && curr.myBigItems >= s.item) {
          out.push({ key: `me-item${s.item}`, kind: 'my-spike', pri: 'warning', msg: `📘 Item ${s.item} done: ${s.note}` })
        }
      }
    }
    for (const [name, now] of Object.entries(curr.players || {})) {
      const before = prev.players?.[name]
      if (!before) continue
      const c = getCard(store, name)
      if (!c) continue
      if (now.team === 'enemy' && (now.lane || now.jungle)) {
        for (const s of c.spikes) {
          if (s.level && before.level < s.level && now.level >= s.level) {
            out.push({ key: `${norm(name)}-L${s.level}`, kind: 'enemy-spike', pri: 'warning', msg: `⚠ Enemy ${c.champion} hit ${s.level}: ${s.note}` })
          }
          if (s.item && before.bigItems < s.item && now.bigItems >= s.item) {
            out.push({ key: `${norm(name)}-item${s.item}`, kind: 'enemy-spike', pri: 'warning', msg: `⚠ Enemy ${c.champion} finished item ${s.item}: ${s.note}` })
          }
        }
      }
      if (now.team === 'ally' && (now.jungle || now.partner) && before.level < 6 && now.level >= 6 && c.withTip) {
        out.push({ key: `${norm(name)}-ally6`, kind: 'ally-combo', pri: 'normal', msg: `🤝 ${c.champion} has their ultimate: ${c.withTip}` })
      }
    }
    return out
  }

  /**
   * Did the player reach the playbook goal? facts = { gameTime, deaths: [{time}], csAt10, visionScore,
   * level6At, takedowns: [{ time, lane: bool }] } (lane = the victim was the player's own lane opponent).
   * Returns { met: true|false|null, detail } (null = the game was too short or the data is missing).
   */
  function evaluateGoal(goal, facts) {
    if (!goal || !facts) return { met: null, detail: '' }
    const mins = (facts.gameTime || 0) / 60
    switch (goal.kind) {
      case 'safe_early': {
        if (mins < 10) return { met: null, detail: 'game ended before 10:00' }
        const n = (facts.deaths || []).filter((d) => d.time < 600).length
        return { met: n <= 1, detail: `${n} death${n === 1 ? '' : 's'} before 10:00` }
      }
      case 'cs_at_10': {
        if (!Number.isFinite(facts.csAt10)) return { met: null, detail: 'no CS reading at 10:00' }
        const target = Number.isFinite(goal.target) ? goal.target : 70
        return { met: facts.csAt10 >= target, detail: `${facts.csAt10} CS at 10:00 (goal ${target})` }
      }
      case 'vision': {
        if (!Number.isFinite(facts.visionScore) || mins < 5) return { met: null, detail: 'no vision score' }
        const target = Number.isFinite(goal.target) ? goal.target : 1
        const per = facts.visionScore / mins
        return { met: per >= target, detail: `${per.toFixed(2)} vision per minute (goal ${target})` }
      }
      case 'roam_after_6': {
        if (!Number.isFinite(facts.level6At)) return { met: null, detail: 'never reached level 6' }
        const roam = (facts.takedowns || []).find((t) => !t.lane && t.time >= facts.level6At)
        if (!roam) return { met: false, detail: 'no takedown outside your lane after level 6' }
        const gap = Math.round(roam.time - facts.level6At)
        return { met: gap <= 180, detail: `first takedown outside lane ${Math.floor(gap / 60)}:${String(gap % 60).padStart(2, '0')} after level 6` }
      }
      default:
        return { met: null, detail: '' }
    }
  }

  const knownCount = (store) => new Set([
    ...Object.keys(store.cards),
    ...Object.keys(store.playbooks).map((k) => k.split('|')[0]),
  ]).size

  return {
    STORE_VERSION, MAX_CARDS_PER_CALL, GOAL_KINDS,
    norm, patchOf, roleOf, playbookKey, emptyStore, sanitizeStore,
    findMissing, planCalls, buildRequest, extractJSON, mergeReply,
    getPlaybook, getCard, formatForPrompt, detectMoments, evaluateGoal, knownCount,
  }
})
