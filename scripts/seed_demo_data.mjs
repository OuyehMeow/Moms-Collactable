#!/usr/bin/env node
/**
 * Seeds a curated 35-item bilingual museum demo collection into external DATA_ROOT.
 * - Uses high-res photographic cutout PNGs for hero specimens if already present in DATA_ROOT/media/.
 * - Falls back automatically to detailed procedural museum SVGs (for non-hero items and missing hero PNGs).
 * - Refuses to write inside the Git repository (Method in the Cloud, Data at Local).
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveConfig } from '../src/server/config.mjs';

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function buildPerfMask(w, h, id, step = 14, r = 3.2, imperforate = false) {
  if (imperforate) {
    return `<mask id="${id}"><rect x="0" y="0" width="${w}" height="${h}" rx="1.5" fill="white"/></mask>`;
  }
  const notches = [];
  const countX = Math.max(4, Math.floor((w - 18) / step));
  const pitchX = (w - 16) / countX;
  for (let i = 0; i <= countX; i += 1) {
    const cx = 8 + i * pitchX;
    notches.push(`<circle cx="${cx.toFixed(1)}" cy="0" r="${r}" fill="black"/>`);
    notches.push(`<circle cx="${cx.toFixed(1)}" cy="${h}" r="${r}" fill="black"/>`);
  }
  const countY = Math.max(4, Math.floor((h - 18) / step));
  const pitchY = (h - 16) / countY;
  for (let i = 0; i <= countY; i += 1) {
    const cy = 8 + i * pitchY;
    notches.push(`<circle cx="0" cy="${cy.toFixed(1)}" r="${r}" fill="black"/>`);
    notches.push(`<circle cx="${w}" cy="${cy.toFixed(1)}" r="${r}" fill="black"/>`);
  }
  return `<mask id="${id}"><rect x="0" y="0" width="${w}" height="${h}" fill="white"/>${notches.join('')}</mask>`;
}

function renderStampArtwork(spec, iw, ih, ix, iy) {
  const cx = ix + iw / 2;
  const cy = iy + ih / 2;
  const { motif, accent, accent2, bg } = spec;

  switch (motif) {
    case 'porcelain':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="#f1eadb"/>
        <rect x="${ix + 6}" y="${iy + 6}" width="${iw - 12}" height="${ih - 12}" fill="none" stroke="#1e4078" stroke-width="1.2" opacity="0.7"/>
        <rect x="${ix + 9}" y="${iy + 9}" width="${iw - 18}" height="${ih - 18}" fill="none" stroke="#1e4078" stroke-width="0.6" stroke-dasharray="3 2" opacity="0.55"/>
        <!-- Subtle parchment clouds -->
        <path d="M${ix + 16} ${iy + 46} q14 -8 28 0 t24 -4" fill="none" stroke="#b9c8df" stroke-width="1.6" opacity="0.5"/>
        <path d="M${ix + iw - 72} ${iy + 68} q16 -7 30 0 t26 -3" fill="none" stroke="#b9c8df" stroke-width="1.5" opacity="0.45"/>
        <!-- Ming Blue-and-White Meiping Vase -->
        <g transform="translate(${cx}, ${cy + 8})">
          <ellipse cx="0" cy="76" rx="34" ry="5.5" fill="#182b4b" opacity="0.22"/>
          <!-- Vase body -->
          <path d="M-16 -78 L16 -78 L12 -64 C16 -56 44 -48 48 -18 C52 14 34 52 24 72 L-24 72 C-34 52 -52 14 -48 -18 C-44 -48 -16 -56 -12 -64 Z"
                fill="url(#vaseGlaze)" stroke="#1b3a70" stroke-width="1.6"/>
          <!-- Lip rim -->
          <ellipse cx="0" cy="-78" rx="16.5" ry="3.6" fill="#eef2f6" stroke="#1b3a70" stroke-width="1.5"/>
          <!-- Neck lotus collars -->
          <path d="M-13 -62 Q0 -54 13 -62" fill="none" stroke="#1d4489" stroke-width="2"/>
          <path d="M-38 -36 Q-22 -24 -12 -36 Q0 -22 12 -36 Q22 -24 38 -36" fill="none" stroke="#1d4489" stroke-width="2.2"/>
          <path d="M-44 -28 Q0 -14 44 -28" fill="none" stroke="#1c3c76" stroke-width="1.1"/>
          <!-- Central cobalt lotus scroll -->
          <path d="M-30 2 C-16 -14 14 -12 30 2 C18 22 -14 26 -30 2 Z" fill="#1f4c94" opacity="0.82"/>
          <circle cx="0" cy="4" r="10.5" fill="#eef3f8" stroke="#1c3d79" stroke-width="1.8"/>
          <path d="M0 -6 L3 1 L10 4 L3 7 L0 14 L-3 7 L-10 4 L-3 1 Z" fill="#1c3d79"/>
          <path d="M-36 10 C-24 22 -10 28 -4 18 M36 10 C24 22 10 28 4 18" fill="none" stroke="#2253a1" stroke-width="2.2"/>
          <path d="M-28 44 Q-14 34 0 44 T28 44" fill="none" stroke="#1c3d79" stroke-width="2"/>
          <path d="M-25 60 Q-12 52 0 60 T25 60" fill="none" stroke="#1c3d79" stroke-width="2.2"/>
          <path d="M-24 72 L24 72" stroke="#183160" stroke-width="2.4"/>
          <!-- Soft specular glaze highlight -->
          <path d="M-30 -24 C-36 -8 -28 24 -18 52" fill="none" stroke="#ffffff" stroke-width="4.2" opacity="0.55" stroke-linecap="round"/>
          <path d="M-22 -24 C-26 -8 -20 22 -13 46" fill="none" stroke="#ffffff" stroke-width="1.6" opacity="0.4" stroke-linecap="round"/>
        </g>
        <defs>
          <linearGradient id="vaseGlaze" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#c9d6e6"/>
            <stop offset="30%" stop-color="#f7f9fc"/>
            <stop offset="68%" stop-color="#e3eaf2"/>
            <stop offset="100%" stop-color="#a8bbd6"/>
          </linearGradient>
        </defs>`;

    case 'mountain':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <circle cx="${ix + iw * 0.72}" cy="${iy + ih * 0.28}" r="${Math.min(iw, ih) * 0.14}" fill="${accent2}" opacity="0.88"/>
        <path d="M${ix} ${iy + ih * 0.72} Q${ix + iw * 0.22} ${iy + ih * 0.34} ${ix + iw * 0.44} ${iy + ih * 0.56} T${ix + iw} ${iy + ih * 0.42} L${ix + iw} ${iy + ih} L${ix} ${iy + ih} Z" fill="${accent}" opacity="0.52"/>
        <path d="M${ix} ${iy + ih * 0.78} Q${ix + iw * 0.28} ${iy + ih * 0.44} ${ix + iw * 0.58} ${iy + ih * 0.68} T${ix + iw} ${iy + ih * 0.58} L${ix + iw} ${iy + ih} L${ix} ${iy + ih} Z" fill="${accent}" opacity="0.85"/>
        <path d="M${ix} ${iy + ih * 0.86} Q${ix + iw * 0.36} ${iy + ih * 0.76} ${ix + iw * 0.68} ${iy + ih * 0.85} T${ix + iw} ${iy + ih * 0.81} L${ix + iw} ${iy + ih} L${ix} ${iy + ih} Z" fill="#1b262c" opacity="0.45"/>
        <path d="M${ix + iw * 0.14} ${iy + ih * 0.8} q18 -4 34 0" fill="none" stroke="#f7f2e7" stroke-width="1.3" opacity="0.6"/>`;

    case 'botanical':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <g transform="translate(${cx}, ${cy})">
          <path d="M0 ${ih * 0.34} Q-6 8 4 -${ih * 0.12}" fill="none" stroke="#2d5a42" stroke-width="3" stroke-linecap="round"/>
          <path d="M-2 10 Q-26 2 -30 -14 Q-12 -14 -2 10 Z" fill="#3a6f51" opacity="0.9"/>
          <path d="M2 16 Q26 8 30 -8 Q12 -8 2 16 Z" fill="#326347" opacity="0.9"/>
          <circle cx="4" cy="-${ih * 0.14}" r="18" fill="${accent}" opacity="0.9"/>
          <circle cx="-10" cy="-${ih * 0.1}" r="14" fill="${accent2}" opacity="0.82"/>
          <circle cx="16" cy="-${ih * 0.08}" r="13" fill="${accent2}" opacity="0.8"/>
          <circle cx="4" cy="-${ih * 0.22}" r="12" fill="${accent}" opacity="0.95"/>
          <circle cx="4" cy="-${ih * 0.14}" r="5.5" fill="#e8c86a"/>
        </g>`;

    case 'crane':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <circle cx="${cx + iw * 0.18}" cy="${iy + ih * 0.3}" r="${Math.min(iw, ih) * 0.16}" fill="${accent2}" opacity="0.92"/>
        <path d="M${ix + 10} ${iy + ih * 0.72} Q${cx} ${iy + ih * 0.54} ${ix + iw - 10} ${iy + ih * 0.66}" fill="none" stroke="${accent}" stroke-width="2" opacity="0.35"/>
        <g transform="translate(${cx - 6}, ${cy + 4})">
          <ellipse cx="0" cy="4" rx="22" ry="11" fill="#f7f4ee" stroke="#2c353d" stroke-width="1.2"/>
          <path d="M-12 -2 Q-34 -34 -6 -30 Q8 -24 6 -4 Z" fill="#f7f4ee" stroke="#2c353d" stroke-width="1.1"/>
          <path d="M12 -4 Q28 -24 38 -22" fill="none" stroke="#f7f4ee" stroke-width="5" stroke-linecap="round"/>
          <circle cx="40" cy="-22" r="4.5" fill="#f7f4ee"/>
          <circle cx="40" cy="-24" r="2.2" fill="#c63d2d"/>
          <path d="M44 -22 L54 -20" stroke="#c89f50" stroke-width="2"/>
          <path d="M-20 8 L-34 18 M-14 10 L-28 24" stroke="#2c353d" stroke-width="2" stroke-linecap="round"/>
        </g>`;

    case 'pagoda':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <g transform="translate(${cx}, ${cy + ih * 0.28})">
          <rect x="-${iw * 0.42}" y="0" width="${iw * 0.84}" height="12" fill="${accent2}" opacity="0.45"/>
          <rect x="-18" y="-34" width="36" height="34" fill="#f2e6d0" stroke="${accent}" stroke-width="1.4"/>
          <path d="M-32 -32 L32 -32 L22 -44 L-22 -44 Z" fill="${accent}"/>
          <rect x="-13" y="-66" width="26" height="22" fill="#f2e6d0" stroke="${accent}" stroke-width="1.3"/>
          <path d="M-26 -64 L26 -64 L17 -75 L-17 -75 Z" fill="${accent}"/>
          <rect x="-9" y="-92" width="18" height="17" fill="#f2e6d0" stroke="${accent}" stroke-width="1.2"/>
          <path d="M-20 -90 L20 -90 L12 -100 L-12 -100 Z" fill="${accent}"/>
          <line x1="0" y1="-100" x2="0" y2="-116" stroke="${accent}" stroke-width="2.2"/>
          <rect x="-5" y="-18" width="10" height="18" fill="${accent}" opacity="0.8"/>
        </g>`;

    case 'bridge':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <path d="M${ix} ${iy + ih * 0.62} Q${cx} ${iy + ih * 0.34} ${ix + iw} ${iy + ih * 0.62} L${ix + iw} ${iy + ih * 0.72} L${ix} ${iy + ih * 0.72} Z" fill="${accent}"/>
        <circle cx="${cx}" cy="${iy + ih * 0.71}" r="${Math.min(iw, ih) * 0.16}" fill="${bg}"/>
        <rect x="${ix}" y="${iy + ih * 0.72}" width="${iw}" height="${ih * 0.28}" fill="${accent2}" opacity="0.65"/>
        <ellipse cx="${cx}" cy="${iy + ih * 0.84}" rx="${iw * 0.24}" ry="4" fill="#fffdf6" opacity="0.35"/>`;

    case 'vessel':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <g transform="translate(${cx}, ${cy + 8})">
          <rect x="-24" y="24" width="7" height="24" fill="${accent}"/>
          <rect x="17" y="24" width="7" height="24" fill="${accent}"/>
          <ellipse cx="0" cy="-2" rx="34" ry="26" fill="${accent}"/>
          <ellipse cx="0" cy="-16" rx="36" ry="8" fill="${accent2}" stroke="#1c2a24" stroke-width="1"/>
          <rect x="-26" y="-40" width="5" height="24" rx="2" fill="${accent}"/>
          <rect x="21" y="-40" width="5" height="24" rx="2" fill="${accent}"/>
          <path d="M-24 -2 Q0 12 24 -2" fill="none" stroke="#c8b074" stroke-width="2" stroke-dasharray="4 3"/>
        </g>`;

    case 'calligraphy':
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <rect x="${ix + 7}" y="${iy + 7}" width="${iw - 14}" height="${ih - 14}" fill="none" stroke="${accent}" stroke-width="1.4" opacity="0.65"/>
        <rect x="${ix + 11}" y="${iy + 11}" width="${iw - 22}" height="${ih - 22}" fill="none" stroke="${accent}" stroke-width="0.6" opacity="0.5"/>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="Songti SC, STSong, Noto Serif CJK SC, Georgia, serif" font-size="${Math.min(iw, ih) * 0.44}" fill="${accent2}" opacity="0.9">${escapeXml(spec.glyph || '福')}</text>
        <rect x="${ix + iw - 28}" y="${iy + ih - 28}" width="14" height="14" fill="#b3392b" rx="1"/>
        <text x="${ix + iw - 21}" y="${iy + ih - 17}" text-anchor="middle" font-size="8.5" fill="#f7eedd">印</text>`;

    case 'emblem':
    default:
      return `
        <rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="${bg}"/>
        <rect x="${ix + 6}" y="${iy + 6}" width="${iw - 12}" height="${ih - 12}" fill="none" stroke="${accent2}" stroke-width="1.4" opacity="0.72"/>
        <rect x="${ix + 10}" y="${iy + 10}" width="${iw - 20}" height="${ih - 20}" fill="none" stroke="${accent2}" stroke-width="0.7" stroke-dasharray="2.5 2" opacity="0.58"/>
        <circle cx="${cx}" cy="${cy - 4}" r="${Math.min(iw, ih) * 0.25}" fill="${accent}" opacity="0.88" stroke="${accent2}" stroke-width="1.5"/>
        <circle cx="${cx}" cy="${cy - 4}" r="${Math.min(iw, ih) * 0.16}" fill="none" stroke="#f7eedd" stroke-width="1" stroke-dasharray="3 2"/>
        <text x="${cx}" y="${cy + 6}" text-anchor="middle" font-family="Songti SC, Georgia, serif" font-size="${Math.min(iw, ih) * 0.22}" fill="#f7eedd">${escapeXml(spec.glyph || '邮')}</text>`;
  }
}

function generateStampSvg(spec) {
  const aspect = spec.dimensionsMm.width / spec.dimensionsMm.height;
  const w = aspect >= 1 ? 300 : Math.round(280 * aspect);
  const h = aspect >= 1 ? Math.round(300 / aspect) : 280;
  const border = spec.imperforate ? 10 : 14;
  const ix = border;
  const iy = border;
  const iw = w - border * 2;
  const ih = h - border * 2;
  const maskId = `pm-${spec.id}`;
  const paperColor = spec.paperColor || '#f2ebdc';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <defs>
    ${buildPerfMask(w, h, maskId, 14, 3.3, Boolean(spec.imperforate))}
  </defs>
  <g mask="url(#${maskId})">
    <rect x="0" y="0" width="${w}" height="${h}" fill="${paperColor}"/>
    ${renderStampArtwork(spec, iw, ih - 24, ix, iy)}
    <rect x="${ix}" y="${iy + ih - 24}" width="${iw}" height="24" fill="${paperColor}" opacity="0.96"/>
    <line x1="${ix}" y1="${iy + ih - 24}" x2="${ix + iw}" y2="${iy + ih - 24}" stroke="${spec.accent}" stroke-width="0.7" opacity="0.5"/>
    <text x="${ix + 7}" y="${iy + ih - 8}" font-family="Songti SC, Noto Serif CJK SC, Georgia, serif" font-size="11.5" font-weight="600" fill="#2c2620">${escapeXml(spec.stampLabel || spec.shortTitle)}</text>
    <text x="${ix + iw - 7}" y="${iy + ih - 8}" text-anchor="end" font-family="Georgia, serif" font-size="11.5" font-weight="700" fill="${spec.accent}">${escapeXml(spec.denomination)}</text>
  </g>
</svg>`;
}

const METAL_PALETTES = {
  silver: {
    rimA: '#dedad2', rimB: '#8e8a82', rimC: '#c5c1b8',
    faceA: '#d4d0c7', faceB: '#a5a198', faceC: '#7b7770',
    ink: '#38342e', hi: '#f2eee7',
  },
  gold: {
    rimA: '#f4d987', rimB: '#9e7525', rimC: '#dfc066',
    faceA: '#ebd07b', faceB: '#c89d3e', faceC: '#8f691e',
    ink: '#4d350b', hi: '#fff2c2',
  },
  bronze: {
    rimA: '#b58d5a', rimB: '#594228', rimC: '#947145',
    faceA: '#9f7c4f', faceB: '#735736', faceC: '#493520',
    ink: '#2d1e0f', hi: '#d4b27d',
  },
  copper: {
    rimA: '#d4916a', rimB: '#6e3d24', rimC: '#b36e48',
    faceA: '#c27d55', faceB: '#8f5233', faceC: '#5e321c',
    ink: '#381c0e', hi: '#ebb392',
  },
  nickel: {
    rimA: '#d7d9dc', rimB: '#82868c', rimC: '#bcc0c5',
    faceA: '#cccfd3', faceB: '#9ca0a7', faceC: '#71757c',
    ink: '#31343a', hi: '#eef0f2',
  },
  aluminum: {
    rimA: '#e4e7ea', rimB: '#9fa4aa', rimC: '#cfd3d8',
    faceA: '#dbe0e5', faceB: '#b5bac1', faceC: '#8f959c',
    ink: '#40454c', hi: '#f7f9fa',
  },
  brass: {
    rimA: '#e3c778', rimB: '#8c702b', rimC: '#c9a954',
    faceA: '#d4b766', faceB: '#ab8c3c', faceC: '#785f22',
    ink: '#3f300d', hi: '#f2e0a2',
  },
};

function generateCoinSvg(spec) {
  const s = 260;
  const cx = s / 2;
  const cy = s / 2;
  const p = METAL_PALETTES[spec.tone] || METAL_PALETTES.silver;
  const gradId = `cg-${spec.id}`;
  const rimId = `cr-${spec.id}`;
  const isCash = spec.shape === 'cash-coin';

  const denticles = [];
  if (!isCash) {
    const count = 64;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const x1 = cx + Math.cos(a) * 116;
      const y1 = cy + Math.sin(a) * 116;
      const x2 = cx + Math.cos(a) * 121.5;
      const y2 = cy + Math.sin(a) * 121.5;
      denticles.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${p.ink}" stroke-width="1.3" opacity="0.45"/>`
      );
    }
  }

  const centerContent = isCash
    ? `
      <rect x="${cx - 32}" y="${cy - 32}" width="64" height="64" fill="none" stroke="${p.hi}" stroke-width="6"/>
      <rect x="${cx - 29}" y="${cy - 29}" width="58" height="58" fill="none" stroke="${p.ink}" stroke-width="2" opacity="0.5"/>
      <text x="${cx}" y="${cy - 52}" text-anchor="middle" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="36" font-weight="700" fill="${p.hi}" opacity="0.9">${escapeXml(spec.chars?.[0] || '康')}</text>
      <text x="${cx}" y="${cy + 78}" text-anchor="middle" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="36" font-weight="700" fill="${p.hi}" opacity="0.9">${escapeXml(spec.chars?.[1] || '熙')}</text>
      <text x="${cx + 66}" y="${cy + 12}" text-anchor="middle" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="36" font-weight="700" fill="${p.hi}" opacity="0.9">${escapeXml(spec.chars?.[2] || '通')}</text>
      <text x="${cx - 66}" y="${cy + 12}" text-anchor="middle" font-family="Songti SC, Noto Serif CJK SC, serif" font-size="36" font-weight="700" fill="${p.hi}" opacity="0.9">${escapeXml(spec.chars?.[3] || '寶')}</text>`
    : `
      <circle cx="${cx}" cy="${cy}" r="110" fill="none" stroke="${p.ink}" stroke-width="1" opacity="0.35"/>
      <circle cx="${cx}" cy="${cy}" r="96" fill="none" stroke="${p.hi}" stroke-width="1" opacity="0.4"/>
      <path d="M${cx - 56} ${cy + 18} A60 60 0 0 1 ${cx - 42} ${cy - 46}" fill="none" stroke="${p.ink}" stroke-width="2.2" opacity="0.42" stroke-linecap="round"/>
      <path d="M${cx + 56} ${cy + 18} A60 60 0 0 0 ${cx + 42} ${cy - 46}" fill="none" stroke="${p.ink}" stroke-width="2.2" opacity="0.42" stroke-linecap="round"/>
      <text x="${cx}" y="${cy - 46}" text-anchor="middle" font-family="Songti SC, Georgia, serif" font-size="16" letter-spacing="3" fill="${p.ink}" opacity="0.82">${escapeXml(spec.topLegend || spec.origin.split('/')[0].trim())}</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="Songti SC, Georgia, serif" font-size="${spec.mainGlyph?.length > 2 ? 36 : 48}" font-weight="700" fill="${p.ink}" opacity="0.88">${escapeXml(spec.mainGlyph || spec.denomination)}</text>
      <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-family="Songti SC, Georgia, serif" font-size="${spec.mainGlyph?.length > 2 ? 36 : 48}" font-weight="700" fill="${p.hi}" opacity="0.45">${escapeXml(spec.mainGlyph || spec.denomination)}</text>
      <text x="${cx}" y="${cy + 62}" text-anchor="middle" font-family="Georgia, serif" font-size="17" letter-spacing="2" fill="${p.ink}" opacity="0.78">${escapeXml(spec.year)}</text>`;

  const holeCut = isCash
    ? `<mask id="hm-${spec.id}"><rect x="0" y="0" width="${s}" height="${s}" fill="white"/><rect x="${cx - 28}" y="${cy - 28}" width="56" height="56" rx="2" fill="black"/></mask>`
    : '';
  const groupMask = isCash ? `mask="url(#hm-${spec.id})"` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}">
  <defs>
    ${holeCut}
    <linearGradient id="${rimId}" x1="15%" y1="10%" x2="85%" y2="90%">
      <stop offset="0%" stop-color="${p.rimA}"/>
      <stop offset="50%" stop-color="${p.rimB}"/>
      <stop offset="100%" stop-color="${p.rimC}"/>
    </linearGradient>
    <radialGradient id="${gradId}" cx="36%" cy="32%" r="72%">
      <stop offset="0%" stop-color="${p.faceA}"/>
      <stop offset="55%" stop-color="${p.faceB}"/>
      <stop offset="100%" stop-color="${p.faceC}"/>
    </radialGradient>
  </defs>
  <g ${groupMask}>
    <circle cx="${cx}" cy="${cy}" r="127" fill="url(#${rimId})"/>
    <circle cx="${cx}" cy="${cy}" r="115" fill="url(#${gradId})"/>
    ${denticles.join('')}
    ${centerContent}
  </g>
</svg>`;
}

// 35 curated interleaved specimens spanning 18mm coins up to 64×46mm souvenir sheets.
// Items with `heroPng` bind to photographic PNG cutouts when present in DATA_ROOT/media/,
// otherwise falling back seamlessly to procedural museum SVG.
const SPECIMENS = [
  // Row 1
  {
    id: 'yuan-shikai-1914', catalogNo: 'MC-001', category: 'coin', subcategory: '机制银币',
    title: '民国三年袁世凯像壹圆银币', subtitle: '俗称“袁大头” · 三年造', year: '1914',
    origin: '中华民国 / 天津造币总厂', denomination: '壹圆', material: '银 89%、铜 11%（含银约 23.9g）',
    dimensionsMm: { diameter: 39, thickness: 2.4 }, shape: 'circle', tone: 'silver',
    condition: '美品（XF）· 自然包浆', heroPng: 'hero_yuan_shikai.png', mainGlyph: '壹圆', topLegend: '中华民国三年',
    description: '民国初年铸造最广、信誉最著的银元，正面镌袁世凯戎装左侧像与纪年，背面嘉禾环绕“壹圆”。此枚呈温润银灰包浆，内齿清晰。',
    provenance: '母亲旧藏 · 传家银币盒',
  },
  {
    id: 'monkey-stamp-1980', catalogNo: 'MC-002', category: 'stamp', subcategory: '生肖邮票',
    title: '庚申年（猴）特种邮票', subtitle: 'T.46 (1-1) · 首轮生肖开篇', year: '1980',
    origin: '中华人民共和国', denomination: '8 分', material: '影雕套印 · 白色邮票纸',
    dimensionsMm: { width: 26, height: 31, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票 · 原胶齿孔齐', heroPng: 'hero_monkey_stamp.png', motif: 'emblem',
    bg: '#c83e2b', accent: '#992b1d', accent2: '#e2bd6a', glyph: '猴', stampLabel: '庚申年',
    description: '中国发行的第一枚生肖邮票，原画由黄永玉执笔。朱红底色衬托雕刻细腻的金丝猴毛发质感，是家庭邮册中最受珍视的藏品之一。',
    provenance: '早期年册珍存',
  },
  {
    id: 'qing-dragon-1908', catalogNo: 'MC-003', category: 'coin', subcategory: '清代银币',
    title: '光绪三十四年造币总厂龙洋', subtitle: '大清银币 · 蟠龙纹库平七钱二分', year: '1908',
    origin: '大清帝国 / 天津造币总厂', denomination: '七钱二分', material: '银 90%、铜 10%',
    dimensionsMm: { diameter: 39, thickness: 2.5 }, shape: 'circle', tone: 'silver',
    condition: '极美品 · 深沉五彩老包浆', heroPng: 'hero_qing_dragon.png', mainGlyph: '龙洋', topLegend: '大清银币',
    description: '晚清度支部天津造币总厂铸造，蟠龙腾云逐珠，龙鳞起伏深峻，英汉双铭环列，具有鲜明的时代工艺印记。',
    provenance: '祖辈流传 · 原包浆保存',
  },
  {
    id: 'dunhuang-sheet-1980', catalogNo: 'MC-004', category: 'stamp', subcategory: '小型张',
    title: '敦煌壁画（飞天）小型张', subtitle: 'T.54M · 丝路石窟艺术', year: '1980',
    origin: '中华人民共和国', denomination: '2 元', material: '胶版多色精印 · 厚质纸',
    dimensionsMm: { width: 64, height: 46, thickness: 0.18 }, shape: 'rect', tone: 'paper',
    condition: '上品全品 · 四角尖挺', heroPng: 'hero_dunhuang_sheet.png', motif: 'pagoda',
    bg: '#e5d4b3', accent: '#7c4c2a', accent2: '#3f5f87', stampLabel: '敦煌壁画',
    description: '取材自莫高窟盛唐壁画飞天乐伎，矿彩赭石、石青与朱砂辉映，卷草莲纹边饰古雅庄重，幅面是常规邮票的两倍余。',
    provenance: '专题邮册 · 丝绸之路卷',
  },
  {
    id: 'fen-1-1955', catalogNo: 'MC-005', category: 'coin', subcategory: '流通硬币',
    title: '1955年壹分铝镁合金硬币', subtitle: '新中国首版流通铝分币', year: '1955',
    origin: '中华人民共和国', denomination: '1 分', material: '铝镁合金',
    dimensionsMm: { diameter: 18, thickness: 1.35 }, shape: 'circle', tone: 'aluminum',
    condition: '原光流转美品', mainGlyph: '1分', topLegend: '中国人民银行',
    description: '新中国最早发行的铝分币之一，直径仅 18 毫米、轻盈小巧，与银元并列于绒案上清晰展现真实的尺寸跨度。',
    provenance: '日常旧存 · 铁盒精选',
  },
  {
    id: 'guilin-stamp-1980', catalogNo: 'MC-006', category: 'stamp', subcategory: '风景邮票',
    title: '桂林山水 · 漓江帆影', subtitle: 'T.31 · 水墨设色横票', year: '1980',
    origin: '中华人民共和国', denomination: '8 分', material: '影写版 · 邮票纸',
    dimensionsMm: { width: 40, height: 30, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', heroPng: 'hero_guilin_stamp.png', motif: 'mountain',
    bg: '#ece8dc', accent: '#486b5e', accent2: '#d9c5a0', stampLabel: '桂林山水',
    description: '以淡墨青绿勾勒漓江两岸喀斯特奇峰与一叶竹筏，留白处水雾氤氲，充满东方山水画卷的宁静气息。',
    provenance: '母亲旅行纪念册',
  },
  {
    id: 'qianlong-cash-1736', catalogNo: 'MC-007', category: 'coin', subcategory: '古钱币',
    title: '乾隆通宝（宝泉局）方孔钱', subtitle: '清代古钱 · “乾隆”盛世铸', year: '1736–1795',
    origin: '清代 / 户部宝泉局', denomination: '制钱一文', material: '黄铜铸造 · 古绿锈包浆',
    dimensionsMm: { diameter: 24, thickness: 1.5 }, shape: 'cash-coin', tone: 'bronze',
    condition: '熟坑美锈 · 字口深峻', heroPng: 'hero_qianlong_cash.png', chars: ['乾', '隆', '通', '寶'],
    description: '外圆内方寓意天圆地方，居中方孔穿透可见黑色天鹅绒案面。铜质沉实，边郭齐整，字画间隐现自然古铜锈色。',
    provenance: '外婆压岁钱箱旧藏',
  },

  // Row 2
  {
    id: 'peony-stamp-1964', catalogNo: 'MC-008', category: 'stamp', subcategory: '花卉邮票',
    title: '牡丹特种邮票（洛阳红）', subtitle: '特61 (15-4) · 经典花卉系列', year: '1964',
    origin: '中华人民共和国', denomination: '8 分', material: '影写版 · 奶白票纸',
    dimensionsMm: { width: 30, height: 40, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品保存 · 色泽饱和', heroPng: 'hero_peony_stamp.png', motif: 'botanical',
    bg: '#f2ead9', accent: '#9e2e3d', accent2: '#d9767f', stampLabel: '牡丹',
    description: '根据田世光工笔花鸟原稿印制，花瓣层叠晕染红粉渐变，枝叶劲健，是新中国花卉邮票的典范之作。',
    provenance: '老集邮本原插',
  },
  {
    id: 'panda-gold-1995', catalogNo: 'MC-009', category: 'coin', subcategory: '贵金属币',
    title: '1995年熊猫 1 盎司精制金币', subtitle: '100 元面值 · .999 足金', year: '1995',
    origin: '中国金币总公司 / 沈阳造币厂', denomination: '100 元', material: '99.9% 纯金（31.103g）',
    dimensionsMm: { diameter: 32, thickness: 2.7 }, shape: 'circle', tone: 'gold',
    condition: '精制镜面（PF-69）', heroPng: 'hero_panda_gold.png', mainGlyph: '100元', topLegend: '1 oz Au .999',
    description: '采用喷砂与镜面工艺对比呈现大熊猫栖息竹林的毛发质感，金色光芒沉稳华贵，每年图案绝不重复。',
    provenance: '家庭金银纪念专柜',
  },
  {
    id: 'penny-black-1840', catalogNo: 'MC-010', category: 'stamp', subcategory: '古典邮票',
    title: '黑便士（Penny Black）古典票', subtitle: '1840 · 世界第一枚邮票', year: '1840',
    origin: '大不列颠及爱尔兰联合王国', denomination: '1d', material: '凹版雕刻 · 无齿皇冠水印纸',
    dimensionsMm: { width: 22, height: 26, thickness: 0.12 }, shape: 'rect', tone: 'paper',
    condition: '古典珍品 · 四边齐整（参考样）', heroPng: 'hero_penny_black.png', imperforate: true, motif: 'emblem',
    bg: '#1c1b19', accent: '#2e2b27', accent2: '#a89f90', glyph: 'V', stampLabel: 'ONE PENNY',
    description: '邮票史上的开山之作，维多利亚女王侧影衬以精密机雕花纹，幅面小巧（22×26 mm），四周为无齿手工裁剪边。',
    provenance: '海外邮展参考藏品',
  },
  {
    id: 'morgan-dollar-1921', catalogNo: 'MC-011', category: 'coin', subcategory: '外国银币',
    title: '1921年美国摩根自由女神银元', subtitle: 'Morgan Dollar · 费城铸', year: '1921',
    origin: '美利坚合众国', denomination: '$1', material: '银 90%、铜 10%（26.73g）',
    dimensionsMm: { diameter: 38.1, thickness: 2.4 }, shape: 'circle', tone: 'silver',
    condition: '原光微包浆（AU）', heroPng: 'hero_morgan_dollar.png', mainGlyph: '1$', topLegend: 'LIBERTY',
    description: '由乔治·摩根设计，正面自由女神头戴麦穗与棉花饰帽，1921 年为摩根银元经典重启铸造年份。',
    provenance: '海外交流旧藏',
  },
  {
    id: 'porcelain-stamp-1988', catalogNo: 'MC-012', category: 'stamp', subcategory: '文物邮票',
    title: '明代青花瓷瓶特种邮票', subtitle: '瓷器珍品 · 缠枝莲纹梅瓶', year: '1988',
    origin: '中华人民共和国', denomination: '20 分', material: '影写版 · 宣纸感纹理纸',
    dimensionsMm: { width: 28, height: 42, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品全品', heroPng: 'hero_porcelain_stamp.png', motif: 'porcelain',
    bg: '#f1eadb', accent: '#1e4078', accent2: '#88a2c9', stampLabel: '明青花梅瓶',
    description: '修长立式构图再现明代青花梅瓶典雅器型，釉色莹润，钴蓝缠枝莲纹层次分明，如微型馆藏图录。',
    provenance: '文物专题邮册',
  },
  {
    id: 'great-wall-1981', catalogNo: 'MC-013', category: 'coin', subcategory: '纪念流通币',
    title: '1981年长城壹圆铜镍币', subtitle: '第三套人民币金属币 · 典藏版', year: '1981',
    origin: '中华人民共和国 / 上海造币厂', denomination: '壹圆', material: '铜镍合金（70% 铜、30% 镍）',
    dimensionsMm: { diameter: 30, thickness: 1.9 }, shape: 'circle', tone: 'nickel',
    condition: '美品 · 币面光洁', heroPng: 'hero_great_wall_coin.png', mainGlyph: '壹圆', topLegend: '长城纪念',
    description: '巍峨长城蜿蜒于崇山峻岭之间，雕刻线面利落挺拔，是许多家庭记忆中最具代表性的“长城币”。',
    provenance: '家庭纪念币册',
  },
  {
    id: 'kangxi-cash-1662', catalogNo: 'MC-014', category: 'coin', subcategory: '古钱币',
    title: '康熙通宝（宝泉局）古铜钱', subtitle: '五帝钱之一 · 黄铜精铸', year: '1662–1722',
    origin: '清代 / 户部宝泉局', denomination: '制钱一文', material: '黄铜铸造',
    dimensionsMm: { diameter: 27, thickness: 1.55 }, shape: 'cash-coin', tone: 'bronze',
    condition: '上美品 · 老铜光泽', chars: ['康', '熙', '通', '寶'],
    description: '钱体厚重圆润，外郭阔大，书风端严劲健，属于流传至今仍常作为吉祥佩饰的经典康熙制钱。',
    provenance: '长辈旧藏',
  },

  // Row 3
  {
    id: 'crane-stamp-1979', catalogNo: 'MC-015', category: 'stamp', subcategory: '珍禽邮票',
    title: '丹顶鹤湿地珍禽邮票', subtitle: 'T.37 · 浅青天幕飞鹤', year: '1979',
    origin: '中华人民共和国', denomination: '8 分', material: '影写版 · 邮票纸',
    dimensionsMm: { width: 31, height: 39, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'crane',
    bg: '#dce5e2', accent: '#2f4949', accent2: '#cb4f3e', stampLabel: '丹顶鹤',
    description: '丹顶鹤展翅掠过暖日与苇塘，留白清朗疏阔，构图富有传统花鸟画的诗意神韵。',
    provenance: '自然专题邮册',
  },
  {
    id: 'sun-yat-sen-1934', catalogNo: 'MC-016', category: 'coin', subcategory: '机制银币',
    title: '民国二十三年“船洋”壹圆', subtitle: '孙中山像帆船银币 · 上海造', year: '1934',
    origin: '中华民国 / 中央造币厂', denomination: '壹圆', material: '银 88%、铜 12%',
    dimensionsMm: { diameter: 39, thickness: 2.4 }, shape: 'circle', tone: 'silver',
    condition: '极美品（XF+）', mainGlyph: '帆船', topLegend: '中华民国廿三年',
    description: '正面镌孙中山先生侧面像，背面双桅帆船乘风破浪，设计简练现代，是我国近代银元收官经典之一。',
    provenance: '家族银元收藏',
  },
  {
    id: 'huangshan-stamp-1963', catalogNo: 'MC-017', category: 'stamp', subcategory: '风景邮票',
    title: '黄山风景 · 迎客松云海', subtitle: '特57 · 经典水墨名山', year: '1963',
    origin: '中华人民共和国', denomination: '10 分', material: '影写版 · 邮票纸',
    dimensionsMm: { width: 42, height: 30, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '中上品 · 轻微岁月微黄', motif: 'mountain',
    bg: '#ebe4d6', accent: '#3d4c4a', accent2: '#d89d6a', stampLabel: '黄山云海',
    description: '取景奇松与层叠云海，浓淡墨色过渡层次细腻，尽显黄山奇崛雄秀之气。',
    provenance: '早期名胜邮册',
  },
  {
    id: 'jiao-5-1980', catalogNo: 'MC-018', category: 'coin', subcategory: '流通硬币',
    title: '1980年麦穗伍角黄铜币', subtitle: '长城套币系列 · 铜锌合金', year: '1980',
    origin: '中华人民共和国', denomination: '5 角', material: '铜 70%、锌 30%',
    dimensionsMm: { diameter: 26, thickness: 1.7 }, shape: 'circle', tone: 'brass',
    condition: '上品 · 淡金光泽', mainGlyph: '5角', topLegend: '中国人民银行',
    description: '与长城壹圆同套发行，金色黄铜温润亮丽，麦穗环纹精致耐看，是八十年代的温暖记忆。',
    provenance: '日常旧存',
  },
  {
    id: 'bronze-ding-stamp', catalogNo: 'MC-019', category: 'stamp', subcategory: '文物邮票',
    title: '商周青铜重器（司母戊鼎）', subtitle: '考古典藏 · 褐绿古意', year: '1982',
    origin: '中华人民共和国', denomination: '30 分', material: '影写版 · 邮票纸',
    dimensionsMm: { width: 32, height: 42, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'vessel',
    bg: '#e5e0d3', accent: '#486054', accent2: '#9a7e4a', stampLabel: '青铜方鼎',
    description: '青绿铜锈质感沉稳厚重，饕餮云雷纹在方寸票面间依然规整严密，散发古老礼器的庄重感。',
    provenance: '博物馆纪念套票',
  },
  {
    id: 'sovereign-gold-1912', catalogNo: 'MC-020', category: 'coin', subcategory: '外国金币',
    title: '1912年英国乔治五世索维林金币', subtitle: 'Half/Full Sovereign · 22K', year: '1912',
    origin: '大不列颠 · 伦敦皇家铸币厂', denomination: '£1', material: '22K 金（91.67% 纯金）',
    dimensionsMm: { diameter: 22.05, thickness: 1.52 }, shape: 'circle', tone: 'gold',
    condition: '极美品（AU）', mainGlyph: '£1', topLegend: 'GEORGIVS V',
    description: '经典的 22K 英国索维林金币，小巧致密却分量十足，与大直径银币对比尽显黄金材质密度魅力。',
    provenance: '家族纪念盒',
  },
  {
    id: 'calligraphy-stamp-1992', catalogNo: 'MC-021', category: 'stamp', subcategory: '书法邮票',
    title: '传统书法碑帖 · “和”字篇', subtitle: '宣纸底色 · 朱印小品', year: '1992',
    origin: '中华人民共和国', denomination: '50 分', material: '胶雕套印 · 特种纸',
    dimensionsMm: { width: 30, height: 40, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'calligraphy',
    bg: '#efe5d1', accent: '#756248', accent2: '#231f1b', glyph: '和', stampLabel: '翰墨和风',
    description: '取法行楷碑帖笔意，墨韵苍润厚实，右下角缀一方朱红篆印，简洁雅致。',
    provenance: '文化主题邮册',
  },

  // Row 4
  {
    id: 'panda-silver-1998', catalogNo: 'MC-022', category: 'coin', subcategory: '贵金属币',
    title: '1998年熊猫 1 盎司纪念银币', subtitle: '10 元面值 · .999 纯银', year: '1998',
    origin: '中国金币总公司', denomination: '10 元', material: '99.9% 纯银（31.103g）',
    dimensionsMm: { diameter: 40, thickness: 2.98 }, shape: 'circle', tone: 'silver',
    condition: '镜面未流通（BU）', mainGlyph: '10元', topLegend: '1 oz Ag .999',
    description: '40 毫米大直径银币，厚实压手，镜面底板折射柔和冷光，与 18 毫米铝分币相映成趣。',
    provenance: '年度珍藏系列',
  },
  {
    id: 'bridge-stamp-1985', catalogNo: 'MC-023', category: 'stamp', subcategory: '建筑邮票',
    title: '古石拱桥 · 江南水乡', subtitle: 'J.114 · 横式风景纪念票', year: '1985',
    origin: '中华人民共和国', denomination: '8 分', material: '影写版 · 邮票纸',
    dimensionsMm: { width: 44, height: 30, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品全品', motif: 'bridge',
    bg: '#e5e9e8', accent: '#586266', accent2: '#7a9696', stampLabel: '江南石桥',
    description: '半圆拱桥倒映碧波之中，构图对称清朗，记录了水乡石桥历久弥新的匠心工艺。',
    provenance: '古建专题册',
  },
  {
    id: 'kaiyuan-cash-621', catalogNo: 'MC-024', category: 'coin', subcategory: '古钱币',
    title: '唐代开元通宝青铜古钱', subtitle: '隶书欧体 · 中国方孔钱典范', year: '621+',
    origin: '唐代', denomination: '一文', material: '青铜铸造',
    dimensionsMm: { diameter: 25, thickness: 1.4 }, shape: 'cash-coin', tone: 'bronze',
    condition: '传世美品 · 沉稳包浆', chars: ['開', '元', '通', '寶'],
    description: '唐高祖武德四年开铸，“开元通宝”开创千年“通宝”钱制，四字庄重大气，传世历千余年。',
    provenance: '古玩市场淘藏',
  },
  {
    id: 'plum-blossom-1985', catalogNo: 'MC-025', category: 'stamp', subcategory: '花卉邮票',
    title: '梅花特种邮票 · 绛梅迎春', subtitle: 'T.103 · 傲雪暗香', year: '1985',
    origin: '中华人民共和国', denomination: '8 分', material: '影写版 · 洁白票纸',
    dimensionsMm: { width: 27, height: 38, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'botanical',
    bg: '#ece8df', accent: '#a42d3a', accent2: '#d2626d', stampLabel: '绛梅',
    description: '疏影横斜、暗香浮动，枝干铁划银钩，寒梅红蕊点亮清冷素净的宣纸留白。',
    provenance: '四君子花草册',
  },
  {
    id: 'copper-10-cash-1906', catalogNo: 'MC-026', category: 'coin', subcategory: '清代铜元',
    title: '光绪丙午大清铜币当制钱十文', subtitle: '户部造 · 紫铜温润包浆', year: '1906',
    origin: '大清帝国 / 户部造币厂', denomination: '十文', material: '紫铜（红铜）',
    dimensionsMm: { diameter: 28, thickness: 1.8 }, shape: 'circle', tone: 'copper',
    condition: '上品 · 红褐色巧克力包浆', mainGlyph: '十文', topLegend: '大清铜币',
    description: '铜色沉郁温热，中央珠圈清晰饱满，是晚清从方孔铸钱迈向现代机制铜元的见证。',
    provenance: '祖辈铜钱盒旧藏',
  },
  {
    id: 'taiwan-orchid-1990', catalogNo: 'MC-027', category: 'stamp', subcategory: '花卉邮票',
    title: '空谷幽兰 · 素心建兰', subtitle: '植物志系列 · 清雅绿调', year: '1990',
    origin: '中国', denomination: '20 分', material: '胶版精印',
    dimensionsMm: { width: 30, height: 40, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'botanical',
    bg: '#eaeee6', accent: '#4f7350', accent2: '#9ab389', stampLabel: '幽兰',
    description: '柔韧兰叶交错舒展，素白幽花静静吐蕊，色调温和平静，适合细品线条韵律。',
    provenance: '植物花卉邮册',
  },
  {
    id: 'commemorative-medal-45', catalogNo: 'MC-028', category: 'coin', subcategory: '大章纪念币',
    title: '馆藏特展青铜大纪念章', subtitle: '高浮雕博物馆大章 · 45mm', year: '1999',
    origin: '纪念铸造厂', denomination: '纪念章', material: '精铸青铜 · 复古做旧',
    dimensionsMm: { diameter: 45, thickness: 3.4 }, shape: 'circle', tone: 'bronze',
    condition: '高浮雕原盒品', mainGlyph: '典藏', topLegend: 'MUSEUM MEDAL',
    description: '展案中直径与厚度最大的一枚圆形金属大章（45 mm），厚重质感在 3D 微微转动时尤为突出。',
    provenance: '特展留念',
  },

  // Row 5
  {
    id: 'west-lake-stamp-1989', catalogNo: 'MC-029', category: 'stamp', subcategory: '风景邮票',
    title: '杭州西湖 · 断桥残雪', subtitle: 'T.144 · 湖光塔影', year: '1989',
    origin: '中华人民共和国', denomination: '10 分', material: '影写版',
    dimensionsMm: { width: 42, height: 30, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'bridge',
    bg: '#e8edf2', accent: '#4f5d6b', accent2: '#9fb0be', stampLabel: '西湖断桥',
    description: '青灰远山衬托静谧湖面与残雪拱桥，清凉色调与周围暖色古钱形成柔和层次对比。',
    provenance: '江南游记纪念',
  },
  {
    id: 'silver-50-fen-1914', catalogNo: 'MC-030', category: 'coin', subcategory: '机制银毫',
    title: '中华民国中圆银毫（五角）', subtitle: '辅币银元 · 小巧精致', year: '1914',
    origin: '中华民国', denomination: '中圆', material: '银 70%、铜 30%',
    dimensionsMm: { diameter: 31, thickness: 1.9 }, shape: 'circle', tone: 'silver',
    condition: '上品 · 均匀老包浆', mainGlyph: '中圆', topLegend: '中华民国',
    description: '作为壹圆主币的半元辅币，直径 31 毫米，线条秀气清晰，银光柔和典雅。',
    provenance: '老银币套组',
  },
  {
    id: 'temple-heaven-stamp', catalogNo: 'MC-031', category: 'stamp', subcategory: '建筑邮票',
    title: '北京古建 · 祈年殿三重檐', subtitle: '建筑名迹 · 朱蓝金彩', year: '1986',
    origin: '中华人民共和国', denomination: '20 分', material: '影雕套印',
    dimensionsMm: { width: 31, height: 42, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品全品', motif: 'pagoda',
    bg: '#e2e9ef', accent: '#274b78', accent2: '#9e3528', stampLabel: '祈年殿',
    description: '三重宝蓝琉璃瓦檐在湛蓝晴空下巍然屹立，丹陛白栏井然有序，建筑对称之美尽现。',
    provenance: '北京纪念邮册',
  },
  {
    id: 'japanese-500-yen', catalogNo: 'MC-032', category: 'coin', subcategory: '外国硬币',
    title: '平成时期五百円镍黄铜币', subtitle: '桐花纹 · 日本经典高面额硬币', year: '2000',
    origin: '日本 / 造币局', denomination: '¥500', material: '镍黄铜',
    dimensionsMm: { diameter: 26.5, thickness: 1.81 }, shape: 'circle', tone: 'brass',
    condition: '流通上品', mainGlyph: '500', topLegend: '日本国',
    description: '色泽柔和如香槟金，手感沉甸甸，正面桐花叶脉浮雕细致，记录了一次难忘的家庭旅途。',
    provenance: '旅行钱包留念',
  },
  {
    id: 'lute-stamp-mini', catalogNo: 'MC-033', category: 'stamp', subcategory: '纪念邮票',
    title: '丝路古乐 · 菱纹小票', subtitle: '特种小型票 · 赭金暖调', year: '1991',
    origin: '中华人民共和国', denomination: '15 分', material: '影写版',
    dimensionsMm: { width: 25, height: 32, thickness: 0.13 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'calligraphy',
    bg: '#ecdfc6', accent: '#8e6233', accent2: '#5c3318', glyph: '乐', stampLabel: '丝路古乐',
    description: '小巧方正的古典乐章票面，赭金纹饰暖润内敛，排布于案面末行亦平衡典雅。',
    provenance: '艺术专题册',
  },
  {
    id: 'euro-2-coin', catalogNo: 'MC-034', category: 'coin', subcategory: '外国双色币',
    title: '欧元 2 欧纪念流通硬币', subtitle: '欧洲银金双环工艺', year: '2008',
    origin: '欧元区', denomination: '€2', material: '外环铜镍 · 内芯镍黄铜',
    dimensionsMm: { diameter: 25.75, thickness: 2.2 }, shape: 'circle', tone: 'nickel',
    condition: '流通美品', mainGlyph: '€2', topLegend: 'EURO',
    description: '经典双金属镶嵌工艺，冷调外环与暖调内芯交相呼应，体现当代造币精度。',
    provenance: '旅欧纪念零钱',
  },
  {
    id: 'phoenix-seal-stamp', catalogNo: 'MC-035', category: 'stamp', subcategory: '贺岁邮票',
    title: '岁朝清供 · “福”字朱砂票', subtitle: '新春佳节 · 金红喜庆', year: '1996',
    origin: '中华人民共和国', denomination: '50 分', material: '影写套金',
    dimensionsMm: { width: 28, height: 36, thickness: 0.14 }, shape: 'rect', tone: 'paper',
    condition: '上品新票', motif: 'calligraphy',
    bg: '#9c2d23', accent: '#e3be68', accent2: '#f7e5b8', glyph: '福', stampLabel: '岁朝迎福',
    description: '暗绛红底色衬托烫金楷书“福”字，内敛端庄而不张扬，为整张典藏陈列案添上一抹温暖收笔。',
    provenance: '妈妈新春压册珍藏',
  },
];

function main() {
  const config = resolveConfig(process.argv.slice(2), process.env);

  // Strict Method-in-Cloud / Data-at-Local safety check
  const relToRepo = path.relative(config.repoRoot, config.dataRoot);
  if (!relToRepo.startsWith('..') && !path.isAbsolute(relToRepo)) {
    console.error(
      `拒绝写入：DATA_ROOT (${config.dataRoot}) 位于 Git 仓库内！请配置外部目录。`
    );
    process.exit(1);
  }

  fs.mkdirSync(config.mediaDir, { recursive: true });
  fs.mkdirSync(config.cacheDir, { recursive: true });

  let heroPngCount = 0;
  let svgCount = 0;

  const items = SPECIMENS.map((spec) => {
    const heroPath = spec.heroPng ? path.join(config.mediaDir, spec.heroPng) : null;
    let imageFile;

    if (heroPath && fs.existsSync(heroPath)) {
      imageFile = spec.heroPng;
      heroPngCount += 1;
    } else {
      imageFile = `${spec.id}.svg`;
      const svgContent =
        spec.category === 'coin' ? generateCoinSvg(spec) : generateStampSvg(spec);
      fs.writeFileSync(path.join(config.mediaDir, imageFile), svgContent, 'utf8');
      svgCount += 1;
    }

    return {
      id: spec.id,
      catalogNo: spec.catalogNo,
      category: spec.category,
      subcategory: spec.subcategory,
      title: spec.title,
      subtitle: spec.subtitle,
      year: spec.year,
      origin: spec.origin,
      denomination: spec.denomination,
      material: spec.material,
      dimensionsMm: spec.dimensionsMm,
      shape: spec.shape,
      tone: spec.tone,
      condition: spec.condition,
      description: spec.description,
      provenance: spec.provenance,
      image: imageFile,
      backImage: null,
    };
  });

  const manifest = {
    title: '母亲的珍藏',
    subtitle: '邮票与钱币陈列案',
    description:
      '涵盖清代至当代经典银币、古方孔钱、金币、长城币与中外珍邮共 35 件演示藏品（按真实毫米比例陈列）。后续可通过 Google Drive 文件夹直接替换。',
    items,
  };

  fs.writeFileSync(config.manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(
    `已生成 ${items.length} 件演示藏品至 ${config.dataRoot} (实拍抠图 PNG: ${heroPngCount}, 精绘 SVG: ${svgCount})`
  );
}

main();
