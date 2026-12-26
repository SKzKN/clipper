#!/usr/bin/env python3
"""Turn a folder of finished shortkit Shorts into a Zhorts import package.

Each Short folder holds plan.json, audio/resolved.json, words.json and src/section.mp4. For every Short this writes a
trimmed copy of the footage (only the parts the Short uses, plus handles so cuts can still be moved) and a recipe the
app's importer (#/import) turns into an editable project: cuts, crops, titles, caption lines and the end card.

  python3 tools/shortkit_to_zhorts.py "<batch folder>" exports/<name> --ffmpeg <path> [--client "Client name"]
"""
import argparse, glob, json, os, re, shutil, subprocess, sys

HANDLE = 1.5   # seconds of footage kept either side of every cut
W, H = 1080, 1920

def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: sys.exit('ffmpeg failed:\n' + r.stderr[-1500:])

def probe(ff, path):
    out = subprocess.run([ff, '-hide_banner', '-i', path], capture_output=True, text=True).stderr
    d = re.search(r'Duration: (\d+):(\d+):([\d.]+)', out); v = re.search(r'Video:.*? (\d{3,5})x(\d{3,5})', out)
    return int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]), int(v[1]), int(v[2])

def paper(theme):   # the "paper" family of themes: flat paper with a grid, no blurred footage behind the card
    return theme.get('background', {}).get('texture') in ('graph', 'grid') or theme.get('card', {}).get('chrome') == 'tape'

def kit(theme, client, sample):
    pal, lay = theme['palette'], sample['layouts'][sample['layout']]
    x, y, w, h = lay['card']
    base = 'kit_' + re.sub(r'[^a-z0-9]', '', client.lower())[:12]
    if paper(theme):
        t, e = theme['title'], theme.get('end', {})
        return {
            'id': base + '_paper', 'name': client + ' – Paper', 'client': client,
            'colors': {'bg': pal['bg'], 'bg2': pal['bg2'], 'ink': pal['fg'], 'accent': pal['accent2'], 'accent2': pal['accent2'], 'card': pal['panel'], 'muted': pal['muted']},
            'fonts': {'head': 'Permanent Marker', 'body': 'Permanent Marker', 'label': 'League Spartan'},
            'upper': False, 'corners': 4, 'texture': 'grid', 'rail': False, 'frame': False,
            'caption': {'shape': 'plain', 'bg': pal['bg'], 'text': pal['fg'], 'case': 'sentence', 'font': 'Permanent Marker', 'y': lay['captions']['cy'] / H},
            'title': {'color': pal['fg'], 'line2': pal.get(t.get('line2'), pal['accent2']), 'outline': None, 'width': 0, 'size': t['size'], 'weight': 400, 'leading': 1.29, 'shadow': False},
            'stage': {'card': [x / W, y / H, w / W, h / H], 'radius': 3, 'paper': True, 'grid': pal['line'], 'border': 18, 'borderColor': pal['panel'],
                      'tape': theme.get('card', {}).get('tape', '#E9DFC4').split('@')[0]},
            'end': {'label': True, 'flat': True, 'last': pal.get(e.get('last_color'), pal['accent2']), 'chip': pal.get(e.get('chip_color'), pal['good']), 'logoW': e.get('logo_w', 300)},
            'music': 'none', 'mood': 'Paper collage: his footage as a taped print, marker titles with a red second line; hard cuts, nothing else.',
            'direction': theme.get('about', '')[:380], 'why': theme.get('signature', ''),
        }
    return {
        'id': base, 'name': client + ' – Marker', 'client': client,
        'colors': {'bg': pal['bg'], 'bg2': pal['bg2'], 'ink': pal['fg'], 'accent': pal['accent1'], 'accent2': pal['accent2'], 'card': pal['bg2'], 'muted': '#C9CED6'},
        'fonts': {'head': 'Permanent Marker', 'body': 'Permanent Marker', 'label': 'Permanent Marker'},
        'upper': False, 'corners': theme['card']['radius'], 'texture': 'plain', 'rail': False, 'frame': False,
        'caption': {'shape': 'outline', 'bg': pal['ink'], 'text': pal['fg'], 'case': 'sentence', 'font': 'Permanent Marker', 'y': lay['captions']['cy'] / H, 'stroke': round(theme['caption']['stroke'] * 0.55 / theme['caption']['size'], 3)},
        'title': {'color': pal['fg'], 'outline': pal['ink'], 'width': round(theme['title']['outline_width'] * 0.55, 1), 'size': theme['title']['size'], 'weight': 400, 'leading': 1.22},
        'stage': {'card': [x / W, y / H, w / W, h / H], 'radius': theme['card']['radius'], 'dim': theme['background']['dim'], 'strength': theme['background'].get('strength', 0.5)},
        'music': 'none', 'mood': 'Hand-lettered marker titles over his own footage; hard cuts, nothing else.',
        'direction': theme.get('about', '')[:380], 'why': theme.get('signature', ''),
    }

def convert(folder, out, ff, logo, theme, client):
    plan = json.load(open(f'{folder}/plan.json')); res = json.load(open(f'{folder}/audio/resolved.json'))
    words = json.load(open(f'{folder}/words.json'))
    src = f"{folder}/{plan['source']['video']}"; off = plan['source']['offset']; fps = plan['fps']
    dur, sw, sh = probe(ff, src)
    pieces = [x for x in res['pieces'] if not x['end']]
    lay_of = {x['name']: plan['layouts'][x.get('layout') or plan['layout']] for x in plan['pieces']}
    # footage to keep: every piece with handles, merged where they touch, in source order
    keep = []
    for a, b in sorted((max(0, x['in'] - off - HANDLE), min(dur, x['out'] - off + HANDLE)) for x in pieces):
        if keep and a <= keep[-1][1] + 0.5: keep[-1][1] = max(keep[-1][1], b)
        else: keep.append([a, b])
    keep = [[round(a * fps) / fps, round(b * fps) / fps] for a, b in keep]
    starts, t = [], 0
    for a, b in keep: starts.append(t); t += b - a
    total = t
    def to_new(sec):   # seconds in section.mp4 -> seconds in the trimmed file
        for (a, b), s in zip(keep, starts):
            if a - 1e-6 <= sec <= b + 1e-6: return s + sec - a
        return None
    name = plan['meta']['final']; fname = re.sub(r'[^A-Za-z0-9]+', '-', name).strip('-').lower() + '.mp4'
    if not os.path.exists(f'{out}/{fname}'):
        fc = ''.join(f'[0:v]trim={a}:{b},setpts=PTS-STARTPTS[v{i}];[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS[a{i}];' for i, (a, b) in enumerate(keep))
        fc += ''.join(f'[v{i}][a{i}]' for i in range(len(keep))) + f'concat=n={len(keep)}:v=1:a=1[v][a]'
        run([ff, '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-filter_complex', fc, '-map', '[v]', '-map', '[a]',
             '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-maxrate', '4M', '-bufsize', '8M', '-pix_fmt', 'yuv420p', '-r', str(fps),
             '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', f'{out}/{fname}'])
    # cuts
    cuts = []
    for x in pieces:
        cx, cy, cw, ch = lay_of[x['name']]['crop']
        cuts.append({'in': round(to_new(x['in'] - off), 4), 'duration': round(x['n'] / fps, 4), 'crop': [round(cx / sw, 5), round(cy / sh, 5), round(cw / sw, 5), round(ch / sh, 5)]})
    # caption lines, in the trimmed file's time; the handles get plain 4-word lines so a moved cut is still captioned
    segs = []
    for c in res['captions']:
        text = ' '.join(c['text'].split())
        # a line belongs to the piece it is mostly over (one that starts a frame before a cut belongs after it)
        x = max(pieces, key=lambda q: min(c['f1'], q['f0'] + q['n']) - max(c['f0'], q['f0']))
        f0, f1 = max(c['f0'], x['f0']), min(c['f1'], x['f0'] + x['n'])
        if not text or f1 <= f0: continue
        segs.append({'start': to_new(x['in'] - off + (f0 - x['f0']) / fps), 'end': to_new(x['in'] - off + (f1 - x['f0']) / fps), 'text': text})
    fix = plan['captions'].get('fix', {})
    used = [(x['in'], x['out']) for x in pieces]
    loose, prev = [], None
    for w in words:
        a, b = to_new(w['t0'] - off), to_new(w['t1'] - off)
        inside = any(min(w['t1'], o) - max(w['t0'], i) >= (w['t1'] - w['t0']) * 0.4 for i, o in used)   # said (mostly) inside a piece: already in its caption lines
        txt = fix.get(w['w'].lower(), w['w'])
        if a is None or b is None or inside or not txt: prev = None; continue
        if prev and len(prev['w']) < 4 and a - prev['end'] < 0.6 and not re.search(r'[.!?]$', prev['w'][-1]): prev['w'].append(txt); prev['end'] = b
        else: prev = {'start': a, 'end': b, 'w': [txt]}; loose.append(prev)
    segs += [{'start': s['start'], 'end': s['end'], 'text': ' '.join(s['w'])} for s in loose]
    segs = sorted(({'start': round(s['start'], 3), 'end': round(s['end'], 3), 'text': s['text']} for s in segs), key=lambda s: s['start'])
    # titles: on the timeline (frames from the start of the Short)
    titles = []
    for e, r in zip(plan['events'], res['events']):
        if e['type'] != 'title': continue
        x, y, w, h = e['rect']
        titles.append({'start': round(r['at'] / fps, 4), 'duration': round((r['until'] - r['at']) / fps, 4), 'text': '\n'.join(l for l in (e.get('l1'), e.get('l2')) if l),
                       # paper titles hang from the top of their box (first line one font size down); the others are centred in it
                       'y': round((y + theme['title']['size'] * (1 + 1.29 / 2) if paper(theme) else y + h / 2) / H, 4)})
    end = plan['end']
    initials = re.escape(''.join(w[0] for w in client.split()).upper())   # Shorts are named "<client's initials> 03 Title"; the app shows "03 · Title"
    return {
        'name': re.sub(rf'^{initials} (\d+) ', r'\1 · ', name), 'aspect': '9:16', 'fps': fps,
        'media': [{'key': 'src', 'file': fname, 'name': fname, 'transcript': {'status': 'done', 'lang': 'en', 'engine': 'import', 'lined': True, 'segments': segs, 'text': ' '.join(s['text'] for s in segs), 'seconds': round(total, 1), 'credits': 0}},
                  {'key': 'logo', 'file': logo, 'name': logo}],
        'cuts': cuts, 'titles': titles, 'titleAnim': 'slide' if theme['title'].get('anim') == 'slide' else 'pop',
        'end': {'duration': end['dur'], 'kicker': end.get('kicker', ''), 'headline': '\n'.join(end.get('title', [])), 'button': end.get('chip', ''), 'logo': 'logo'},
        'note': {'source': plan['meta'].get('video'), 'trimmed_seconds': round(total, 2), 'short_seconds': round(res['end'] / fps, 2)},
    }

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('batch'); ap.add_argument('out'); ap.add_argument('--ffmpeg', default='ffmpeg'); ap.add_argument('--client', default='Client')
    a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
    folders = sorted(f for f in glob.glob(a.batch + '/*/') if os.path.exists(f + 'plan.json') and os.path.exists(f + 'audio/resolved.json'))
    first = json.load(open(folders[0] + 'plan.json')); theme = json.load(open(first['theme_file']))
    logo = os.path.basename(first['end']['logo']); shutil.copy(first['end']['logo'], f'{a.out}/{logo}')
    recipes = []
    for f in folders:
        r = convert(f.rstrip('/'), a.out, a.ffmpeg, logo, theme, a.client); recipes.append(r)
        mb = os.path.getsize(f"{a.out}/{r['media'][0]['file']}") / 1e6
        print(f"{r['name']}: {len(r['cuts'])} cuts, {len(r['titles'])} titles, {len(r['media'][0]['transcript']['segments'])} caption lines, {r['note']['trimmed_seconds']}s of footage, {mb:.1f} MB")
    json.dump({'version': 1, 'client': a.client, 'kit': kit(theme, a.client, first), 'projects': recipes}, open(f'{a.out}/manifest.json', 'w'), indent=1)
    print('wrote', f'{a.out}/manifest.json')

if __name__ == '__main__': main()
