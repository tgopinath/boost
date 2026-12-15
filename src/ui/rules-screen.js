// House rules: a settings screen for the room host.

import { RULE_CHOICES, RULE_DEFAULTS, normalizeRules, ruleErrors } from '../engine/rules.js';
import { SPECIALS } from '../engine/specials.js';
import { esc } from '../util.js';

const SECTIONS = [
  ['handSize', 'Hand size', 'Cards in each hand. Every matching group has this many cards too.'],
  ['target', 'Target score', 'The match ends when a player or team reaches this many points.'],
  ['clock', 'Turn clock', 'Seconds to pick a card. When time runs out, a random card is passed.'],
  ['rounds', 'Game length', 'How many rounds before a game ends in a draw.'],
  ['specials', 'Special cards', 'Swap, Skip and Freeze. About half the table starts with one.'],
];

/** n: players in the room now. onDone(rules) is called with the new rules on Back. */
export function rulesScreen(el, { rules: start, n, onDone }) {
  let rules = normalizeRules(start);

  const seg = (key) => {
    const choices = RULE_CHOICES[key];
    return `<div class="seg wide" role="group" style="grid-template-columns:repeat(${choices.length},1fr)">
      ${choices.map(([v, label]) => `<button type="button" data-rule="${key}" data-v="${esc(JSON.stringify(v))}" aria-pressed="${rules[key] === v}">${esc(label)}</button>`).join('')}
    </div>`;
  };

  function render() {
    const errs = ruleErrors(rules, n);
    el.innerHTML = `
    <div class="screen">
      <header class="bar">
        <button class="icon-btn" data-act="back" aria-label="Back">‹</button>
        <h1>House rules</h1>
        <button class="btn btn-small btn-ghost" data-act="reset">Reset</button>
      </header>
      <main class="scroll">
        <section class="panel">
          <h2>Mode</h2>
          <div class="mode-list" role="radiogroup" aria-label="Mode">
            ${RULE_CHOICES.mode.map(([v, label, blurb]) => `
              <button type="button" class="mode-row" role="radio" data-rule="mode" data-v="${esc(JSON.stringify(v))}" aria-checked="${rules.mode === v}">
                <span class="mode-dot" aria-hidden="true"></span>
                <span><b>${esc(label)}</b><small>${esc(blurb)}</small></span>
              </button>`).join('')}
          </div>
          ${errs.map((x) => `<p class="error">${esc(x)}</p>`).join('')}
        </section>
        ${SECTIONS.map(([key, title, blurb]) => `
          <section class="panel">
            <h2>${esc(title)}</h2>
            <p class="hint">${esc(blurb)}</p>
            ${seg(key)}
            ${key === 'specials' && rules.specials ? `<ul class="special-list">${Object.values(SPECIALS).map((s) => `
              <li><span class="special-icon" aria-hidden="true">${s.icon}</span><span><b>${esc(s.label)}</b> ${esc(s.blurb)}</span></li>`).join('')}
              <li class="hint">Use one by tapping it before you pass. Then it moves to the next free player on your left.</li></ul>` : ''}
          </section>`).join('')}
      </main>
      <footer class="bar-bottom one"><button class="btn btn-primary btn-lg block" data-act="back">Done</button></footer>
    </div>`;
  }

  el.onclick = (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.rule) {
      rules = normalizeRules({ ...rules, [t.dataset.rule]: JSON.parse(t.dataset.v) });
      return render();
    }
    if (t.dataset.act === 'reset') { rules = { ...RULE_DEFAULTS }; return render(); }
    if (t.dataset.act === 'back') onDone(rules);
  };
  render();
}
