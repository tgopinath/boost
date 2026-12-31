// Clubs: create or join by code, the member list with roles and weekly points, fixed reactions,
// daily gifts to club-mates, and the weekly club ranking. No free-text chat anywhere.

import {
  CLUB_MAX, EMBLEMS, REACTIONS, GIFTS_PER_DAY, CLUB_CODE_LENGTH, myClubRef, createClub, joinClub, watchClub, leaveClub,
  removeMember, setRole, transferClub, setReaction, clubRanking, weekPoints, sortMembers, weekNo, normalizeClubCode,
  isClubCode, validClubName, giftsSentToday, socialMessage, flushClubPoints,
} from '../social.js';
import { startAccount, getAccount } from '../account.js';
import { load, save } from '../storage.js';
import { esc, initial } from '../util.js';
import { openModal } from './modal.js';
import { toast } from './extras.js';
import { giftPicker } from './gifts.js';

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', member: '' };

/** Your name in clubs and gifts: the online-room name, else your Google first name, else Player. */
export function myName() {
  const n = load('onlineName', '') || (getAccount().name || '').split(' ')[0];
  return (n || 'Player').trim().slice(0, 16);
}

function avatar(name, me) {
  let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="lb-av" aria-hidden="true" style="background:${me ? 'var(--accent)' : `hsl(${h % 360} 55% 45%)`};color:${me ? 'var(--accent-ink)' : '#fff'}">${esc(initial(name))}</span>`;
}

const frame = (title, body, { onBackLabel = 'Back' } = {}) => `
  <div class="screen clubs">
    <header class="bar"><button class="icon-btn" data-act="back" aria-label="${onBackLabel}">‹</button><h1>${esc(title)}</h1><span class="bar-spacer"></span></header>
    <main class="scroll">${body}</main>
  </div>`;

function rankingHTML(rows, myId) {
  if (!rows) return '<p class="hint center">Loading…</p>';
  if (!rows.length) return '<section class="panel lb-note"><h2>No club points yet this week</h2><p class="hint center">Win games to put your club on the board.</p></section>';
  return `<ol class="lb-list">${rows.map((r) => `<li class="lb-row ${r.id === myId ? 'mine' : ''}"${r.id === myId ? ' aria-current="true"' : ''}>
    <span class="lb-pos ${r.rank <= 3 ? `top${r.rank}` : ''}">${r.rank}</span>
    <span class="club-emblem sm" aria-hidden="true">${esc(r.emblem)}</span>
    <span class="lb-name">${esc(r.name)}</span>${r.id === myId ? '<span class="lb-you">yours</span>' : ''}
    <b class="lb-val">${r.pts.toLocaleString('en-GB')} pts</b></li>`).join('')}</ol>`;
}

/* ------------------------------------------------------------------ entry */

export function clubsScreen(el, { onBack, onGifts }) {
  el.innerHTML = frame('Clubs', '<p class="status center">Connecting…</p><div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>');
  el.onclick = (e) => { if (e.target.closest('[data-act="back"]')) onBack(); };
  startAccount().then((a) => {
    if (!el.isConnected) return;
    if (!a) {
      el.innerHTML = frame('Clubs', `<section class="panel lb-note"><h2>You're offline</h2>
        <p class="hint center">Clubs need a connection. Bots and pass-and-play still work.</p>
        <button class="btn btn-small" data-act="retry">Try again</button></section>`);
      el.onclick = (e) => {
        if (e.target.closest('[data-act="back"]')) onBack();
        else if (e.target.closest('[data-act="retry"]')) clubsScreen(el, { onBack, onGifts });
      };
      return;
    }
    const mine = myClubRef();
    if (mine) clubView(el, mine.id, { onBack, onGifts });
    else noClub(el, { onBack, onGifts });
  });
}

/* ------------------------------------------------------------------ no club yet */

function noClub(el, { onBack, onGifts, tab = 'join' }) {
  let emblem = load('clubEmblem', EMBLEMS[0]);
  el.innerHTML = frame('Clubs', `
    <section class="panel club-intro">
      <h2>Play together, climb together</h2>
      <p class="hint">A club has up to ${CLUB_MAX} players. Every BOOST you win adds points to your club's weekly total, and club-mates can send each other a free gift every day.</p>
    </section>
    <div class="seg wide two" role="group" aria-label="Join or create">
      <button type="button" data-tab="join" aria-pressed="${tab === 'join'}">Join with a code</button>
      <button type="button" data-tab="create" aria-pressed="${tab === 'create'}">Create a club</button>
    </div>
    <form class="panel" id="join-form" ${tab === 'join' ? '' : 'hidden'} novalidate>
      <label class="field"><span>Club code</span>
        <input class="input code-input" id="club-code" maxlength="${CLUB_CODE_LENGTH + 2}" autocomplete="off" autocapitalize="characters"
          spellcheck="false" placeholder="ABC234" required></label>
      <label class="field"><span>Your name</span>
        <input class="input" id="join-name" value="${esc(myName())}" maxlength="16" autocomplete="nickname" required></label>
      <p class="error" id="join-err" role="alert" hidden></p>
      <button class="btn btn-primary btn-lg block" type="submit">Join club</button>
    </form>
    <form class="panel" id="create-form" ${tab === 'create' ? '' : 'hidden'} novalidate>
      <label class="field"><span>Club name</span>
        <input class="input" id="club-name" maxlength="20" placeholder="e.g. Night Owls" autocomplete="off" required></label>
      <fieldset class="field emblem-field"><legend>Emblem</legend>
        <div class="emblem-grid" role="radiogroup" aria-label="Club emblem">
          ${EMBLEMS.map((x) => `<button type="button" role="radio" class="emblem-btn" data-emblem="${x}" aria-checked="${x === emblem}" aria-label="Emblem ${x}">${x}</button>`).join('')}
        </div></fieldset>
      <label class="field"><span>Your name</span>
        <input class="input" id="create-name" value="${esc(myName())}" maxlength="16" autocomplete="nickname" required></label>
      <p class="hint">Letters, numbers and spaces. You'll get a ${CLUB_CODE_LENGTH}-letter code to share.</p>
      <p class="error" id="create-err" role="alert" hidden></p>
      <button class="btn btn-primary btn-lg block" type="submit">Create club</button>
    </form>
    <button type="button" class="btn btn-ghost block" data-act="ranking">🏆 Club ranking this week</button>
    <button type="button" class="btn btn-ghost block" data-act="gifts">🎁 Gifts</button>`);
  const $ = (s) => el.querySelector(s);
  const code = $('#club-code');
  code.addEventListener('input', () => { code.value = normalizeClubCode(code.value); });
  el.onclick = (e) => {
    const t = e.target.closest('[data-act],[data-tab],[data-emblem]');
    if (!t) return;
    if (t.dataset.act === 'back') onBack();
    else if (t.dataset.act === 'ranking') rankingScreen(el, { onBack: () => noClub(el, { onBack, onGifts }) });
    else if (t.dataset.act === 'gifts') onGifts();
    else if (t.dataset.tab) noClub(el, { onBack, onGifts, tab: t.dataset.tab });
    else if (t.dataset.emblem) {
      emblem = t.dataset.emblem;
      save('clubEmblem', emblem);
      el.querySelectorAll('[data-emblem]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.emblem === emblem)));
    }
  };
  const run = async (form, errSel, label, fn) => {
    const btn = form.querySelector('[type=submit]');
    const err = $(errSel);
    err.hidden = true;
    btn.disabled = true; btn.textContent = 'One moment…';
    try { await fn(); } catch (ex) {
      err.textContent = socialMessage(ex); err.hidden = false;
      btn.disabled = false; btn.textContent = label;
    }
  };
  $('#join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = normalizeClubCode(code.value);
    const name = $('#join-name').value.trim();
    run(e.target, '#join-err', 'Join club', async () => {
      if (!isClubCode(c)) throw new Error(`Club codes have ${CLUB_CODE_LENGTH} letters and numbers.`);
      if (!name) throw new Error('Add your name so your club knows who you are.');
      save('onlineName', name);
      const club = await joinClub(c, name);
      toast(`<b>Welcome to ${esc(club.emblem)} ${esc(club.name)}!</b>`);
      clubView(el, club.id, { onBack, onGifts });
    });
  });
  $('#create-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const n = $('#club-name').value.trim().replace(/\s+/g, ' ');
    const name = $('#create-name').value.trim();
    run(e.target, '#create-err', 'Create club', async () => {
      if (!validClubName(n)) throw new Error('Club names use 2–20 letters, numbers and spaces.');
      if (!name) throw new Error('Add your name so your club knows who you are.');
      save('onlineName', name);
      const club = await createClub({ name: n, emblem, myName: name });
      toast(`<b>${esc(club.emblem)} ${esc(club.name)} is ready.</b> Share the code ${esc(club.code)}.`);
      clubView(el, club.id, { onBack, onGifts });
    });
  });
}

/* ------------------------------------------------------------------ your club */

function clubView(el, id, { onBack, onGifts }) {
  let data = null;
  let tab = 'members';
  let rank = null;
  let sent = { to: new Set(), left: GIFTS_PER_DAY };
  let unwatch = () => {};
  const wk = weekNo();
  const leave = () => { unwatch(); };

  const render = () => {
    if (!el.isConnected) { leave(); return; }
    if (!data) return;
    const { club, members, me, uid } = data;
    const list = sortMembers(members, wk);
    const total = members.reduce((a, m) => a + weekPoints(m, wk), 0);
    const myRank = rank?.find((r) => r.id === id)?.rank;
    const canManage = me.role === 'owner' || me.role === 'admin';
    el.innerHTML = frame(club.name, `
      <section class="panel club-head">
        <span class="club-emblem" aria-hidden="true">${esc(club.emblem)}</span>
        <div class="club-head-text">
          <h2>${esc(club.name)}</h2>
          <p class="hint">${members.length}/${CLUB_MAX} members · ${ROLE_LABEL[me.role] ? `you're the ${ROLE_LABEL[me.role].toLowerCase()}` : "you're a member"}</p>
          <p class="club-week"><b>${total.toLocaleString('en-GB')}</b> pts this week${myRank ? ` · <b>#${myRank}</b> of all clubs` : ''}</p>
        </div>
      </section>
      <section class="panel club-code-panel">
        <div class="panel-head"><h2>Join code</h2><button type="button" class="btn btn-small" data-act="share">Share</button></div>
        <div class="room-code club-code" aria-label="Club code ${esc(club.code)}">${[...club.code].map((c) => `<span>${esc(c)}</span>`).join('')}</div>
      </section>
      <section class="panel">
        <h2>Your reaction</h2>
        <div class="react-row" role="group" aria-label="Show a reaction next to your name">
          ${REACTIONS.map((r) => `<button type="button" class="react-btn" data-react="${r}" aria-pressed="${me.react === r}" aria-label="React ${r}">${r}</button>`).join('')}
        </div>
      </section>
      <div class="seg wide two" role="group" aria-label="Club view">
        <button type="button" data-tab="members" aria-pressed="${tab === 'members'}">Members</button>
        <button type="button" data-tab="ranking" aria-pressed="${tab === 'ranking'}">Club ranking</button>
      </div>
      ${tab === 'members' ? `
      <p class="hint">Gifts left today: <b>${sent.left}</b> of ${GIFTS_PER_DAY}. Tap 🎁 to send a free gift.</p>
      <ul class="member-list">${list.map((m) => {
        const isMe = m.uid === uid;
        const gifted = sent.to.has(m.uid);
        const manage = !isMe && canManage && (me.role === 'owner' || m.role === 'member');
        return `<li class="member-row ${isMe ? 'is-me' : ''}">
          ${avatar(m.name, isMe)}
          <span class="member-name">${esc(m.name)}${isMe ? ' <small>you</small>' : ''}
            ${ROLE_LABEL[m.role] ? `<span class="role-tag role-${m.role}">${ROLE_LABEL[m.role]}</span>` : ''}</span>
          ${m.react ? `<span class="member-react" aria-label="reaction ${esc(m.react)}">${esc(m.react)}</span>` : ''}
          <b class="member-pts">${weekPoints(m, wk)}<small> pts</small></b>
          ${isMe ? '<span class="member-act-spacer"></span>' : `<button type="button" class="icon-btn gift-btn" data-gift="${esc(m.uid)}" data-name="${esc(m.name)}"
            ${gifted || sent.left <= 0 ? 'disabled' : ''} aria-label="${gifted ? `Gift sent to ${esc(m.name)} today` : `Send ${esc(m.name)} a gift`}">${gifted ? '✓' : '🎁'}</button>`}
          ${manage ? `<button type="button" class="icon-btn" data-manage="${esc(m.uid)}" aria-label="Manage ${esc(m.name)}">⋯</button>` : ''}
        </li>`;
      }).join('')}</ul>
      <button type="button" class="btn btn-ghost block" data-act="gifts">🎁 Gift inbox</button>
      <button type="button" class="btn btn-ghost block danger-text" data-act="leave">${me.role === 'owner' && members.length === 1 ? 'Close club' : 'Leave club'}</button>`
      : rankingHTML(rank, id)}`);
  };

  const refreshExtras = async () => {
    try { sent = await giftsSentToday(); } catch { /* offline: keep */ }
    try { rank = await clubRanking(); } catch { rank = rank || []; }
    render();
  };

  watchClub(id, (d) => {
    if (!el.isConnected) { leave(); return; }
    if (!d) { leave(); toast("You're no longer in that club."); noClub(el, { onBack, onGifts }); return; }
    const first = !data;
    data = d;
    render();
    if (first) { refreshExtras(); flushClubPoints(); }
  }, (e) => { el.querySelector('.scroll')?.insertAdjacentHTML('afterbegin', `<p class="error" role="alert">${esc(socialMessage(e))}</p>`); })
    .then((u) => { unwatch = u; if (!el.isConnected) u(); })
    .catch((e) => { el.innerHTML = frame('Clubs', `<p class="error" role="alert">${esc(socialMessage(e))}</p>`); });

  el.onclick = async (e) => {
    const t = e.target.closest('[data-act],[data-tab],[data-react],[data-gift],[data-manage]');
    if (!t || t.disabled || !data) { if (t?.dataset.act === 'back') { leave(); onBack(); } return; }
    const { club, members, me } = data;
    if (t.dataset.act === 'back') { leave(); onBack(); }
    else if (t.dataset.act === 'gifts') { leave(); onGifts(); }
    else if (t.dataset.tab) { tab = t.dataset.tab; render(); if (tab === 'ranking') refreshExtras(); }
    else if (t.dataset.act === 'share') shareClub(club);
    else if (t.dataset.react) {
      const r = me.react === t.dataset.react ? '' : t.dataset.react;
      setReaction(id, r).catch((ex) => toast(esc(socialMessage(ex))));
    } else if (t.dataset.gift) {
      giftPicker({
        to: t.dataset.gift, toName: t.dataset.name, via: 'club', club: id, myName: myName(),
        onSent: () => { sent.to.add(t.dataset.gift); sent.left = Math.max(0, sent.left - 1); render(); },
      });
    } else if (t.dataset.manage) manageMember(members.find((m) => m.uid === t.dataset.manage), me);
    else if (t.dataset.act === 'leave') {
      if (me.role === 'owner' && members.length > 1) {
        openModal({ title: 'Hand over first', body: '<p class="hint">As the owner, pick another member to own the club before you leave (tap ⋯ next to their name).</p>' });
        return;
      }
      openModal({
        title: me.role === 'owner' ? 'Close the club?' : `Leave ${club.name}?`,
        body: `<p class="hint">${me.role === 'owner' ? 'You are the last member. Closing removes the club and its code.' : 'Your points this week stay with the club. You can join again with the code.'}</p>`,
        actions: `<button class="btn" data-close>Stay</button><button class="btn btn-primary" data-act="confirm-leave">${me.role === 'owner' ? 'Close club' : 'Leave'}</button>`,
        onMount: (m, close) => m.querySelector('[data-act="confirm-leave"]').addEventListener('click', async () => {
          close();
          try { leave(); await leaveClub(id); noClub(el, { onBack, onGifts }); } catch (ex) { toast(esc(socialMessage(ex))); }
        }),
      });
    }
  };

  function manageMember(m, me) {
    if (!m) return;
    const acts = [];
    if (me.role === 'owner' && m.role === 'member') acts.push(['admin', 'Make admin', 'Admins can remove members.']);
    if (me.role === 'owner' && m.role === 'admin') acts.push(['member', 'Make member', '']);
    if (me.role === 'owner') acts.push(['owner', 'Hand over the club', `${m.name} becomes the owner and you become an admin.`]);
    acts.push(['remove', 'Remove from club', '']);
    openModal({
      title: m.name,
      body: `<div class="manage-list">${acts.map(([k, label, sub]) => `<button type="button" class="btn block ${k === 'remove' ? 'danger-text' : ''}" data-do="${k}">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`,
      onMount: (modal, close) => modal.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-do]');
        if (!b) return;
        close();
        try {
          if (b.dataset.do === 'remove') await removeMember(id, m.uid);
          else if (b.dataset.do === 'owner') await transferClub(id, m.uid);
          else await setRole(id, m.uid, b.dataset.do);
        } catch (ex) { toast(esc(socialMessage(ex))); }
      }),
    });
  }
}

function shareClub(club) {
  const text = `Join my BOOST club ${club.emblem} ${club.name} with the code ${club.code}`;
  if (navigator.share) navigator.share({ text }).catch(() => {});
  else navigator.clipboard?.writeText(text).then(() => toast('Code copied'), () => toast(`Code: <b>${esc(club.code)}</b>`));
}

/* ------------------------------------------------------------------ ranking (no club) */

function rankingScreen(el, { onBack }) {
  el.innerHTML = frame('Club ranking', '<p class="hint">This week (Monday to Sunday). Points come from every BOOST club members win.</p><div id="rank"></div>');
  el.onclick = (e) => { if (e.target.closest('[data-act="back"]')) onBack(); };
  el.querySelector('#rank').innerHTML = rankingHTML(null);
  clubRanking().then((rows) => { const r = el.querySelector('#rank'); if (r) r.innerHTML = rankingHTML(rows, myClubRef()?.id); })
    .catch((e) => { const r = el.querySelector('#rank'); if (r) r.innerHTML = `<p class="error" role="alert">${esc(socialMessage(e))}</p>`; });
}
