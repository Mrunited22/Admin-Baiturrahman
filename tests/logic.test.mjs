import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPaths, applySummaryDelta, canonicalYoutubeUrl, computeSummary, diffPaths,
  dateInputValue, dateTimeLocalValue, effectiveFeatures, estimateBytes, explicitFeaturePaths, extractEmbedSrc, FEATURE_KEYS, firestoreDate, mergeConfig,
  normalizeBanner, normalizeEvent, normalizeFridayOfficer, openingDelta, publicInfaqDescription,
  publicTxDescription, storedUrlError, txDelta, validImageSource, validStoredUrl, youtubeId,
} from '../src/logic.ts';

const config = {
  finance: { funds: [
    { id: 'operasional', name: 'Operasional', openingBalance: 1000 },
    { id: 'pembangunan', name: 'Pembangunan', openingBalance: 0 },
    { id: 'sosial', name: 'Sosial', openingBalance: 0 },
  ] },
};
const tx = (over) => ({
  id: 't', type: 'income', fundId: 'operasional', amount: 500,
  date: '2026-12-10', status: 'posted', source: 'manual', description: 'x', ...over,
});

test('tanggal Firestore: Timestamp/seconds/string/null jadi string formulir aman', () => {
  const seedStart = new Date('2027-01-01T11:00:00.000Z'); // 19.00 Asia/Makassar
  const timestamp = { toDate: () => seedStart, seconds: Math.floor(seedStart.getTime() / 1000), nanoseconds: 0 };
  assert.equal(dateTimeLocalValue(timestamp), '2027-01-01T19:00');
  assert.equal(dateTimeLocalValue({ seconds: timestamp.seconds, nanoseconds: 0 }), '2027-01-01T19:00');
  assert.equal(dateTimeLocalValue({ _seconds: timestamp.seconds, _nanoseconds: 0 }), '2027-01-01T19:00');
  assert.equal(dateTimeLocalValue('2027-01-01T11:00:00.000Z'), '2027-01-01T19:00');
  // String lokal hasil simpan admin tidak digeser zona waktu.
  assert.equal(dateTimeLocalValue('2026-12-25T19:45'), '2026-12-25T19:45');
  assert.equal(dateInputValue('2026-12-25'), '2026-12-25');
  // Batas hari mengikuti zona masjid, bukan UTC.
  assert.equal(dateInputValue({ seconds: Math.floor(Date.parse('2026-12-25T16:30:00Z') / 1000) }), '2026-12-26');
  for (const bad of [null, undefined, '', 'bukan tanggal', '2026-02-31', { seconds: 'x' }, { toDate: () => { throw new Error('rusak'); } }]) {
    assert.equal(dateInputValue(bad), '');
    assert.equal(dateTimeLocalValue(bad), '');
  }
  assert.equal(firestoreDate(null), null);

  const event = normalizeEvent({
    id: 'contoh-kajian', mosqueId: 'masjid-pilot', title: 'Contoh Kajian Rutin',
    startsAt: timestamp, endsAt: { seconds: timestamp.seconds + 3600 },
    recurrence: 'weekly', category: 'kajian', isActive: true,
  });
  assert.equal(event.startsAt, '2027-01-01T19:00');
  assert.equal(event.endsAt, '2027-01-01T20:00');
  // Regresi crash menu Jadwal: sort string tidak lagi menyentuh Timestamp.
  assert.deepEqual([event, { ...event, id: 'awal', startsAt: '2026-12-25T19:45' }]
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((e) => e.id), ['awal', 'contoh-kajian']);

  const banner = normalizeBanner({ id: 'b', title: 'Poster', startsAt: null, endsAt: timestamp, sortOrder: '2', isActive: true });
  assert.equal(banner.startsAt, '');
  assert.equal(banner.endsAt, '2027-01-01');
  assert.equal(banner.sortOrder, 2);

  const officer = normalizeFridayOfficer({ id: 'o', date: timestamp, khatib: 'Khatib Contoh' });
  assert.equal(officer.date, '2027-01-01');
  assert.equal(normalizeFridayOfficer({ id: 'o2', date: '2027-01-08' }).date, '2027-01-08');
});

test('summary: hitung penuh + delta dua bendahara tidak saling menimpa', () => {
  const base = computeSummary(config, [tx({})], [{ status: 'pending' }], 'masjid-pilot', '2026-12');
  assert.equal(base.balances.operasional, 1500);
  assert.equal(base.monthIncome, 500);
  assert.equal(base.pendingInfaqCount, 1);
  // Bendahara A dan B sama-sama berangkat dari base; delta B diterapkan ke hasil A.
  const afterA = applySummaryDelta(base, txDelta(tx({ amount: 200 }), 1), '2026-12');
  const afterB = applySummaryDelta(afterA, txDelta(tx({ type: 'expense', amount: 300 }), 1), '2026-12');
  assert.equal(afterB.balances.operasional, 1400);
  assert.equal(afterB.monthIncome, 700);
  assert.equal(afterB.monthExpense, 300);
  assert.equal(afterB.totalBalance, 1400);
});

test('summary: bulan berganti, void bulan lama hanya geser saldo', () => {
  const dec = computeSummary(config, [tx({})], [], 'm', '2026-12');
  const jan = applySummaryDelta(dec, txDelta(tx({}), -1), '2027-01');
  assert.equal(jan.balances.operasional, 1000);
  assert.equal(jan.monthIncome, 0); // bukan -500, bukan sisa Desember
  assert.equal(jan.monthKey, '2027-01');
  // Setujui infaq tanggal lama di bulan baru: saldo naik, total bulan ini tidak.
  const approved = applySummaryDelta(jan, { ...txDelta(tx({ amount: 700 }), 1), pendingDelta: -1 }, '2027-01');
  assert.equal(approved.balances.operasional, 1700);
  assert.equal(approved.monthIncome, 0);
  assert.equal(approved.pendingInfaqCount, 0); // tidak minus
});

test('summary: saldo awal berubah = delta selisih', () => {
  const base = computeSummary(config, [tx({})], [], 'm', '2026-12');
  const delta = openingDelta(config, [
    { id: 'operasional', name: 'Operasional', openingBalance: 2500 },
    { id: 'pembangunan', name: 'Pembangunan', openingBalance: 100 },
    { id: 'sosial', name: 'Sosial', openingBalance: 0 },
  ]);
  const next = applySummaryDelta(base, delta, '2026-12');
  assert.equal(next.balances.operasional, 3000);
  assert.equal(next.balances.pembangunan, 100);
  assert.equal(next.openingBalances.operasional, 2500);
  assert.equal(openingDelta(config, config.finance.funds), null);
});

test('sanitizer URL: https wajib, data URI gambar boleh', () => {
  assert.equal(validStoredUrl('https://contoh.id/x'), true);
  assert.equal(validStoredUrl('http://contoh.id/x'), false);
  assert.equal(validStoredUrl(''), true);
  assert.equal(validImageSource('data:image/jpeg;base64,abcd', 100), true);
  assert.equal(validImageSource('http://contoh.id/a.jpg', 100), false);
  assert.equal(storedUrlError({ profile: { mapsUrl: 'http://x' } }), 'Link harus diawali https://');
  assert.equal(storedUrlError({ profile: { photoUrl: 'data:image/png;base64,abcd' } }), '');
  assert.equal(storedUrlError({ services: [{ url: 'javascript:alert(1)' }] }), 'Link harus diawali https://');
  assert.equal(storedUrlError({ content: { youtubeVideos: [{ url: 'https://www.youtube.com/watch?v=abc' }] } }), '');
});

test('catatan donatur tidak bocor ke publik', () => {
  assert.equal(publicInfaqDescription(''), 'Infaq jamaah');
  assert.equal(publicInfaqDescription('  Infaq Jumat  '), 'Infaq Jumat');
  const infaqTx = tx({ source: 'infaq', description: 'catatan rahasia donatur' });
  assert.equal(publicTxDescription(infaqTx), 'Infaq jamaah');
  assert.equal(publicTxDescription({ ...infaqTx, publicDescription: 'Infaq Jumat' }), 'Infaq Jumat');
  assert.equal(publicTxDescription(tx({ description: 'Kotak amal' })), 'Kotak amal');
});

test('youtube: semua varian + iframe jadi bentuk seragam', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&t=10s`,
    `https://youtu.be/${id}?si=xyz`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `https://www.youtube.com/live/${id}`,
  ]) {
    assert.equal(youtubeId(url), id, url);
    assert.equal(canonicalYoutubeUrl(url), `https://www.youtube.com/watch?v=${id}`, url);
  }
  assert.equal(canonicalYoutubeUrl(`https://www.youtube.com/shorts/${id}`),
    `https://www.youtube.com/shorts/${id}`);
  const iframe = `<iframe width="560" src="https://www.youtube.com/embed/${id}" title="x" allowfullscreen></iframe>`;
  assert.equal(extractEmbedSrc(iframe), `https://www.youtube.com/embed/${id}`);
  assert.equal(canonicalYoutubeUrl(iframe), `https://www.youtube.com/watch?v=${id}`);
  assert.equal(canonicalYoutubeUrl('https://contoh.id/video'), '');
});

test('mergeConfig dalam + diff dot-path parsial', () => {
  const base = { profile: { name: 'A', photoUrl: 'data:image/jpeg;base64,xyz' }, content: { announcement: '', youtubeVideos: [1] }, finance: { funds: [] } };
  const merged = mergeConfig(base, { profile: { name: 'B' } });
  assert.equal(merged.profile.name, 'B');
  assert.equal(merged.profile.photoUrl, 'data:image/jpeg;base64,xyz'); // tidak hilang
  assert.deepEqual(merged.content.youtubeVideos, [1]);

  const next = { ...merged, content: { announcement: 'Halo', youtubeVideos: [2] } };
  assert.deepEqual(diffPaths(merged, next, { exclude: ['content.youtubeVideos'] }),
    { 'content.announcement': 'Halo' });
  assert.deepEqual(diffPaths(merged, next, { only: ['content.youtubeVideos'] }),
    { 'content.youtubeVideos': [2] });
  assert.deepEqual(applyPaths(merged, { 'content.announcement': 'Halo' }).content.announcement, 'Halo');
  assert.ok(estimateBytes({ a: 'é' }) > JSON.stringify({ a: 'é' }).length - 1);
});

test('featuresVersion: false lama contoh tidak menyembunyikan, false admin dihormati', () => {
  const old = { featuresVersion: 0, features: { poster: true, youtube: false, services: false } };
  const effective = effectiveFeatures(old);
  assert.equal(effective.youtube, true);
  assert.equal(effective.services, true);
  // Simpan migrasi dari config lama: versi 1 + semua flag eksplisit true.
  const paths = explicitFeaturePaths(old);
  assert.equal(paths.featuresVersion, 1);
  for (const k of FEATURE_KEYS) assert.equal(paths[`features.${k}`], true, k);
  // Formulir admin ditandai versi 1: false pilihan admin ikut tertulis.
  const chosen = explicitFeaturePaths({ featuresVersion: 1, features: { ...effective, youtube: false } });
  assert.equal(chosen['features.youtube'], false);
  assert.equal(chosen['features.poster'], true);
  assert.equal(effectiveFeatures({ featuresVersion: 1, features: { youtube: false } }).youtube, false);
});

test('summary: updatedBy/updatedAt penulis lama tidak terbawa delta', () => {
  const stale = { ...computeSummary(config, [], [], 'm', '2026-12'), updatedBy: 'penulis-lama', updatedAt: 'lama' };
  const next = applySummaryDelta(stale, txDelta(tx({}), 1), '2026-12');
  assert.equal('updatedBy' in next, false);
  assert.equal('updatedAt' in next, false);
});

test('keterangan publik maks 500 huruf', () => {
  const long = tx({ description: 'a'.repeat(900) });
  assert.equal(publicTxDescription(long).length, 500);
  assert.equal(publicTxDescription({ ...long, publicDescription: 'b'.repeat(900) }).length, 500);
});

import {
  canDeleteContentItem, canEditContentItem, menusForRole, normalizeThemePreset, THEME_PRESETS,
} from '../src/logic.ts';

test('menu per jabatan: bendahara hanya Beranda+Kas, humas tanpa Kas/Akun/Cadangan', () => {
  assert.deepEqual(menusForRole('bendahara'), ['dashboard', 'kas']);
  assert.deepEqual(menusForRole('humas'),
    ['dashboard', 'foto', 'jadwal', 'poster', 'video', 'layanan', 'pengurus']);
  assert.deepEqual(menusForRole('remaja'), ['dashboard', 'jadwal', 'poster']);
  assert.equal(menusForRole('admin').length, 10);
  assert.ok(!menusForRole('bendahara').includes('video'));
});

test('tema: 5 preset persis, emerald-gold lama jadi zamrud', () => {
  assert.deepEqual(THEME_PRESETS.map((p) => p.id),
    ['zamrud', 'navy-emas', 'teal', 'coklat-hangat', 'ungu-lembut']);
  assert.equal(normalizeThemePreset('emerald-gold'), 'zamrud');
  assert.equal(normalizeThemePreset('navy-emas'), 'navy-emas');
  assert.equal(normalizeThemePreset('merah-bebas'), 'zamrud');
  assert.equal(normalizeThemePreset(''), 'zamrud');
  assert.equal(normalizeThemePreset(undefined), 'zamrud');
});

test('draft remaja: hanya draft sendiri, tidak bisa hapus/tayangkan', () => {
  const own = { isActive: false, createdBy: 'remaja-1' };
  const other = { isActive: false, createdBy: 'humas-1' };
  const live = { isActive: true, createdBy: 'remaja-1' };
  assert.equal(canEditContentItem('remaja', own, 'remaja-1'), true);
  assert.equal(canEditContentItem('remaja', other, 'remaja-1'), false);
  assert.equal(canEditContentItem('remaja', live, 'remaja-1'), false);
  assert.equal(canEditContentItem('humas', live, 'humas-1'), true);
  assert.equal(canDeleteContentItem('remaja'), false);
  assert.equal(canDeleteContentItem('bendahara'), false);
  assert.equal(canDeleteContentItem('admin'), true);
});
