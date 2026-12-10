import { getFormat } from './registry.js';
import { esc } from '../util.js';

/**
 * Renders any card, whatever its content. The frame is shared; the art comes from the
 * card's format. Opts: as (tag), className, attrs (raw attribute string), style.
 */
export function cardHTML(card, opts = {}) {
  const fmt = getFormat(card.type);
  const tag = opts.as || 'div';
  // Text cards already show their title as the art, so their label names the category.
  const label = card.type === 'text' ? card.categoryLabel : card.title;
  const cls = ['card', `f-${card.type}`, `s-${card.style}`, `theme-${card.theme}`, opts.className || '']
    .join(' ').trim();
  const aria = `${card.title}${card.categoryLabel ? `, ${card.categoryLabel}` : ''}`;
  return `<${tag} class="${cls}" data-card-id="${esc(card.id)}" aria-label="${esc(aria)}"` +
    `${opts.style ? ` style="${esc(opts.style)}"` : ''} ${opts.attrs || ''}>` +
    `<span class="card-art">${fmt.render(card)}</span>` +
    `<span class="card-label">${esc(label)}</span>` +
    (card.icon && card.type !== 'emoji' ? `<span class="card-tag" aria-hidden="true">${esc(card.icon)}</span>` : '') +
    '<span class="card-shine" aria-hidden="true"></span>' +
    `</${tag}>`;
}

export const cardBackHTML = (cls = '') => `<span class="card-back ${cls}" aria-hidden="true"></span>`;
