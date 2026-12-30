"""Alat dokumen Tim AI: membaca dan membuat Word, Excel, PDF, PowerPoint, dan gambar CAD.

  baca  <file>                    tampilkan isi dokumen sebagai teks
  lihat <file> <map>              gambar tiap halaman Word, Excel, PDF, DXF, atau DWG menjadi PNG di folder <map>
  word  <naskah.md> <hasil.docx>  buat Word dari markdown
  pdf   <naskah.md> <hasil.pdf>   buat PDF dari markdown
  excel <isi.json> <hasil.xlsx>   buat Excel, rumus langsung dihitung
  dwg   <file.dxf> <hasil.dwg>    ubah DXF menjadi DWG
  siapkan <folder> <keluaran>     (dipakai aplikasi) buat naskah semua dokumen di folder
"""
import json, logging, os, re, shutil, subprocess, sys, tempfile, time, zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

logging.disable(logging.CRITICAL)
JENIS = {'.docx', '.doc', '.xlsx', '.xlsm', '.xls', '.pdf', '.pptx', '.dxf', '.dwg'}
LEWATI = {'node_modules', '.git', '.venv', '__pycache__', 'dist', '.next', '_tim-ai'}
MAKS_NASKAH = 400_000
TANPA_JENDELA = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


class Gagal(Exception):
    pass


# ---------- Bantuan Office dan AutoCAD ----------
def _proses(nama):
    """Proses Office yang dibuka lewat otomasi. Yang dibuka pengguna sendiri tidak punya tanda -Embedding."""
    s = subprocess.run(['powershell', '-NoProfile', '-Command', f"Get-CimInstance Win32_Process -Filter \"Name='{nama}'\" | Where-Object CommandLine -like '*-Embedding*' | ForEach-Object ProcessId"],
                       capture_output=True, text=True, creationflags=TANPA_JENDELA).stdout
    return set(s.split())


def _office(aplikasi, naskah, asal, hasil, batas):
    exe = {'Excel': 'EXCEL.EXE', 'Word': 'WINWORD.EXE'}[aplikasi]
    try:
        r = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', naskah], capture_output=True, text=True,
                           timeout=batas, env={**os.environ, 'TA_ASAL': str(asal), 'TA_HASIL': str(hasil)}, creationflags=TANPA_JENDELA)
        if r.returncode or not Path(hasil).exists():
            raise Gagal(f'{aplikasi} tidak bisa memproses file ini: ' + ' '.join(r.stderr.split())[:200])
    except subprocess.TimeoutExpired:
        for pid in _proses(exe):  # bukan Office yang sedang dipakai pengguna
            subprocess.run(['taskkill', '/PID', pid, '/F'], capture_output=True, creationflags=TANPA_JENDELA)
        raise Gagal(f'{aplikasi} tidak merespons dalam {batas} detik')


EXCEL = r'''
$ErrorActionPreference='Stop'
$x=New-Object -ComObject Excel.Application
try {
  $x.Visible=$false; $x.DisplayAlerts=$false; $x.AskToUpdateLinks=$false; $x.AutomationSecurity=3
  $b=$x.Workbooks.Open($env:TA_ASAL,0,$false,[Type]::Missing,'-')
  $x.CalculateFull()
  $jenis=51; if($env:TA_HASIL -like '*.xlsm'){$jenis=52}
  $b.SaveAs($env:TA_HASIL,$jenis); $b.Close($false)
} finally { $x.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($x) }'''
WORD = r'''
$ErrorActionPreference='Stop'
$w=New-Object -ComObject Word.Application
try {
  $w.Visible=$false; $w.DisplayAlerts=0; $w.AutomationSecurity=3
  $d=$w.Documents.Open($env:TA_ASAL,$false,$true,$false,'-')
  $d.SaveAs2($env:TA_HASIL,16); $d.Close(0)
} finally { $w.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($w) }'''


# Diekspor ke PDF hanya untuk dilihat; file aslinya tidak diubah.
LIHAT_EXCEL = EXCEL.replace("$jenis=51; if($env:TA_HASIL -like '*.xlsm'){$jenis=52}\n  $b.SaveAs($env:TA_HASIL,$jenis)", '$b.ExportAsFixedFormat(0,$env:TA_HASIL)')
LIHAT_WORD = WORD.replace('$d.SaveAs2($env:TA_HASIL,16)', '$d.ExportAsFixedFormat($env:TA_HASIL,17)')
assert 'ExportAs' in LIHAT_EXCEL and 'ExportAs' in LIHAT_WORD


def _lewat_salinan(asal, akhiran, kerja):
    """Kerjakan di folder sementara supaya file asli tidak pernah terkunci atau rusak."""
    with tempfile.TemporaryDirectory(prefix='timai-', ignore_cleanup_errors=True) as d:
        masuk = Path(d) / f'masuk{Path(asal).suffix.lower()}'
        keluar = Path(d) / f'keluar{akhiran}'
        shutil.copyfile(asal, masuk)
        kerja(masuk, keluar)
        return keluar.read_bytes()


def hitung_excel(asal, hasil):
    akhiran = '.xlsm' if str(asal).lower().endswith('.xlsm') else '.xlsx'
    isi = _lewat_salinan(asal, akhiran, lambda a, b: _office('Excel', EXCEL, a, b, 90))
    Path(hasil).write_bytes(isi)


def _acad():
    calon = sorted(Path(os.environ.get('ProgramFiles', r'C:\Program Files'), 'Autodesk').glob('AutoCAD*/accoreconsole.exe'))
    if not calon:
        raise Gagal('AutoCAD tidak terpasang, jadi DWG tidak bisa diproses. Pakai DXF')
    return calon[-1]


def _konsol_acad(argumen, perintah, d, siap, batas=150):
    skrip = Path(d) / 'perintah.scr'
    skrip.write_bytes(('\r\n'.join(perintah) + '\r\n').encode('mbcs', 'replace'))
    with open(Path(d) / 'log.txt', 'wb') as log:
        p = subprocess.Popen([str(_acad()), *argumen, '/s', str(skrip), '/l', 'en-US'], stdout=log, stderr=log, stdin=subprocess.DEVNULL, cwd=d, creationflags=TANPA_JENDELA)
        akhir = time.time() + batas
        while time.time() < akhir and p.poll() is None:
            time.sleep(0.5)
        if p.poll() is None:  # konsol kadang tidak menutup diri walau hasilnya sudah jadi
            subprocess.run(['taskkill', '/PID', str(p.pid), '/T', '/F'], capture_output=True, creationflags=TANPA_JENDELA)
    if not siap():
        raise Gagal('AutoCAD tidak menghasilkan file. Mungkin DWG rusak atau dibuat di versi yang lebih baru')


def dwg_ke_dxf(asal, hasil):
    def kerja(a, b):
        ujung = lambda: b.exists() and b.read_bytes()[-20:].split()[-1:] == [b'EOF']
        _konsol_acad(['/i', str(a)], ['FILEDIA', '0', '_.DXFOUT', str(b), '16', '_.QUIT', '_Y'], a.parent, ujung)
    Path(hasil).write_bytes(_lewat_salinan(asal, '.dxf', kerja))


def dxf_ke_dwg(asal, hasil):
    def kerja(a, b):
        _konsol_acad([], ['FILEDIA', '0', '_.DXFIN', str(a), '_.ZOOM', '_E', '_.SAVEAS', '2018', str(b), '_.QUIT', '_Y'], a.parent, lambda: b.exists() and b.stat().st_size > 1000)
    Path(hasil).write_bytes(_lewat_salinan(asal, '.dwg', kerja))


# ---------- Membaca ----------
def _bersih(s):
    return re.sub(r'\s+', ' ', str(s)).strip().replace('|', '\\|')


def _tabel(baris, ringkas=False):
    lebar = max(map(len, baris))
    baris = [b + [''] * (lebar - len(b)) for b in baris]
    if ringkas:  # sel kosong di ujung baris tidak ditulis
        for b in baris:
            while len(b) > 1 and not b[-1]:
                b.pop()
    return ['| ' + ' | '.join(b) + ' |' for b in [baris[0], ['---'] * lebar, *baris[1:]]]


def baca_docx(f, _):
    import docx
    from docx.oxml.ns import qn
    W = qn('w:p'), qn('w:tbl'), qn('w:t'), qn('w:del'), qn('w:ins')
    FALLBACK = '{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback'
    d = docx.Document(f)
    gaya = {s.style_id: s.name for s in d.styles}
    hapus = ubah = 0

    def teks(p, kotak):
        nonlocal hapus, ubah
        s = []

        def turun(e):
            nonlocal hapus, ubah
            for c in e:
                if c.tag == FALLBACK or c.tag == qn('w:pPr'):
                    continue
                if c.tag == qn('w:txbxContent'):
                    kotak.append(c)
                elif c.tag in (qn('w:del'), qn('w:moveFrom')):
                    hapus += 1
                elif c.tag == qn('w:t'):
                    s.append(c.text or '')
                elif c.tag in (qn('w:tab'), qn('w:br'), qn('w:cr')):
                    s.append(' ')
                else:
                    ubah += c.tag == qn('w:ins')
                    turun(c)
        turun(p)
        return ''.join(s).strip()

    def isi(wadah, o):
        for e in wadah:
            if e.tag == qn('w:p'):
                kotak = []
                t = teks(e, kotak)
                ppr = e.find(qn('w:pPr'))
                nama = ''
                if ppr is not None:
                    g = ppr.find(qn('w:pStyle'))
                    nama = gaya.get(g.get(qn('w:val')), '') if g is not None else ''
                if t:
                    m = re.match(r'(?:Heading|Judul) (\d)', nama)
                    daftar = ppr is not None and ppr.find(qn('w:numPr')) is not None
                    o.append(('#' * int(m[1]) + ' ' if m else '# ' if nama == 'Title' else '- ' if daftar or nama.startswith('List') else '') + t)
                for k in kotak:
                    isi(k, o)
            elif e.tag == qn('w:tbl'):
                baris = []
                for tr in e.iter(qn('w:tr')):
                    if next((a for a in tr.iterancestors(qn('w:tbl'))), None) is not e:
                        continue  # tabel di dalam tabel sudah ikut terbaca lewat selnya
                    sel = []
                    for tc in tr.iter(qn('w:tc')):
                        if next(tc.iterancestors(qn('w:tr'))) is not tr:
                            continue
                        o2 = []
                        isi(tc, o2)
                        sel.append(_bersih(' / '.join(o2)))
                    if sel:
                        baris.append(sel)
                if baris:
                    o += ['', *_tabel(baris), '']
            elif e.tag in (qn('w:sdt'), qn('w:sdtContent'), qn('w:ins')):
                isi(e, o)

    o = []
    isi(d.element.body, o)
    kepala = []
    for s in d.sections:
        for judul, b in (('Kepala halaman', s.header), ('Kaki halaman', s.footer)):
            x = []
            isi(b._element, x)
            if x and (b_ := f'[{judul}: {" / ".join(x)[:400]}]') not in kepala:
                kepala.append(b_)
    komentar = [f'- {c.author}: {_bersih(c.text)}' for c in getattr(d, 'comments', [])]
    catatan = ['Nomor otomatis Word tidak ikut terbaca; butir bernomor tampil sebagai "- ".']
    if hapus or ubah:
        catatan.append(f'Ada perubahan terlacak: {ubah} sisipan (sudah masuk ke teks ini) dan {hapus} coretan (tidak ditampilkan).')
    return catatan, kepala + o + (['', '## Komentar', *komentar] if komentar else []), []


def _angka(v):
    if isinstance(v, bool):
        return 'TRUE' if v else 'FALSE'
    if isinstance(v, float):
        return f'{v:.10g}' if abs(v) < 1e10 else f'{v:.2f}'.rstrip('0').rstrip('.')
    if hasattr(v, 'strftime'):
        return v.isoformat(sep=' ') if hasattr(v, 'hour') and hasattr(v, 'year') else str(v)
    return str(v)


def _belum_dihitung(f):
    """Benar bila tidak satu pun rumus punya nilai, seperti file yang baru ditulis lewat openpyxl.
    Rumus yang hasilnya teks kosong juga terbaca tanpa nilai, jadi sebagian kosong itu wajar."""
    import openpyxl
    r, n = openpyxl.load_workbook(f), openpyxl.load_workbook(f, data_only=True)
    rumus = [(s.title, c.coordinate) for s in r.worksheets for b in s.iter_rows() for c in b if c.data_type == 'f']
    return bool(rumus) and all(n[s][k].value is None for s, k in rumus)


def baca_xlsx(f, _):
    import openpyxl
    from openpyxl.utils import get_column_letter as huruf
    r, n = openpyxl.load_workbook(f), openpyxl.load_workbook(f, data_only=True)
    o, salah, kosong = [], [], _belum_dihitung(f)
    for s in r.worksheets:
        nilai = n[s.title]
        baris, kol = {}, set()
        for b in s.iter_rows():
            for c in b:
                if c.value is None:
                    continue
                v = nilai[c.coordinate].value
                if c.data_type == 'f':
                    rumus = getattr(c.value, 'text', None) or str(c.value)
                    t = f'{("?" if kosong else "(kosong)") if v is None else _angka(v)} {{{rumus[:90]}}}'
                else:
                    t = _angka(c.value)
                if isinstance(v, str) and re.match(r'#(REF|N/A|VALUE|DIV/0|NAME|NUM|NULL)', v):
                    salah.append(f"{s.title}!{c.coordinate} {v}")
                baris.setdefault(c.row, {})[c.column] = _bersih(t)
                kol.add(c.column)
        ket = '' if s.sheet_state == 'visible' else ' (lembar tersembunyi)'
        o += ['', f'## Lembar "{s.title}"{ket}, area {s.dimensions}']
        if not baris:
            o.append('(kosong)')
            continue
        kol = sorted(kol)[:40]
        o += _tabel([['baris', *map(huruf, kol)], *[[str(i), *[b.get(k, '') for k in kol]] for i, b in list(baris.items())[:1500]]], True)
        if len(baris) > 1500:
            o.append(f'(+{len(baris) - 1500} baris lagi tidak ditampilkan)')
    catatan = ['Sel berumus ditulis sebagai: nilai {rumus}.']
    if kosong:
        catatan.append('Rumus belum dihitung, jadi nilainya ditandai "?".')
    catatan.append(f'SEL GALAT ({len(salah)}): ' + ', '.join(salah[:40]) if salah else 'Tidak ada sel galat.')
    return catatan, o, []


def baca_pdf(f, gambar):
    import fitz
    d = fitz.open(f)
    if d.needs_pass:
        raise Gagal('PDF terkunci kata sandi')
    o, png = [], []
    for i, h in enumerate(d, 1):
        if i > 400:
            o.append(f'(+{len(d) - 400} halaman lagi tidak ditampilkan)')
            break
        t = h.get_text('text', sort=True).strip()
        o += ['', f'## Halaman {i}']
        # Halaman pindaian atau lembar gambar (lebih besar dari A4) disertakan juga sebagai PNG.
        if gambar and len(png) < 25 and (len(t) < 60 or min(h.rect.width, h.rect.height) > 650):
            p = Path(gambar) / f'halaman-{i}.png'
            _png(h, p)
            png.append(p)
            o.append(f'[Gambar halaman ini: {p.name}]')
        o.append(re.sub(r'\n{3,}', '\n\n', t) or '(tidak ada teks; halaman pindaian atau gambar)')
    return [f'{len(d)} halaman.'], o, png


def _png(halaman, p, sisi=2000):
    p.parent.mkdir(parents=True, exist_ok=True)
    z = sisi / max(halaman.rect.width, halaman.rect.height)
    import fitz
    halaman.get_pixmap(matrix=fitz.Matrix(z, z), alpha=False).save(p)


def baca_pptx(f, _):
    from pptx import Presentation
    o = []

    def bentuk(daftar):
        for b in daftar:
            if b.shape_type == 6:
                bentuk(b.shapes)
            elif getattr(b, 'has_table', False) and b.has_table:
                o.extend(_tabel([[_bersih(c.text) for c in r.cells] for r in b.table.rows]))
            elif getattr(b, 'has_text_frame', False) and b.text_frame.text.strip():
                o.append(b.text_frame.text.strip())
    p = Presentation(f)
    for i, s in enumerate(p.slides, 1):
        o += ['', f'## Slide {i}']
        bentuk(s.shapes)
        if s.has_notes_slide and s.notes_slide.notes_text_frame and s.notes_slide.notes_text_frame.text.strip():
            o.append('Catatan: ' + s.notes_slide.notes_text_frame.text.strip())
    return [f'{len(p.slides)} slide.'], o, []


SATUAN = {0: 'tidak disebut', 1: 'inci', 2: 'kaki', 4: 'mm', 5: 'cm', 6: 'm'}


def baca_dxf(f, gambar):
    import ezdxf
    from ezdxf import recover
    try:
        d = ezdxf.readfile(f)
    except ezdxf.DXFError:
        d, _ = recover.readfile(f)
    m = d.modelspace()
    lapis, teks, ukuran, blok, luas = Counter(), [], Counter(), Counter(), []

    def telusur(e, dalam):
        j = e.dxftype()
        if j in ('TEXT', 'MTEXT', 'ATTRIB'):
            t = _bersih(e.plain_text())
            if t and len(teks) < 3000:
                p = e.dxf.insert
                teks.append((round(p.x, 2), round(p.y, 2), e.dxf.layer, t))
        elif j == 'DIMENSION' and dalam == 0:
            v = e.get_measurement()
            if isinstance(v, (int, float)):
                tertulis = _bersih(e.dxf.get('text', '')).replace('<>', '') or _angka(round(v * e.override().get('dimlfac', 1), 2))
                ukuran[(e.dxf.layer, round(v, 2), tertulis)] += 1
        elif j == 'LWPOLYLINE' and e.closed:
            t = [(x, y) for x, y in e.get_points('xy')]
            luas.append((abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(t, t[1:] + t[:1]))) / 2, e.dxf.layer))
        elif j == 'INSERT':
            if dalam == 0:
                blok[e.dxf.name] += 1
            for a in e.attribs:
                telusur(a, dalam + 1)
            if dalam < 3:
                try:
                    for v in e.virtual_entities():
                        telusur(v, dalam + 1)
                except Exception:
                    pass
    for e in m:
        lapis[e.dxf.layer] += 1
        try:
            telusur(e, 0)
        except Exception:
            pass
    from ezdxf import bbox
    k = bbox.extents(m, fast=True)
    o = ['', f'Satuan menurut file: {SATUAN.get(d.header.get("$INSUNITS", 0), "lain")} (bisa salah; cocokkan dengan ukuran yang tertulis).']
    if k.has_data:
        o.append(f'Bentang gambar: {k.size.x:.2f} x {k.size.y:.2f} satuan, dari ({k.extmin.x:.2f}, {k.extmin.y:.2f}).')
    o.append('Lembar cetak: ' + (', '.join(n for n in d.layout_names_in_taborder() if n != 'Model') or 'tidak ada'))
    o += ['', '## Lapisan (jumlah objek)', ', '.join(f'{a} ({b})' for a, b in lapis.most_common(80))]
    if blok:
        o += ['', '## Blok yang dipakai', ', '.join(f'{a} x{b}' for a, b in blok.most_common(80))]
    if ukuran:
        o += ['', '## Dimensi', *_tabel([['lapisan', 'panjang di gambar', 'angka tertulis', 'jumlah'], *[[a, _angka(v), t, str(n)] for (a, v, t), n in ukuran.most_common(300)]])]
    if luas:
        o += ['', '## Poligon tertutup terbesar', *_tabel([['luas (satuan persegi)', 'lapisan', 'jumlah'], *[[_angka(a), b, str(n)] for (a, b), n in sorted(Counter((round(a, 2), b) for a, b in luas).items(), reverse=True)[:60]]])]
    if teks:
        o += ['', '## Teks (kiri atas ke kanan bawah)', *_tabel([['x', 'y', 'lapisan', 'teks'], *[[str(a), str(b), c, t] for a, b, c, t in sorted(teks, key=lambda t: (-t[1], t[0]))]])]
    png, catatan = [], [f'{sum(lapis.values())} objek di ruang model.']
    if gambar:
        try:
            r = subprocess.run([sys.executable, '-I', __file__, 'lihat', str(f), str(gambar)], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=60, creationflags=TANPA_JENDELA)
            if r.returncode:
                catatan.append('Gambar tidak bisa ditampilkan: ' + r.stderr.strip()[-150:])
        except subprocess.TimeoutExpired:
            catatan.append('Gambar terlalu berat untuk ditampilkan penuh.')
        png = sorted(Path(gambar).glob('*.png'))
        o[0:0] = [f'[Gambar: {p.name}]' for p in png]
    return catatan, o, png


def _penggambar():
    """Penggambar DXF ke PNG lewat PIL. Penggambar bawaan ezdxf butuh puluhan detik untuk satu lembar besar."""
    import numpy as np
    from ezdxf.addons.drawing.backend import Backend
    from PIL import Image, ImageChops, ImageDraw

    class Gambar(Backend):
        def __init__(self):
            super().__init__()
            self.garis, self.isi = [], []  # garis: (titik, tebal mm); isi: daftar poligon berlubang
        def set_background(self, color): pass
        def clear(self): pass
        def draw_image(self, data, sifat): pass
        def draw_point(self, p, sifat): self.garis.append(([(p.x, p.y), (p.x, p.y)], 0))
        def draw_line(self, a, b, sifat): self.garis.append(([(a.x, a.y), (b.x, b.y)], sifat.lineweight))
        def draw_path(self, p, sifat): self.garis.append(([(v.x, v.y) for v in p.flattening(self.config.max_flattening_distance)], sifat.lineweight))
        def draw_filled_polygon(self, p, sifat): self.isi.append([[(v.x, v.y) for v in p.vertices()]])
        def draw_filled_paths(self, daftar, sifat): self.isi.append([[(v.x, v.y) for v in p.flattening(self.config.max_flattening_distance)] for p in daftar])

        def simpan(self, berkas, sisi=2000):
            semua = [t for t, _ in self.garis] + [t for p in self.isi for t in p]
            titik = np.array([x for t in semua for x in t], dtype=float).reshape(-1, 2)
            titik = titik[np.isfinite(titik).all(axis=1)]
            if not len(titik):
                return False
            a, b = titik.min(axis=0), titik.max(axis=0)
            z = 2 * sisi / max(*(b - a), 1e-9)  # digambar dua kali lebih besar lalu diperkecil supaya halus
            ke = lambda t: [((x - a[0]) * z + 20, (b[1] - y) * z + 20) for x, y in t]
            g = Image.new('L', tuple(int(v) + 40 for v in (b - a) * z), 255)
            d = ImageDraw.Draw(g)
            for lubang in self.isi:
                p = [ke(t) for t in lubang if len(t) > 2]
                if not p:
                    continue
                if len(p) == 1:
                    d.polygon(p[0], fill=0)
                    continue
                k = [int(min(x[n] for t in p for x in t)) for n in (0, 1)]
                u = [int(max(x[n] for t in p for x in t)) - k[n] + 2 for n in (0, 1)]
                m = Image.new('1', u)
                for t in p:
                    n = Image.new('1', u)
                    ImageDraw.Draw(n).polygon([(x - k[0], y - k[1]) for x, y in t], fill=1)
                    m = ImageChops.logical_xor(m, n)
                g.paste(0, tuple(k), m)
            for t, w in self.garis:
                d.line(ke(t), fill=0, width=2 + round(min(w, 1) * 4))
            g.resize((max(1, g.width // 2), max(1, g.height // 2)), Image.LANCZOS).save(berkas)
            return True
    return Gambar()


def lihat_dxf(f, map_):
    import ezdxf
    from ezdxf import recover
    from ezdxf.addons.drawing import Frontend, RenderContext, config
    try:
        d = ezdxf.readfile(f)
    except ezdxf.DXFError:
        d, _ = recover.readfile(f)
    atur = config.Configuration(background_policy=config.BackgroundPolicy.WHITE, color_policy=config.ColorPolicy.BLACK, hatching_timeout=5)
    for i, nama in enumerate(['Model', *[n for n in d.layout_names_in_taborder() if n != 'Model'][:6]]):
        r = d.layout(nama)
        if not len(r):
            continue
        b = _penggambar()
        Frontend(RenderContext(d), b, config=atur).draw_layout(r)
        p = Path(map_) / (f'{i:02d}-' + (re.sub(r'[^\w-]+', '-', nama).strip('-')[:40] or 'lembar') + '.png')
        p.parent.mkdir(parents=True, exist_ok=True)
        if b.simpan(p):
            print(p, flush=True)


def baca(f, gambar=None):
    """Mengembalikan (catatan, baris naskah, daftar PNG)."""
    f = Path(f)
    a = f.suffix.lower()
    if a == '.docx':
        return baca_docx(f, gambar)
    if a in ('.xlsx', '.xlsm'):
        if _belum_dihitung(f):
            with tempfile.TemporaryDirectory(prefix='timai-', ignore_cleanup_errors=True) as d:
                t = Path(d) / 'dihitung.xlsx'
                try:
                    hitung_excel(f, t)
                    return baca_xlsx(t, gambar)
                except (Gagal, OSError):
                    pass
        return baca_xlsx(f, gambar)
    if a == '.pdf':
        return baca_pdf(f, gambar)
    if a == '.pptx':
        return baca_pptx(f, gambar)
    if a == '.dxf':
        return baca_dxf(f, gambar)
    if a in ('.xls', '.doc', '.dwg'):
        with tempfile.TemporaryDirectory(prefix='timai-', ignore_cleanup_errors=True) as d:
            t = Path(d) / ('isi' + {'.xls': '.xlsx', '.doc': '.docx', '.dwg': '.dxf'}[a])
            if a == '.xls':
                hitung_excel(f, t)
            elif a == '.doc':
                t.write_bytes(_lewat_salinan(f, '.docx', lambda x, y: _office('Word', WORD, x, y, 90)))
            else:
                dwg_ke_dxf(f, t)
            return baca(t, gambar)
    raise Gagal(f'Jenis file {a or "tanpa akhiran"} belum didukung')


def naskah(f, gambar=None, nama=None):
    catatan, o, png = baca(f, gambar)
    s = f'# {nama or Path(f).name}\n\n> ' + '\n> '.join(catatan) + '\n\n' + '\n'.join(o).strip() + '\n'
    if len(s) > MAKS_NASKAH:
        s = s[:MAKS_NASKAH] + f'\n\n[DIPOTONG: {len(s) - MAKS_NASKAH} karakter lagi tidak ditampilkan]\n'
    return s, png


def _satu(tugas):
    rel, f, tujuan, gbr, e = tugas
    try:
        if f.stat().st_size > 120_000_000:
            raise Gagal('File lebih dari 120 MB, dilewati')
        t, png = naskah(f, gbr, rel)
        tujuan.write_text(t, 'utf-8')
        e |= {'naskah': tujuan.name, 'huruf': len(t), 'gambar': [f'{gbr.name}/{p.name}' for p in png]}
    except Exception as x:
        e['galat'] = str(x) if isinstance(x, Gagal) else f'tidak terbaca ({type(x).__name__}: {str(x)[:150]})'
    return e


def siapkan(folder, keluaran, hitung=()):
    """Naskah untuk semua dokumen di folder. Yang tidak berubah sejak terakhir tidak dibaca ulang."""
    folder, keluaran = Path(folder), Path(keluaran)
    keluaran.mkdir(parents=True, exist_ok=True)
    catat = keluaran / 'daftar.json'
    lama = json.loads(catat.read_text('utf-8')) if catat.exists() else {}
    dok, baru, antre = [], {}, []
    for akar, map_, isi in os.walk(folder):
        map_[:] = sorted(m for m in map_ if m not in LEWATI)
        dok += [Path(akar) / n for n in sorted(isi) if Path(n).suffix.lower() in JENIS and not n.startswith('~$')]
    for f in dok[:150]:
        rel = f.relative_to(folder).as_posix()
        try:
            if rel in hitung and f.suffix.lower() in ('.xlsx', '.xlsm') and _belum_dihitung(f):
                hitung_excel(f, f)  # supaya angkanya tampil juga di HP dan pratinjau
        except Exception:
            pass  # naskah tetap menandai rumus yang belum bernilai
        try:
            s = f.stat()
        except OSError:
            continue  # terhapus saat dibaca
        cap = f'{s.st_size}:{s.st_mtime_ns}'
        if lama.get(rel, {}).get('cap') == cap:
            baru[rel] = lama[rel]
            continue
        nama = re.sub(r'[^\w.-]+', '_', rel)[-80:] + ('' if re.fullmatch(r'[\w./ -]{1,80}', rel) and '/' not in rel and '_' not in rel else f'-{zlib.crc32(rel.encode()):08x}')
        tujuan, gbr = keluaran / f'{nama}.md', keluaran / f'{nama}.gambar'
        shutil.rmtree(gbr, ignore_errors=True)
        e = {'cap': cap}
        antre.append((rel, f, tujuan, gbr, e))
    with ProcessPoolExecutor(3) as kolam:
        for (rel, *_), e in zip(antre, kolam.map(_satu, antre)):
            baru[rel] = e
    for rel in lama.keys() - baru.keys():  # dokumen yang sudah dihapus tidak boleh meninggalkan naskah
        if 'naskah' in lama[rel]:
            (keluaran / lama[rel]['naskah']).unlink(missing_ok=True)
            shutil.rmtree(keluaran / lama[rel]['naskah'].replace('.md', '.gambar'), ignore_errors=True)
    catat.write_text(json.dumps(baru, ensure_ascii=False), 'utf-8')
    print(json.dumps({'dokumen': [{'asal': k, **{a: b for a, b in v.items() if a != 'cap'}} for k, v in sorted(baru.items())], 'dilewati': max(0, len(dok) - 150)}))


# ---------- Membuat ----------
def urai(teks):
    """Markdown sederhana menjadi blok: judul, paragraf, daftar, tabel, kutipan, gambar, garis, halaman, kode."""
    b, i, o = teks.replace('\r\n', '\n').split('\n'), 0, []
    butir = re.compile(r'^(\s*)([-*•]|(\d+)[.)])\s+(.*)')
    sel = lambda s: [x.strip().replace('\\|', '|') for x in re.split(r'(?<!\\)\|', re.sub(r'^\s*\||(?<!\\)\|\s*$', '', s))]
    while i < len(b):
        s = b[i]
        if not s.strip():
            i += 1
        elif re.match(r'^\s*```', s):
            k = []
            i += 1
            while i < len(b) and not re.match(r'^\s*```', b[i]):
                k.append(b[i]); i += 1
            i += 1
            o.append(('kode', '\n'.join(k)))
        elif re.match(r'^\s*(\\pagebreak|<!--\s*halaman baru\s*-->)\s*$', s, re.I):
            o.append(('halaman',)); i += 1
        elif m := re.match(r'^(#{1,6})\s+(.*)', s):
            o.append(('judul', len(m[1]), m[2].strip(' #'))); i += 1
        elif re.match(r'^\s*([-*_])\s*(\1\s*){2,}$', s):
            o.append(('garis',)); i += 1
        elif m := re.match(r'^\s*!\[(.*?)\]\((.+?)\)\s*$', s):
            o.append(('gambar', m[1], m[2])); i += 1
        elif '|' in s and i + 1 < len(b) and re.match(r'^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$', b[i + 1]) and '-' in b[i + 1]:
            kepala = sel(s)
            rata = ['kanan' if x.endswith(':') and not x.startswith(':') else 'tengah' if x.endswith(':') else 'kiri' for x in sel(b[i + 1])]
            i += 2
            baris = []
            while i < len(b) and '|' in b[i] and b[i].strip():
                baris.append((sel(b[i]) + [''] * len(kepala))[:len(kepala)]); i += 1
            o.append(('tabel', kepala, (rata + ['kiri'] * len(kepala))[:len(kepala)], baris))
        elif butir.match(s):
            isi = []
            while i < len(b) and (m := butir.match(b[i])):
                isi.append([min(2, len(m[1].expandtabs(4)) // 2), int(m[3]) if m[3] else None, m[4]]); i += 1
                while i < len(b) and b[i].strip() and b[i].startswith('  ') and not butir.match(b[i]):
                    isi[-1][2] += ' ' + b[i].strip(); i += 1
                j = i
                while j < len(b) and not b[j].strip():
                    j += 1
                if j < len(b) and butir.match(b[j]):
                    i = j
            o.append(('daftar', isi))
        elif s.lstrip().startswith('>'):
            k = []
            while i < len(b) and b[i].lstrip().startswith('>'):
                k.append(b[i].lstrip()[1:].strip()); i += 1
            o.append(('kutip', ' '.join(k)))
        else:
            k = [s.strip()]
            i += 1
            while i < len(b) and b[i].strip() and not re.match(r'^\s*(#{1,6}\s|```|>|!\[|[-*•]\s|\d+[.)]\s|\|)', b[i]):
                k.append(('\n' if b[i - 1].endswith('  ') or b[i - 1].endswith('\\') else ' ') + b[i].strip().rstrip('\\')); i += 1
            o.append(('paragraf', ''.join(k).rstrip('\\')))
    return o


POLA = re.compile(r'(\*\*.+?\*\*|(?<![\w*])\*[^*\s][^*]*?\*(?![\w*])|`[^`]+`)')


def potongan(t):
    for p in POLA.split(t.replace('<br>', '\n')):
        if p.startswith('**') and p.endswith('**') and len(p) > 4:
            yield p[2:-2], 'tebal'
        elif p.startswith('`') and p.endswith('`') and len(p) > 2:
            yield p[1:-1], 'kode'
        elif len(p) > 2 and p[0] == p[-1] == '*':
            yield p[1:-1], 'miring'
        elif p:
            yield p, ''


def _lebar(kepala, baris, total):
    """Lebar kolom menurut isi, dengan batas supaya kolom pendek tidak terjepit."""
    n = [max(5, min(60, max(len(re.sub(r'[*`]', '', r[i])) for r in [kepala, *baris]))) ** 0.8 for i in range(len(kepala))]
    kata = [max(max((len(w) for w in re.sub(r'[*`]', '', r[i]).split()), default=1) for r in [kepala, *baris]) for i in range(len(kepala))]
    dasar = [min(total / len(n), 0.21 * k + 0.45) for k in kata]  # cm yang dibutuhkan kata terpanjang
    sisa = max(0, total - sum(dasar))
    return [d + sisa * x / sum(n) for d, x in zip(dasar, n)] if sum(dasar) <= total else [total * d / sum(dasar) for d in dasar]


def buat_word(asal, hasil):
    import docx
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH as R
    from docx.oxml import OxmlElement, parse_xml
    from docx.oxml.ns import nsdecls, qn
    from docx.shared import Cm, Pt, RGBColor
    d = docx.Document()
    s = d.sections[0]
    s.page_width, s.page_height = Cm(21), Cm(29.7)
    s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Cm(2.5)
    for nama, besar in [('Normal', 11), ('Title', 16), ('Heading 1', 13), ('Heading 2', 12), ('Heading 3', 11), ('Heading 4', 11)]:
        g = d.styles[nama]
        g.font.name, g.font.size = 'Arial', Pt(besar)
        f = g.element.get_or_add_rPr().get_or_add_rFonts()
        for k in list(f.attrib):
            if 'Theme' in k:
                del f.attrib[k]
        for k in ('w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia'):
            f.set(qn(k), 'Arial')
        if nama != 'Normal':
            g.font.bold, g.font.italic, g.font.color.rgb = True, False, RGBColor(0, 0, 0)
            g.paragraph_format.space_before, g.paragraph_format.space_after = Pt(0 if nama == 'Title' else 14), Pt(12 if nama == 'Title' else 5)
            g.paragraph_format.keep_with_next = True
            for x in g.element.iter(qn('w:pBdr')):
                x.getparent().remove(x)
                break
    n = d.styles['Normal'].paragraph_format
    n.space_after, n.line_spacing = Pt(7), 1.15
    d.styles['Title'].paragraph_format.alignment = R.CENTER

    def tulis(p, t, tebal=False):
        for x, g in potongan(t):
            for i, y in enumerate(x.split('\n')):
                r = p.add_run()
                if i:
                    r.add_break()
                r.add_text(y)
                r.bold = True if tebal or g == 'tebal' else None
                r.italic = True if g == 'miring' else None
                if g == 'kode':
                    r.font.name = 'Consolas'

    def nomor(isi):
        """Satu definisi penomoran untuk setiap daftar, supaya nomor selalu mulai dari yang ditulis."""
        num = d.part.numbering_part.element
        ab = max([int(a.get(qn('w:abstractNumId'))) for a in num.iter(qn('w:abstractNum'))], default=0) + 1
        tk = ''
        for lv in range(3):
            awal = next((x for x in isi if x[0] == lv), None)
            urut = awal is not None and awal[1] is not None
            fmt, txt = (('decimal', 'lowerLetter', 'lowerRoman')[lv], f'%{lv + 1}.') if urut else ('bullet', '•–•'[lv])
            tk += (f'<w:lvl w:ilvl="{lv}"><w:start w:val="{awal[1] if urut else 1}"/><w:numFmt w:val="{fmt}"/><w:lvlText w:val="{txt}"/><w:lvlJc w:val="left"/>'
                   f'<w:pPr><w:ind w:left="{425 * (lv + 1)}" w:hanging="425"/></w:pPr></w:lvl>')
        a = parse_xml(f'<w:abstractNum {nsdecls("w")} w:abstractNumId="{ab}"><w:multiLevelType w:val="hybridMultilevel"/>{tk}</w:abstractNum>')
        pertama = num.find(qn('w:num'))
        pertama.addprevious(a) if pertama is not None else num.append(a)
        return num.add_num(ab).numId

    judul = False
    for k in urai(Path(asal).read_text('utf-8-sig')):
        j = k[0]
        if j == 'judul':
            if k[1] == 1 and not judul:
                tulis(d.add_paragraph(style='Title'), k[2]); judul = True
            else:
                tulis(d.add_paragraph(style=f'Heading {min(4, max(1, k[1] - 1))}'), k[2])
        elif j == 'paragraf':
            tulis(d.add_paragraph(), k[1])
        elif j == 'daftar':
            nid = nomor(k[1])
            for lv, _, t in k[1]:
                p = d.add_paragraph()
                p.paragraph_format.space_after = Pt(3)
                pr = p._p.get_or_add_pPr().get_or_add_numPr()
                pr.get_or_add_ilvl().val, pr.get_or_add_numId().val = lv, nid
                tulis(p, t)
            p.paragraph_format.space_after = Pt(7)
        elif j == 'tabel':
            t = d.add_table(rows=0, cols=len(k[1]))
            t.style, t.alignment, t.autofit = 'Table Grid', WD_TABLE_ALIGNMENT.CENTER, False
            lebar = _lebar(k[1], k[3], 16)
            for c, w in zip(t.columns, lebar):
                c.width = Cm(w)
            for i, isi in enumerate([k[1], *k[3]]):
                r = t.add_row()
                sifat = r._tr.get_or_add_trPr()
                sifat.append(OxmlElement('w:cantSplit'))
                if i == 0:
                    sifat.append(OxmlElement('w:tblHeader'))
                for c, x, w, a in zip(r.cells, isi, lebar, k[2]):
                    c.width = Cm(w)
                    p = c.paragraphs[0]
                    p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(2)
                    p.paragraph_format.line_spacing = 1
                    p.alignment = R.CENTER if i == 0 else {'kanan': R.RIGHT, 'tengah': R.CENTER}.get(a, R.LEFT)
                    tulis(p, x, i == 0)
                    for y in p.runs:
                        y.font.size = Pt(9.5)
                    if i == 0:
                        c._tc.get_or_add_tcPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="E7ECEF"/>'))
            d.add_paragraph().paragraph_format.space_after = Pt(2)
        elif j == 'kutip':
            p = d.add_paragraph()
            p.paragraph_format.left_indent = Cm(1)
            tulis(p, k[1])
        elif j == 'kode':
            p = d.add_paragraph()
            r = p.add_run(k[1])
            r.font.name, r.font.size = 'Consolas', Pt(9)
        elif j == 'gambar':
            g = _gambar(asal, k[2])
            d.add_picture(str(g), width=Cm(16))
            d.paragraphs[-1].alignment = R.CENTER
            if k[1]:
                p = d.add_paragraph()
                p.alignment = R.CENTER
                tulis(p, k[1])
        elif j == 'halaman':
            d.add_page_break()
        elif j == 'garis':
            p = d.add_paragraph()
            p._p.get_or_add_pPr().append(parse_xml(f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr>'))
    p = s.footer.paragraphs[0]
    p.alignment = R.CENTER
    for x in ('begin', ' PAGE ', 'end'):
        r = p.add_run()
        if x == ' PAGE ':
            e = OxmlElement('w:instrText')
            e.text = x
        else:
            e = OxmlElement('w:fldChar')
            e.set(qn('w:fldCharType'), x)
        r._r.append(e)
    d.save(hasil)


def _gambar(asal, alamat):
    for dasar in (Path(asal).parent, Path.cwd()):
        if (dasar / alamat).is_file():
            return dasar / alamat
    raise Gagal(f'Gambar tidak ditemukan: {alamat}')


def buat_pdf(asal, hasil):
    from xml.sax.saxutils import escape
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle as G
    from reportlab.lib.units import cm
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import HRFlowable, Image, PageBreak, Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle
    fon = Path(os.environ.get('SystemRoot', r'C:\Windows'), 'Fonts')
    for n, f in [('A', 'arial.ttf'), ('AB', 'arialbd.ttf'), ('AI', 'ariali.ttf'), ('ABI', 'arialbi.ttf'), ('K', 'consola.ttf')]:
        pdfmetrics.registerFont(TTFont(n, str(fon / f)))
    pdfmetrics.registerFontFamily('A', normal='A', bold='AB', italic='AI', boldItalic='ABI')
    dasar = G('d', fontName='A', fontSize=10.5, leading=15, spaceAfter=7)
    J = {0: G('j0', dasar, fontName='AB', fontSize=16, leading=20, alignment=1, spaceAfter=14), 1: G('j1', dasar, fontName='AB', fontSize=13, leading=17, spaceBefore=12, spaceAfter=5, keepWithNext=1),
         2: G('j2', dasar, fontName='AB', fontSize=11.5, leading=15, spaceBefore=9, spaceAfter=4, keepWithNext=1), 3: G('j3', dasar, fontName='AB', spaceBefore=7, spaceAfter=3, keepWithNext=1)}
    kecil = G('k', dasar, fontSize=9, leading=12, spaceAfter=0)
    tanda = {'tebal': '<b>{}</b>', 'miring': '<i>{}</i>', 'kode': '<font face="K">{}</font>', '': '{}'}
    t_ = lambda s: ''.join(tanda[g].format(escape(x).replace('\n', '<br/>')) for x, g in potongan(s))
    o, judul = [], False
    for k in urai(Path(asal).read_text('utf-8-sig')):
        j = k[0]
        if j == 'judul':
            lv = 0 if k[1] == 1 and not judul else min(3, max(1, k[1] - 1))
            judul = judul or k[1] == 1
            o.append(Paragraph(t_(k[2]), J[lv]))
        elif j == 'paragraf':
            o.append(Paragraph(t_(k[1]), dasar))
        elif j == 'daftar':
            hitung = {}
            for lv, no, t in k[1]:
                hitung = {a: b for a, b in hitung.items() if a <= lv}
                if no is not None:
                    hitung[lv] = hitung.get(lv, no - 1) + 1
                    n = hitung[lv]
                    bul = f'{n}.' if lv == 0 else f'{chr(96 + n) if n < 27 else n}.' if lv == 1 else f'({n})'
                else:
                    bul = '–' if lv else '•'
                o.append(Paragraph(t_(t), G('l', dasar, leftIndent=(lv + 1) * 18, bulletIndent=lv * 18, spaceAfter=3, bulletFontName='A', bulletFontSize=10.5), bulletText=bul))
            o.append(Spacer(1, 4))
        elif j == 'tabel':
            rata = {'kiri': 0, 'tengah': 1, 'kanan': 2}
            isi = [[Paragraph(f'<b>{t_(x)}</b>', G('h', kecil, alignment=1)) for x in k[1]]]
            isi += [[Paragraph(t_(x), G('s', kecil, alignment=rata[a])) for x, a in zip(r, k[2])] for r in k[3]]
            o += [Table(isi, colWidths=[w * cm for w in _lebar(k[1], k[3], 15.57)], repeatRows=1, style=TableStyle([
                ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#7a8790')), ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e7ecef')), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                ('LEFTPADDING', (0, 0), (-1, -1), 4), ('RIGHTPADDING', (0, 0), (-1, -1), 4)])), Spacer(1, 10)]
        elif j == 'kutip':
            o.append(Paragraph(t_(k[1]), G('q', dasar, leftIndent=28)))
        elif j == 'kode':
            o.append(Preformatted(k[1], G('c', dasar, fontName='K', fontSize=8.5, leading=11)))
        elif j == 'gambar':
            g = _gambar(asal, k[2])
            w, h = ImageReader(str(g)).getSize()
            z = min(16 * cm / w, 22 * cm / h)
            o.append(Image(str(g), w * z, h * z))
            if k[1]:
                o.append(Paragraph(t_(k[1]), G('ket', dasar, alignment=1)))
        elif j == 'halaman':
            o.append(PageBreak())
        elif j == 'garis':
            o.append(HRFlowable(width='100%', color=colors.HexColor('#7a8790'), spaceBefore=4, spaceAfter=8))

    def kaki(c, d):
        c.setFont('A', 9)
        c.drawCentredString(A4[0] / 2, 1.3 * cm, str(d.page))
    SimpleDocTemplate(str(hasil), pagesize=A4, leftMargin=2.5 * cm, rightMargin=2.5 * cm, topMargin=2.3 * cm, bottomMargin=2.3 * cm, title=Path(hasil).stem).build(o, onFirstPage=kaki, onLaterPages=kaki)


def gambar_baru(skala=100, lapisan=()):
    """Gambar DXF baru dalam milimeter. Mengembalikan (dokumen, ruang_model). lapisan: [(nama, warna 1-255, tebal garis mm)]."""
    import ezdxf
    d = ezdxf.new('R2018', setup=['linetypes'])
    d.header['$INSUNITS'], d.header['$MEASUREMENT'] = 4, 1
    d.styles.add('TEKS', font='arial.ttf')
    for nama, warna, tebal in [('DIMENSI', 1, 0.13), ('TEKS', 7, 0.18), *lapisan]:
        d.layers.add(nama, color=warna, lineweight=int(tebal * 100))
    u = d.dimstyles.new('UKURAN')
    for k, v in dict(dimtxsty='TEKS', dimtxt=2.5 * skala, dimasz=1.5 * skala, dimexe=1.5 * skala, dimexo=2 * skala, dimgap=skala, dimlfac=1, dimscale=1, dimdec=0, dimtad=1, dimtih=0, dimtoh=0, dimblk='ARCHTICK').items():
        u.dxf.set(k, v)
    d.skala = skala
    return d, d.modelspace()


def ukur(d, a, b, jarak):
    """Garis dimensi dari titik a ke b, digeser `jarak` mm dari garis a-b (positif = kiri arah a ke b)."""
    d.modelspace().add_aligned_dim(p1=a, p2=b, distance=jarak, dimstyle='UKURAN', dxfattribs={'layer': 'DIMENSI'}).render()


def tulis(d, teks, titik, tinggi_mm=2.5, rata='MIDDLE_CENTER'):
    """Teks setinggi `tinggi_mm` di kertas pada skala gambar."""
    from ezdxf.enums import TextEntityAlignment as T
    d.modelspace().add_text(teks, height=tinggi_mm * d.skala, dxfattribs={'style': 'TEKS', 'layer': 'TEKS'}).set_placement(titik, align=T[rata])


FORMAT_ANGKA = {'rupiah': '#,##0;[Red]-#,##0', 'angka': '#,##0.00', 'bulat': '#,##0', 'persen': '0.00%', 'tanggal': 'dd/mm/yyyy', 'teks': '@'}


def buat_excel(asal, hasil):
    import datetime as dt
    import openpyxl
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter as huruf
    isi = json.loads(Path(asal).read_text('utf-8-sig'))
    lembar = isi.get('lembar') if isinstance(isi, dict) else None
    if not lembar:
        raise Gagal('Isi JSON harus {"lembar": [{"nama", "judul", "kolom", "baris"}]}')
    w = openpyxl.Workbook()
    w.remove(w.active)
    garis = Border(*[Side(style='thin', color='7A8790')] * 4)
    for lb in lembar:
        s = w.create_sheet(re.sub(r'[\\/*?:\[\]]', '-', str(lb.get('nama') or 'Lembar'))[:31])
        kolom = [k if isinstance(k, dict) else {'judul': k} for k in lb.get('kolom', [])]
        judul = lb.get('judul') or []
        for t in [judul] if isinstance(judul, str) else judul:
            s.append([t])
            s.cell(s.max_row, 1).font = Font(name='Arial', size=12, bold=True)
        i = s.max_row + 2 if judul else 1
        if kolom:
            for j, k in enumerate(kolom, 1):
                c = s.cell(i, j, k.get('judul', ''))
                c.font, c.fill, c.border = Font(name='Arial', size=10, bold=True), PatternFill('solid', fgColor='E7ECEF'), garis
                c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
            s.freeze_panes = s.cell(i + 1, 1)
            s.print_title_rows = f'{i}:{i}'
            i += 1
        for r in lb.get('baris', []):
            r = r if isinstance(r, dict) else {'isi': r}
            g = r.get('gaya', '')
            for j in range(1, max(len(r.get('isi', [])), len(kolom)) + 1):
                v = r['isi'][j - 1] if j <= len(r.get('isi', [])) else None
                f = kolom[j - 1].get('format', '') if j <= len(kolom) else ''
                if isinstance(v, str) and f == 'tanggal' and re.fullmatch(r'\d{4}-\d\d-\d\d', v):
                    v = dt.date.fromisoformat(v)
                c = s.cell(i, j, v)
                c.font, c.border = Font(name='Arial', size=10, bold=g in ('bagian', 'total')), garis
                if g in ('bagian', 'total'):
                    c.fill = PatternFill('solid', fgColor='F3F6F7')
                if f in FORMAT_ANGKA and (not isinstance(v, str) or v.startswith('=')):
                    c.number_format = FORMAT_ANGKA[f]
                c.alignment = Alignment(vertical='top', wrap_text=isinstance(v, str) and not v.startswith('='))
            i += 1
        for t in lb.get('catatan', []):
            i += 1
            s.cell(i, 1, t).font = Font(name='Arial', size=9, italic=True)
        for j, k in enumerate(kolom, 1):
            s.column_dimensions[huruf(j)].width = k.get('lebar') or max(8, min(45, max(len(str(c.value or '')) for c in s[huruf(j)] if c.row >= (len(judul) if isinstance(judul, list) else 1) and not str(c.value or '').startswith('=')) + 3))
        s.page_setup.paperSize, s.page_setup.orientation = 9, 'landscape' if len(kolom) > 6 else 'portrait'
        s.sheet_properties.pageSetUpPr = openpyxl.worksheet.properties.PageSetupProperties(fitToPage=True)
        s.page_setup.fitToHeight = 0
    w.save(hasil)
    try:
        hitung_excel(hasil, hasil)
    except (Gagal, OSError) as e:
        print(f'Catatan: rumus belum dihitung di sini ({e}). Aplikasi akan menghitungnya setelah kamu selesai.')
        return
    print(baca_xlsx(hasil, None)[0][-1])


def utama(a):
    if len(a) < 2 or a[0] in ('-h', '--help'):
        print(__doc__)
        return 0 if a[:1] in (['-h'], ['--help']) else 2
    cara, *sisa = a
    if cara == 'baca':
        print(naskah(sisa[0])[0])
    elif cara == 'siapkan':
        siapkan(sisa[0], sisa[1], set(sisa[2:]))
    elif cara == 'lihat':
        f, m = Path(sisa[0]), Path(sisa[1])
        if f.suffix.lower() == '.pdf':
            import fitz
            for i, h in enumerate(fitz.open(f), 1):
                if i > 30:
                    break
                _png(h, m / f'halaman-{i}.png', 1600)
                print(m / f'halaman-{i}.png')
        elif f.suffix.lower() == '.dxf':
            lihat_dxf(f, m)
        elif f.suffix.lower() == '.dwg':
            with tempfile.TemporaryDirectory(prefix='timai-', ignore_cleanup_errors=True) as d:
                dwg_ke_dxf(f, Path(d) / 'isi.dxf')
                lihat_dxf(Path(d) / 'isi.dxf', m)
        elif f.suffix.lower() in ('.docx', '.doc', '.xlsx', '.xlsm', '.xls'):
            excel = f.suffix.lower().startswith('.xls')
            pdf = _lewat_salinan(f, '.pdf', lambda a, b: _office('Excel' if excel else 'Word', LIHAT_EXCEL if excel else LIHAT_WORD, a, b, 60))
            import fitz
            for i, h in enumerate(fitz.open(stream=pdf), 1):
                if i > 30:
                    break
                _png(h, m / f'halaman-{i}.png', 1400)
                print(m / f'halaman-{i}.png')
        else:
            raise Gagal('lihat hanya untuk Word, Excel, PDF, DXF, dan DWG')
    else:
        buat = {'word': (buat_word, '.docx'), 'pdf': (buat_pdf, '.pdf'), 'excel': (buat_excel, '.xlsx'), 'dwg': (dxf_ke_dwg, '.dwg')}
        if cara not in buat:
            raise Gagal(f'Perintah tidak dikenal: {cara}')
        f, akhiran = buat[cara]
        if len(sisa) != 2 or not sisa[1].lower().endswith(akhiran):
            raise Gagal(f'Pemakaian: {cara} <asal> <hasil{akhiran}>')
        Path(sisa[1]).resolve().parent.mkdir(parents=True, exist_ok=True)
        f(sisa[0], sisa[1])
        print(f'Jadi: {sisa[1]} ({Path(sisa[1]).stat().st_size:,} byte)')
    return 0


if __name__ == '__main__':
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding='utf-8', errors='replace')
    try:
        sys.exit(utama(sys.argv[1:]))
    except (Gagal, OSError, json.JSONDecodeError) as e:
        print(f'GAGAL: {e}', file=sys.stderr)
        sys.exit(1)
