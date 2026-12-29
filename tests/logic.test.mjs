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
    ['dashboard', 'foto', 'jadwal', 'poster', 'sekretariat', 'inventaris', 'galeri',
      'video', 'layanan', 'perpustakaan', 'notifikasi', 'pengurus']);
  assert.deepEqual(menusForRole('remaja'), ['dashboard', 'jadwal', 'poster', 'galeri']);
  assert.equal(menusForRole('admin').length, 15);
  assert.ok(!menusForRole('bendahara').includes('video'));
  // Menu baru tidak untuk bendahara; sekretariat/inventaris bukan remaja.
  for (const menu of ['sekretariat', 'inventaris', 'galeri', 'perpustakaan', 'notifikasi']) {
    assert.ok(!menusForRole('bendahara').includes(menu), menu);
  }
  assert.ok(!menusForRole('remaja').includes('sekretariat'));
  assert.ok(!menusForRole('remaja').includes('inventaris'));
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

import {
  applyLoan, applyReturn, borrowedQtyOf, BUILTIN_LETTER_TEMPLATES,
  DEFAULT_LETTER_NUMBER_FORMAT, formatIndonesianDate, formatLetterNumber,
  GALLERY_VISIBLE_LIMIT, galleryOverLimit, galleryVisibleCount,
  inventoryAvailable, inventoryStatus, letterKindCode, nextLetterSeq,
  normalizeGalleryItem, normalizeInventoryItem, normalizeLetter,
  remainingPlaceholders, renderLetterTemplate, romanMonth, validateLoan,
  visibleGalleryFor,
} from '../src/logic.ts';

test('nomor surat: format placeholder + bulan Romawi + urut 3 digit', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(romanMonth),
    ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']);
  assert.equal(romanMonth(0), '');
  assert.equal(romanMonth(13), '');
  assert.equal(formatLetterNumber(DEFAULT_LETTER_NUMBER_FORMAT, 1, '2026-12-27'),
    '001/SK/XII/2026');
  assert.equal(formatLetterNumber('{nomor}/{kode}/{bulan}/{tahun}', 7, '2027-01-05', 'UND'),
    '007/UND/I/2027');
  assert.equal(formatLetterNumber('{nomor}/{kode}/{bulan}/{tahun}', 1234, '2027-06-05', 'PHBI'),
    '1234/PHBI/VI/2027');
  // Format kosong memakai bawaan; placeholder asing dibiarkan.
  assert.equal(formatLetterNumber('', 3, '2026-03-01'), '003/SK/III/2026');
  assert.equal(formatLetterNumber('{nomor}-{asing}', 3, '2026-03-01'), '003-{asing}');
  assert.equal(letterKindCode('undangan-rapat'), 'UND');
  assert.equal(letterKindCode('panitia-phbi'), 'PHBI');
  assert.equal(letterKindCode('custom'), 'UMUM');
  assert.equal(letterKindCode('bebas'), 'UMUM');
});

test('counter surat: naik +1 tahun sama, reset tahun lebih baru, tahun lama ditolak', () => {
  assert.equal(nextLetterSeq(null, 2026), 1);
  assert.equal(nextLetterSeq({ year: 0, lastSeq: 0 }, 2026), 1);
  assert.equal(nextLetterSeq({ year: 2026, lastSeq: 41 }, 2026), 42);
  assert.equal(nextLetterSeq({ year: 2026, lastSeq: 41 }, 2027), 1);
  // Rules menolak counter mundur: surat tahun lama tidak diberi nomor.
  assert.equal(nextLetterSeq({ year: 2027, lastSeq: 1 }, 2026), 0);
});

test('template surat: 5 bawaan + placeholder diganti dari field form', () => {
  assert.deepEqual(BUILTIN_LETTER_TEMPLATES.map((t) => t.key),
    ['undangan-rapat', 'surat-keputusan', 'permohonan', 'keterangan', 'panitia-phbi']);
  const rendered = renderLetterTemplate(
    'Mengundang {nama} pada {tanggal} di {tempat} untuk {keperluan}.',
    { nama: 'Pak RT', tanggal: '2026-12-27', tempat: 'Aula Masjid', keperluan: 'rapat DKM' },
  );
  assert.equal(rendered,
    'Mengundang Pak RT pada 27 Desember 2026 di Aula Masjid untuk rapat DKM.');
  assert.equal(formatIndonesianDate('2027-01-05'), '5 Januari 2027');
  assert.equal(formatIndonesianDate('2026-02-31'), '');
  // Field kosong: placeholder tetap terlihat, bukan hilang diam-diam.
  const partial = renderLetterTemplate('Kepada {nama} di {tempat}.', { nama: 'Bu RT' });
  assert.equal(partial, 'Kepada Bu RT di {tempat}.');
  assert.deepEqual(remainingPlaceholders(partial), ['{tempat}']);
  assert.deepEqual(remainingPlaceholders(rendered), []);
  for (const t of BUILTIN_LETTER_TEMPLATES) {
    assert.ok(t.body.includes('{nama}'), t.key);
    assert.ok(t.subject && t.kode, t.key);
  }
});

test('inventaris: status, ketersediaan, validasi pinjam, riwayat', () => {
  const item = {
    id: 'inv-1', mosqueId: 'masjid-pilot', name: 'Kursi', qty: 50,
    condition: 'baik', location: 'Gudang', photoUrl: '', note: '',
    borrowedQty: 10,
    loans: [
      { id: 'l1', borrower: 'Pak RT', qty: 10, date: '2026-12-20', returnedDate: '' },
      { id: 'l2', borrower: 'Remaja', qty: 20, date: '2026-12-10', returnedDate: '2026-12-11' },
    ],
  };
  assert.equal(borrowedQtyOf(item.loans), 10);
  assert.equal(inventoryAvailable(item), 40);
  assert.equal(inventoryStatus(item), 'dipinjam');
  assert.equal(inventoryStatus({ borrowedQty: 0 }), 'tersedia');
  assert.equal(inventoryAvailable({ qty: 2, borrowedQty: 5 }), 0); // tidak negatif

  assert.equal(validateLoan(item, 'Bu RT', 40), '');
  assert.match(validateLoan(item, 'Bu RT', 41), /tersedia \(40\)/);
  assert.match(validateLoan(item, '', 1), /peminjam/i);
  assert.match(validateLoan(item, 'Bu RT', 0), /minimal 1/);
  assert.match(validateLoan({ qty: 1, borrowedQty: 1 }, 'Bu RT', 1), /tidak tersedia/);

  const borrowed = applyLoan(item,
    { id: 'l3', borrower: 'Bu RT', qty: 5, date: '2026-12-27', returnedDate: '' });
  assert.equal(borrowed.borrowedQty, 15);
  assert.equal(inventoryAvailable(borrowed), 35);
  const returned = applyReturn(borrowed, 'l1', '2026-12-28');
  assert.equal(returned.borrowedQty, 5);
  assert.equal(returned.loans.find((l) => l.id === 'l1').returnedDate, '2026-12-28');
  // Kembali dua kali tidak mengubah apa-apa.
  assert.equal(applyReturn(returned, 'l1', '2026-12-29').borrowedQty, 5);

  // Normalisasi: borrowedQty dihitung ulang dari riwayat, tanggal aman.
  const normalized = normalizeInventoryItem({
    ...item, borrowedQty: 999, condition: 'aneh',
    loans: [{ id: 'l9', borrower: 'X', qty: 3, date: { seconds: 1798761600 }, returnedDate: null }],
  });
  assert.equal(normalized.borrowedQty, 3);
  assert.equal(normalized.condition, 'baik');
  assert.match(normalized.loans[0].date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(normalized.loans[0].returnedDate, '');
});

test('galeri: batas peringatan 30 foto tampil + draft remaja hanya miliknya', () => {
  const photo = (i, over = {}) => ({
    id: `g${i}`, mosqueId: 'masjid-pilot', title: `Foto ${i}`, date: '2026-12-27',
    thumbUrl: '', photoUrl: '', isActive: true, showOnTv: false,
    status: 'approved', createdBy: 'humas-1', ...over,
  });
  const at30 = Array.from({ length: GALLERY_VISIBLE_LIMIT }, (_, i) => photo(i));
  assert.equal(galleryVisibleCount(at30), 30);
  assert.equal(galleryOverLimit(at30), false);
  const at31 = [...at30, photo(31)];
  assert.equal(galleryOverLimit(at31), true);
  // Draft dan foto sembunyi tidak dihitung tampil.
  assert.equal(galleryVisibleCount([
    ...at30,
    photo(40, { status: 'draft', isActive: false }),
    photo(41, { isActive: false }),
  ]), 30);

  const mixed = [
    photo(1),
    photo(2, { status: 'draft', isActive: false, createdBy: 'remaja-1' }),
    photo(3, { status: 'draft', isActive: false, createdBy: 'remaja-2' }),
    photo(4, { status: 'approved', createdBy: 'remaja-1' }),
  ];
  assert.deepEqual(visibleGalleryFor('remaja', mixed, 'remaja-1').map((g) => g.id), ['g2']);
  assert.equal(visibleGalleryFor('humas', mixed, 'humas-1').length, 4);
  assert.equal(visibleGalleryFor('admin', mixed, 'admin-1').length, 4);

  const normalized = normalizeGalleryItem({
    id: 'g', title: 'X', date: { seconds: 1798761600 },
    status: 'aneh', isActive: 'ya', showOnTv: true,
  });
  assert.equal(normalized.status, 'approved');
  assert.equal(normalized.isActive, false);
  assert.equal(normalized.showOnTv, true);
  assert.match(normalized.date, /^\d{4}-\d{2}-\d{2}$/);
});

test('normalisasi surat: tanggal Timestamp jadi YYYY-MM-DD aman', () => {
  const letter = normalizeLetter({
    id: 's1', number: '001/SK/XII/2026', seq: '1', year: 2026,
    date: { seconds: Math.floor(Date.parse('2026-12-26T16:30:00Z') / 1000) },
    title: 'Undangan', kind: 'undangan-rapat',
  });
  assert.equal(letter.date, '2026-12-27'); // zona Asia/Makassar
  assert.equal(letter.seq, 1);
  assert.equal(normalizeLetter({ date: 'bukan tanggal' }).date, '');
});
