// Run: node --test tests/
const test = require('node:test')
const assert = require('node:assert/strict')
const I = require('../src/services/championIntel')

// A reply shaped like the AI's, with the usual noise: code fence, prose, a trailing comma, odd name spelling.
const REPLY = 'Here you go:\n```json\n' + JSON.stringify({
  playbook: {
    champion: 'Taliyah', role: 'MIDDLE',
    identity: 'Long-range control mage who shoves lane and roams with her wall.',
    spikes: [
      { level: 6, item: null, note: 'Weaver\'s Wall (R) unlocks roams: shove, then ride the wall to a side lane.' },
      { level: null, item: 1, note: 'First item makes Q waves kill casters in one cast.' },
      { level: 40, note: 'bad level, dropped' },
    ],
    combo: 'E (Unraveled Earth) then W (Seismic Shove) into the boulders, then Q.',
    laning: ['Do not cast Q on worked ground in trades.', 'Shove with Q, then look to move.'],
    roaming: 'After shoving at 6, use R to reach bot or top before their laner arrives.',
    teamfight: 'Hold W to knock divers into your E.',
    mistakes: ['Ulting without a follow-up.', 'Wasting W on targets that can dash out.'],
    goal: { kind: 'roam_after_6', target: null, text: 'Join a kill outside mid within 3 min of 6' },
  },
  cards: {
    zed: { champion: 'Zed', identity: 'Melee assassin who kills squishies with shadows.', strengths: ['Burst at 6', 'Hard to pin down'], weaknesses: ['Weak to early pressure', 'Zhonya\'s'],
      spikes: [{ level: 6, note: 'Death Mark (R) can one-shot you: hold W for when he lands.' }], respect: 'R (Death Mark) at 6', beat: 'Trade when his W shadow is down.', withTip: 'Follow up his pick with your wall.' },
    "Kai'sa": { champion: "Kai'Sa", identity: 'Hypercarry ADC who dives with Q evolutions.', strengths: ['Strong after evolves'], weaknesses: ['Short range'], spikes: [], respect: 'R onto a marked target', beat: 'Punish her short range early.', withTip: 'Mark targets for her R.' },
    Teemo: { champion: 'Teemo', identity: 'not asked for, dropped', strengths: [], weaknesses: [] },
  },
}, null, 1).replace(/\n}$/, ',\n}') + '\n```\nGood luck!'

test('norm, patchOf, roleOf', () => {
  assert.equal(I.norm("Kai'Sa"), 'kaisa')
  assert.equal(I.norm('Nunu & Willump'), 'nunuwillump')
  assert.equal(I.patchOf('16.24.1'), '16.24')
  assert.equal(I.patchOf(null), null)
  assert.equal(I.roleOf('middle'), 'MIDDLE')
  assert.equal(I.roleOf(''), 'ANY')
})

test('findMissing + planCalls: playbook first, at most 5 champions per call, nothing twice', () => {
  const store = I.emptyStore()
  const others = ['Zed', "Kai'Sa", 'Amumu', 'Jinx', 'Lulu', 'Malphite', 'Lee Sin', 'Ahri', 'Thresh', 'Zed']
  const m = I.findMissing(store, { me: 'Taliyah', role: 'MIDDLE', others }, '16.24')
  assert.deepEqual(m.playbook, { champion: 'Taliyah', role: 'MIDDLE' })
  assert.equal(m.cards.length, 9)
  const calls = I.planCalls(m)
  assert.equal(calls.length, 2)
  assert.ok(calls[0].playbook)
  assert.equal(calls[0].cards.length, 4)
  assert.equal(calls[1].cards.length, 5)
  assert.equal(calls[1].playbook, null)
})

test('buildRequest asks for JSON with both parts and scales the token budget', () => {
  const r = I.buildRequest({ playbook: { champion: 'Taliyah', role: 'MIDDLE' }, cards: ['Zed', "Kai'Sa"] }, '16.24')
  assert.match(r.userText, /PLAYBOOK for Taliyah played in mid lane/)
  assert.match(r.userText, /SCOUTING CARDS for: Zed, Kai'Sa/)
  assert.match(r.userText, /roam_after_6/)
  assert.ok(r.maxTokens > 700)
  assert.match(r.systemText, /ONLY one JSON object/)
})

test('mergeReply keeps what was asked for, cleans it, and survives fences and trailing commas', () => {
  const call = { playbook: { champion: 'Taliyah', role: 'MIDDLE' }, cards: ['Zed', "Kai'Sa"] }
  const { store, added } = I.mergeReply(I.emptyStore(), call, REPLY, '16.24', '2026-12-11T00:00:00Z')
  assert.equal(added.playbook, true)
  assert.deepEqual(added.cards.sort(), ["Kai'Sa", 'Zed'])
  const pb = I.getPlaybook(store, 'Taliyah', 'MIDDLE')
  assert.equal(pb.patch, '16.24')
  assert.equal(pb.spikes.length, 2, 'the level-40 spike is dropped')
  assert.equal(pb.goal.kind, 'roam_after_6')
  assert.ok(I.getCard(store, 'kaisa'), 'name spelling does not matter')
  assert.equal(I.getCard(store, 'Teemo'), null, 'cards nobody asked for are ignored')
  assert.equal(I.knownCount(store), 3)
  // Now nothing is missing for this patch, and everything is missing again on the next one
  assert.deepEqual(I.findMissing(store, { me: 'Taliyah', role: 'MIDDLE', others: ['Zed', "Kai'Sa"] }, '16.24'), { playbook: null, cards: [] })
  assert.equal(I.findMissing(store, { me: 'Taliyah', role: 'MIDDLE', others: ['Zed'] }, '17.1').cards.length, 1)
})

test('garbage replies change nothing', () => {
  const call = { playbook: { champion: 'Taliyah', role: 'MIDDLE' }, cards: ['Zed'] }
  for (const bad of [null, '', 'no json here', '{"playbook": 5}', '{ broken']) {
    const { store, added } = I.mergeReply(I.emptyStore(), call, bad, '16.24')
    assert.equal(added.playbook, false)
    assert.equal(added.cards.length, 0)
    assert.equal(Object.keys(store.cards).length, 0)
  }
})

test('sanitizeStore drops malformed entries from disk', () => {
  const { store } = I.mergeReply(I.emptyStore(), { playbook: { champion: 'Taliyah', role: 'MIDDLE' }, cards: ['Zed'] }, REPLY, '16.24')
  const disk = JSON.parse(JSON.stringify(store))
  disk.cards.bogus = { champion: '', identity: '' }
  disk.cards.nopatch = { champion: 'Ahri', identity: 'x' }
  const clean = I.sanitizeStore(disk)
  assert.ok(clean.cards.zed)
  assert.equal(clean.cards.bogus, undefined)
  assert.equal(clean.cards.nopatch, undefined)
  assert.ok(I.getPlaybook(clean, 'Taliyah', 'MIDDLE'))
  assert.deepEqual(I.sanitizeStore('nonsense'), I.emptyStore())
})

test('formatForPrompt: playbook, enemy scouting and ally notes', () => {
  const call = { playbook: { champion: 'Taliyah', role: 'MIDDLE' }, cards: ['Zed', "Kai'Sa"] }
  const { store } = I.mergeReply(I.emptyStore(), call, REPLY, '16.24')
  const text = I.formatForPrompt(store, { me: 'Taliyah', role: 'MIDDLE', allies: ["Kai'Sa"], enemies: ['Zed', 'Unknownchamp'] }, { full: true })
  assert.match(text, /MY CHAMPION PLAYBOOK \(Taliyah, mid lane\)/)
  assert.match(text, /Goal this game: Join a kill outside mid/)
  assert.match(text, /ENEMY SCOUTING: Zed: respect R \(Death Mark\) at 6/)
  assert.match(text, /Strong: Burst at 6/)
  assert.match(text, /ALLY NOTES: Kai'Sa: Mark targets/)
  assert.ok(text.length < 2000, `prompt stays compact (${text.length} chars)`)
})

test('detectMoments: my spikes, lane/jungle enemy spikes, ally ultimate', () => {
  const call = { playbook: { champion: 'Taliyah', role: 'MIDDLE' }, cards: ['Zed', "Kai'Sa"] }
  const { store } = I.mergeReply(I.emptyStore(), call, REPLY, '16.24')
  const ctx = { me: 'Taliyah', role: 'MIDDLE' }
  const snap = (myLevel, myBigItems, zedLevel, kaisaLevel, zedLane = true) => ({
    myLevel, myBigItems,
    players: {
      Zed: { level: zedLevel, bigItems: 0, team: 'enemy', lane: zedLane, jungle: false, partner: false },
      "Kai'Sa": { level: kaisaLevel, bigItems: 0, team: 'ally', lane: false, jungle: false, partner: true },
    },
  })
  const m1 = I.detectMoments(store, ctx, snap(5, 0, 5, 5), snap(6, 0, 6, 6))
  assert.deepEqual(m1.map(m => m.kind).sort(), ['ally-combo', 'enemy-spike', 'my-spike'])
  assert.equal(m1.find(m => m.kind === 'my-spike').pri, 'urgent')
  assert.match(m1.find(m => m.kind === 'enemy-spike').msg, /Enemy Zed hit 6: Death Mark/)
  // first item
  const m2 = I.detectMoments(store, ctx, snap(8, 0, 8, 8), snap(8, 1, 8, 8))
  assert.equal(m2.length, 1)
  assert.match(m2[0].msg, /Item 1 done/)
  // a Zed who is not in my lane or the jungle stays quiet; no change = nothing
  assert.equal(I.detectMoments(store, ctx, snap(7, 0, 5, 7, false), snap(7, 0, 6, 7, false)).length, 0)
  assert.equal(I.detectMoments(store, ctx, snap(7, 0, 7, 7), snap(7, 0, 7, 7)).length, 0)
  assert.equal(I.detectMoments(store, ctx, null, snap(7, 0, 7, 7)).length, 0)
})

test('evaluateGoal: each goal kind', () => {
  const roam = { kind: 'roam_after_6', text: 'x' }
  assert.equal(I.evaluateGoal(roam, { gameTime: 1500, level6At: 420, takedowns: [{ time: 380, lane: false }, { time: 520, lane: false }] }).met, true)
  assert.equal(I.evaluateGoal(roam, { gameTime: 1500, level6At: 420, takedowns: [{ time: 500, lane: true }, { time: 900, lane: false }] }).met, false)
  assert.equal(I.evaluateGoal(roam, { gameTime: 1500, level6At: 420, takedowns: [] }).met, false)
  assert.equal(I.evaluateGoal(roam, { gameTime: 300, level6At: null }).met, null)

  const safe = { kind: 'safe_early', text: 'x' }
  assert.equal(I.evaluateGoal(safe, { gameTime: 1500, deaths: [{ time: 200 }, { time: 700 }] }).met, true)
  assert.equal(I.evaluateGoal(safe, { gameTime: 1500, deaths: [{ time: 200 }, { time: 500 }] }).met, false)
  assert.equal(I.evaluateGoal(safe, { gameTime: 500, deaths: [] }).met, null)

  assert.equal(I.evaluateGoal({ kind: 'cs_at_10', target: 70, text: 'x' }, { gameTime: 1500, csAt10: 74 }).met, true)
  assert.equal(I.evaluateGoal({ kind: 'cs_at_10', target: 80, text: 'x' }, { gameTime: 1500, csAt10: 74 }).met, false)
  assert.equal(I.evaluateGoal({ kind: 'vision', target: 1, text: 'x' }, { gameTime: 1800, visionScore: 33 }).met, true)
  assert.equal(I.evaluateGoal(null, {}).met, null)
})
