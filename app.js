// Field Desk · app
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], main = $('main')
const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
let db, all = [], urls = [], tab = 'Inbox', query = '', rec, dirty = false, editing = false, screen = '', draftFlush = null, editingId = null
const msg = t => $('#msg').textContent = t
const date = r => new Date(r.created).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const when = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const title = r => r.title || r.raw.trim().split(/\s+/).slice(0, 8).join(' ') || r.map && place(r).split(',')[0] || 'Untitled observation'
const tags = r => r.tags.toLowerCase().split(',').map(x => x.trim()).filter(Boolean)
const plain = s => String(s || '').replace(/^\s*(>|##)\s*/gm, '').replace(/\*\*|(^|\s)[*_]|[*_](?=\s|$)/g, '$1')

// Sources. Notes from before 12-17 have one `link`; newer notes keep a `links` list and copy its first URL into `link`,
// so older copies of the app still show one source.
const loose = u => typeof u === 'string' && /^https?:\/\//i.test(u)
const isUrl = u => loose(u) && !/\s/.test(u)
const links = r => Array.isArray(r.links) ? r.links : r.link ? [{ url: r.link, label: '' }] : []
const host = u => { if (isMap(u)) return 'Google Maps'; try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }
const fixUrl = u => { u = String(u || '').trim(); return !u || /^[a-z][\w+.-]*:/i.test(u) ? u : 'https://' + u.replace(/^\/+/, '') }

// Place: a name you can edit. It opens in Google Maps: the link it was pasted from (map), else a pin at its position (geo),
// else a search for the name.
const place = r => typeof r.place === 'string' ? r.place : ''
const mapUrl = r => r.map || 'https://www.google.com/maps' + (r.geo || place(r) ? '/search/?api=1&query=' + encodeURIComponent(r.geo ? r.geo.lat + ',' + r.geo.lon : place(r)) : '')

// Google Maps links. A full link, from a browser's address bar, carries the place's name and position. The short link
// the phone app copies (maps.app.goo.gl) carries neither, and Google does not let a web page look behind it.
function isMap(u) {
  try {
    let p = new URL(u), h = p.hostname.replace(/^www\./, ''), google = /^(maps\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(h)
    return h === 'maps.app.goo.gl' || google && h.startsWith('maps.') || (google || h === 'goo.gl') && /^\/maps(\/|$)/.test(p.pathname)
  } catch { return false }
}
const latLon = s => { let m = /^\s*(?:loc:)?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/.exec(s || ''); return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? { lat: +(+m[1]).toFixed(6), lon: +(+m[2]).toFixed(6) } : null }
// { url, name, geo, street } from a Google Maps link or copied coordinates; null when the text holds neither.
function readMap(text) {
  let t = String(text || ''), u = (t.match(/https?:\/\/[^\s<>"]+/i) || [''])[0]
  if (!u) { let g = latLon(t); return g && { url: mapUrl({ geo: g }), name: '', geo: g, street: '' } }
  if (!isMap(u)) return null
  let p = new URL(u), words = s => { try { return decodeURIComponent(s.replace(/\+/g, ' ')).trim() } catch { return '' } }
  for (let k of ['entry', 'g_ep', 'g_st', 'lucs']) p.searchParams.delete(k) // tracking, not part of the place
  let path = p.pathname.replace(/%21/g, '!').replace(/%40/g, '@').replace(/%2C/gi, ','), at = path.match(/@(-?\d+\.\d+,-?\d+\.\d+)/), pin = [...path.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)].pop()
  let q = p.searchParams.get('query') || p.searchParams.get('q') || words((path.match(/^\/maps\/(?:place|search)\/([^/@][^/]*)/) || [])[1] || '')
  let name = latLon(q) || /\d°/.test(q) || /^[2-9A-Z]{4,8}\+[2-9A-Z]{2,3}\b/.test(q) ? '' : q, street = ''
  if (/@[^/]*,3a,/.test(path) && /!1e1(!|$)/.test(path) || p.searchParams.get('map_action') === 'pano') {
    let d = path.match(/!5s(\d{4})(\d\d)\d\dT/)
    street = 'Street View' + (d ? ', ' + new Date(+d[1], d[2] - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '')
  }
  // The @ numbers are where the map was looking, so they count only when the link is just a view or a Street View.
  let geo = latLon(q) || (pin && latLon(pin[1] + ',' + pin[2])) || latLon(p.searchParams.get('viewpoint')) || (at && (street || /^\/maps\/@/.test(path)) ? latLon(at[1]) : null)
  if (!name && !geo) name = t.slice(0, t.indexOf(u)).split('\n').map(x => x.trim().replace(/:$/, '')).filter(x => x && !/^[\d\s()+.·★-]+$/.test(x)).join(', ').slice(0, 120)
  return { url: p.href, name, geo, street }
}
const mapName = u => { let m = readMap(u); return m ? [m.name, m.street].filter(Boolean).join(' · ') : '' }

const fail = e => { msg('Could not complete action. ' + (e.message || e)); scrollTo(0, 0) }
window.onunhandledrejection = e => fail(e.reason)
window.onbeforeunload = e => { if (dirty) { e.preventDefault(); e.returnValue = true } }
function run(fn) { return new Promise((ok, no) => { let t = db.transaction('notes', 'readwrite'), q = fn(t.objectStore('notes')); t.oncomplete = () => ok(q?.result); t.onabort = () => no(t.error) }) }
// iPhone Safari can lose a photo when a note read from storage is written back with the same file objects.
// Copy every attachment into memory before each write. A file that can no longer be read is kept as it is, and sync repairs it from Drive.
async function solid(r) { if (!r?.files) return r; let files = []; for (let f of r.files) { try { files.push(new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified })) } catch { files.push(f) } } return { ...r, files } }
async function readable(f) { try { await f.slice(0, 16).arrayBuffer(); return true } catch { return false } }
let open = indexedDB.open('fielddesk', 1)
open.onupgradeneeded = () => open.result.createObjectStore('notes', { keyPath: 'id' })
open.onerror = () => fail(open.error)
open.onsuccess = async () => { db = open.result; await reload(); home(); navigator.storage?.persist?.(); syncNow(false) }
async function reload() { all = (await run(s => s.getAll())).sort((a, b) => b.updated - a.updated); driveStatus() }
function refreshList() { if (screen === 'home' && $('#list')) { list(); drawTagRow() } }
const validNote = r => !!r && /^[a-f0-9-]{36}$/.test(r.id) && ['Reviewed', 'Inbox', 'Archive'].includes(r.state)
  && ['raw', 'title', 'tags', 'text', 'link'].every(k => typeof r[k] === 'string') && (!r.link || loose(r.link))
  && Array.isArray(r.files) && r.files.every(f => f && typeof f.name === 'string' && typeof f.type === 'string')
  && Number.isFinite(r.created) && Number.isFinite(r.updated)
  && (r.links == null || Array.isArray(r.links) && r.links.every(l => l && loose(l.url) && typeof l.label === 'string'))
  && (r.caps == null || Array.isArray(r.caps) && r.caps.every(c => typeof c === 'string'))
  && (r.place == null || typeof r.place === 'string')
  && (r.geo == null || Number.isFinite(r.geo.lat) && Number.isFinite(r.geo.lon))
  && (r.map == null || r.map === '' || loose(r.map))
async function shrink(f) {
  if (FD.keepFullPhotos || !f.type.startsWith('image/') || /gif|svg/.test(f.type)) return f
  try {
    let b = await createImageBitmap(f, { imageOrientation: 'from-image' }), max = 2400, k = Math.min(1, max / Math.max(b.width, b.height))
    if (k === 1 && f.size < 1.5e6 && !/hei[cf]/.test(f.type)) { b.close(); return f }
    let c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close()
    let out = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85)); if (!out || (out.size >= f.size && !/hei[cf]/.test(f.type))) return f
    return new File([out], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: f.lastModified })
  } catch { return f }
}
navigator.serviceWorker?.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => $('#offline').textContent = 'This device · Offline ready').catch(() => $('#offline').textContent = 'This device · Offline unavailable')
function url(f) { let u = URL.createObjectURL(f); urls.push(u); return u }
function page(html) { screen = ''; closeLightbox(); urls.forEach(u => URL.revokeObjectURL(u)); urls = []; editing = false; dirty = false; draftFlush = null; editingId = null; msg(''); main.innerHTML = html; scrollTo(0, 0) }
function leave() { if (rec) { alert('Stop recording first.'); return false } if (dirty && !confirm('Discard unsaved edits?')) return false; if (editing && editingId) dropDraft(editingId); return true }
const art='<svg viewBox="0 0 460 300" aria-hidden="true"><defs><pattern id="grid" width="15" height="15" patternUnits="userSpaceOnUse"><path d="M0 15V0H15" stroke="#bfc0b6" fill="none"/></pattern></defs><rect width="460" height="300" fill="url(#grid)"/><g stroke="#242721" fill="#f8f7f2" stroke-width="1.3"><path d="M50 234L258 124L415 190L207 282Z" fill="#b8b9b1"/><path d="M76 221V96L235 36L369 92V217L210 277Z"/><path d="M210 277V152L369 92V217Z" fill="#242721"/><path d="M76 96L210 152M235 36V99L152 128" fill="none"/>'+[0,1,2,3,4,5].map(i=>'<path transform="translate('+i*25+' '+i*-9.4+')" d="M217 162l17 -6v95l-17 6Z"/>').join('')+'<path d="M105 233V148L174 177V262Z" fill="#ed5428"/><path d="M139 163V248M76 117l134 56M235 99L294 121" fill="none"/></g></svg>'

// Unsaved captures survive the app being closed. The open capture is copied to a small separate database as you work
// (text a moment after you type, photos and recordings when they change) and removed once you save or discard it.
let draftsP, draftChain = Promise.resolve()
const draftsDb = () => draftsP || (draftsP = new Promise((ok, no) => { let q = indexedDB.open('fielddesk-drafts', 1); q.onupgradeneeded = () => q.result.createObjectStore('drafts'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) }))
async function draftOp(fn) { let d = await draftsDb(); return new Promise((ok, no) => { let t = d.transaction('drafts', 'readwrite'), q = fn(t.objectStore('drafts')); t.oncomplete = () => ok(q?.result); t.onabort = () => no(t.error) }) }
const queueDraftWrite = fn => (draftChain = draftChain.then(fn).catch(e => console.warn('Draft not saved', e)))
const writeDraft = fn => queueDraftWrite(() => draftOp(fn))
const dropDraft = id => writeDraft(s => { s.delete('t:' + id); s.delete('f:' + id) })
async function listDrafts() {
  await draftChain
  let rows = await draftOp(s => s.getAll()), out = []
  for (let t of rows.filter(x => x.kind === 't')) out.push({ ...t, files: rows.find(x => x.kind === 'f' && x.id === t.id)?.files })
  for (let f of rows.filter(x => x.kind === 'f' && !out.some(t => t.id === x.id))) dropDraft(f.id) // photos left from a capture already saved
  return out.sort((a, b) => b.saved - a.saved)
}
function resume(d) {
  let base = all.find(o => o.id === d.id) || { id: d.id, state: d.state || 'Inbox', created: d.created || Date.now(), files: [], raw: '', title: '', tags: '', text: '', link: '' }
  edit({ ...base, ...d.fields, files: d.files || base.files }, true)
}
async function showDrafts() {
  let ds = await listDrafts(), box = $('#drafts'); if (!box || screen !== 'home') return
  box.innerHTML = ds.map(d => '<div class="draftbar row"><span><small>UNSAVED CAPTURE · ' + when(d.saved) + '</small><br>' + esc(title({ ...d.fields, raw: d.fields.raw || '' })) + '</span><span class=row><button class=dark data-resume="' + d.id + '">Resume</button><button data-discard="' + d.id + '">Discard</button></span></div>').join('')
  box.onclick = async e => {
    let b = e.target.closest('button'); if (!b) return
    if (b.dataset.resume) resume(ds.find(d => d.id === b.dataset.resume))
    else if (b.dataset.discard && confirm('Discard this unsaved capture?')) { await dropDraft(b.dataset.discard); showDrafts() }
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (rec) rec.stop(); draftFlush?.() } })
addEventListener('pagehide', () => draftFlush?.())

function home() {
  page('<div class=row><h1>Field notes</h1><button class=hot id=new>＋ Capture</button></div><div id=drafts></div><nav>' + ['Inbox', 'Reviewed', 'Archive', 'All'].map(x => '<button class="' + (x === tab ? 'on' : '') + '">' + x + '</button>').join('') + '<input type=search placeholder="Search notes, places and tags" aria-label="Search" value="' + esc(query) + '"></nav><div id=tagrow class=tagrow></div><div id=list></div>')
  screen = 'home'; $('#new').onclick = () => edit()
  $$('nav button').forEach(b => b.onclick = () => { tab = b.textContent; home() })
  $('nav input').oninput = e => { query = e.target.value; list() }
  list(); drawTagRow(); showDrafts()
}
const hay = r => [title(r), r.raw, r.text, r.tags, place(r), ...links(r).flatMap(l => [l.url, l.label, mapName(l.url)]), ...(r.caps || [])].join(' ').toLowerCase()
function list() {
  let q = query.toLowerCase(), rows = all.filter(r => (tab === 'All' || tab === r.state) && hay(r).includes(q))
  if (!all.length && !query && tab === 'Inbox') { $('#list').innerHTML = '<div class=hero>' + art + '<div><small>PRIVATE NOTEBOOK</small><h2>Start with a detail.</h2><p>Photograph a doorway, record a thought or keep a link. You can sort it out later.</p><button class=dark>Make a field note</button></div></div>'; $('.hero button').onclick = () => edit(); return }
  $('#list').innerHTML = cards(rows) + (rows.length ? '' : '<p>No notes here yet.</p>')
  bindCards()
}
function cards(rows) {
  return '<div class=grid>' + rows.map(r => {
    let img = r.files.find(f => f.type.startsWith('image/')), n = r.files.length
    return '<button class=card data-id="' + r.id + '">' + (img ? '<img alt="" src="' + url(img) + '">' : '') + '<small>' + date(r) + (place(r) ? ' · ' + esc(place(r)) : '') + '</small><strong>' + esc(title(r)) + '</strong>' + esc(plain(r.text || r.raw || links(r)[0]?.url || '').slice(0, 135)) + '<br><small>' + esc([r.tags, r.state, n ? n + (n === 1 ? ' file' : ' files') : ''].filter(Boolean).join(' · ')) + '</small></button>'
  }).join('') + '</div>'
}
function bindCards(back) { $$('.card').forEach(b => b.onclick = () => view(all.find(r => r.id === b.dataset.id), back)) }
function drawTagRow() {
  let n = {}, box = $('#tagrow'); if (!box) return
  all.forEach(r => tags(r).forEach(t => n[t] = (n[t] || 0) + 1))
  box.innerHTML = Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 24).map(([t, c]) => '<button class=tag data-tag="' + esc(t) + '">' + esc(t) + ' <span>' + c + '</span></button>').join('')
}
// Every note with one tag, as its own page.
function tagPage(t) {
  let rows = all.filter(r => tags(r).includes(t))
  page('<div class="row left"><button id=back>Field notes</button></div><small class=kicker>TAG · ' + rows.length + (rows.length === 1 ? ' NOTE' : ' NOTES') + '</small><h1>' + esc(t) + '</h1><div id=list></div>')
  screen = 'tag'; $('#back').onclick = home
  $('#list').innerHTML = cards(rows); bindCards(() => tagPage(t))
}
document.addEventListener('click', e => { let b = e.target.closest('button.tag[data-tag]'); if (b && !editing) tagPage(b.dataset.tag) })

// Light styling for the draft: a blank line starts a paragraph, "> " makes a pull quote, "## " a subhead, *italic*, **bold**.
// When the piece has more than one paragraph, the first is set larger as its opening.
function prose(s) {
  let inline = t => esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])[*_]([^\s*_](?:[^*_\n]*[^\s*_])?)[*_](?=[\s).,;:!?]|$)/g, '$1<em>$2</em>').replace(/\n/g, '<br>')
  let blocks = String(s || '').replace(/\r/g, '').split(/\n[ \t]*\n/).map(b => b.trim()).filter(Boolean), multi = blocks.length > 1, opened = false, out = []
  for (let b of blocks) {
    if (/^##/.test(b)) { let [h, ...rest] = b.split('\n'); out.push('<h3>' + inline(h.replace(/^#+\s*/, '')) + '</h3>'); b = rest.join('\n').trim(); if (!b) continue }
    if (/^>/.test(b)) { out.push('<blockquote>' + inline(b.replace(/^>\s?/gm, '')) + '</blockquote>'); continue }
    out.push('<p' + (multi && !opened ? ' class=dek' : '') + '>' + inline(b) + '</p>'); opened = true
  }
  return out.join('')
}
// Copy the observation into the draft with clean spacing. Your own line breaks stay paragraphs;
// one long dictated block is split into paragraphs of a few sentences.
function tidy(s) {
  let fix = p => { p = p.replace(/[ \t]+/g, ' ').replace(/ ([,.;:!?])/g, '$1').replace(/(^|\s)i(?=[\s,;:!?'’]|$)/g, '$1I').replace(/([.!?]["”’)]?\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase()).trim(); return p && p[0].toUpperCase() + p.slice(1) }
  let paras = String(s || '').replace(/\r/g, '').split(/\n+/).map(fix).filter(Boolean)
  if (paras.length === 1 && paras[0].length > 420) {
    let out = [], cur = ''
    for (let x of paras[0].match(/[^.!?]+(?:[.!?]+["”’)]*|$)\s*/g) || []) { cur += x; if (cur.length > 260) { out.push(cur.trim()); cur = '' } }
    if (cur.trim()) out.push(cur.trim())
    paras = out
  }
  return paras.join('\n\n')
}

// Street and neighbourhood for a position, from OpenStreetMap's free lookup. Only the coordinates are sent.
// Set placeLookup: 'off' in config.js to keep positions on the phone; you then type place names yourself.
// With a name already known from Google Maps, only the town is added to it.
async function placeName(g, known = '') {
  if (FD.placeLookup === 'off' || !navigator.onLine) return ''
  try {
    let r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=' + g.lat + '&lon=' + g.lon + '&accept-language=' + encodeURIComponent(navigator.language || 'en'))
    if (!r.ok) return ''
    let j = await r.json(), a = j.address || {}
    let road = a.road || a.pedestrian || a.footway || a.path || a.square, area = a.neighbourhood || a.quarter || a.suburb || a.city_district
    let town = a.city || a.town || a.village || a.hamlet || a.municipality || a.county, poi = j.name && j.name !== road ? j.name : ''
    if (known) return town && !known.toLowerCase().includes(town.toLowerCase()) ? known + ', ' + town : known
    return [...new Set((poi ? [poi, road, town] : [road, area, town]).filter(Boolean))].join(', ')
  } catch { return '' }
}
// Google's places: names near a position, and suggestions as you type. Needs a Google Maps key, entered under Archive & setup.
// The key stays in this browser: it is not in the app's public files, the Drive copies or the backups.
const mapsKey = () => localStorage.fdMapsKey || ''
async function google(path, mask, body, key = mapsKey()) {
  let r = await fetch('https://places.googleapis.com/v1/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, ...(mask ? { 'X-Goog-FieldMask': mask } : {}) }, body: body && JSON.stringify(body) })
  let j = await r.json().catch(() => ({}))
  if (!r.ok) throw Error(j.error?.message || 'Google Maps answered ' + r.status)
  return j
}
// "Name, street, town" from a Google place.
function googleName(p, name) {
  let part = (...ts) => { for (let t of ts) { let c = (p.addressComponents || []).find(c => c.types?.includes(t)); if (c) return c.longText } }
  let road = part('route'), town = part('locality', 'postal_town', 'administrative_area_level_3', 'administrative_area_level_2')
  return { full: [...new Set([name, road, town].filter(Boolean))].join(', '), street: road ? [...new Set([road, part('neighborhood', 'sublocality'), town].filter(Boolean))].join(', ') : '' }
}
// Places around a position, nearest first, then the street itself.
async function googleNear(g) {
  let j = await google('places:searchNearby', 'places.displayName,places.addressComponents,places.googleMapsUri', { maxResultCount: 6, rankPreference: 'DISTANCE', languageCode: navigator.language || 'en', locationRestriction: { circle: { center: { latitude: g.lat, longitude: g.lon }, radius: 80 } } })
  let rows = (j.places || []).filter(p => p.displayName?.text).map(p => ({ main: p.displayName.text, name: googleName(p, p.displayName.text).full, street: googleName(p).street, map: p.googleMapsUri || '', geo: g }))
  let street = rows.find(x => x.street)?.street
  return street ? [...rows, { main: street, sub: 'Just the street', name: street, map: '', geo: g }] : rows
}
async function googleSuggest(input, near, sessionToken) {
  let j = await google('places:autocomplete', '', { input, sessionToken, languageCode: navigator.language || 'en', ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lon }, radius: 30000 } } } : {}) })
  return (j.suggestions || []).map(x => x.placePrediction).filter(Boolean).slice(0, 5).map(p => ({ id: p.placeId, main: p.structuredFormat?.mainText?.text || p.text?.text || '', sub: p.structuredFormat?.secondaryText?.text || '' }))
}
async function googlePlace(x, sessionToken) {
  let p = await google('places/' + encodeURIComponent(x.id) + '?sessionToken=' + encodeURIComponent(sessionToken), 'location,addressComponents,googleMapsUri')
  return { name: googleName(p, x.main).full, map: p.googleMapsUri || '', geo: p.location ? { lat: +p.location.latitude.toFixed(6), lon: +p.location.longitude.toFixed(6) } : null }
}

// Suggestions without a key, from Photon, a free search over OpenStreetMap. It receives the typed text and the position
// rounded to about a kilometre. It looks around you first, then everywhere if little turns up.
async function freeSuggest(input, near) {
  let ask = async (local, text = input) => {
    let q = new URLSearchParams({ q: text, limit: 6, lang: 'en' })
    if (text !== input) q.set('layer', 'street')
    if (near) { let lat = +near.lat.toFixed(2), lon = +near.lon.toFixed(2); q.set('lat', lat); q.set('lon', lon); if (local) q.set('bbox', [lon - .5, lat - .4, lon + .5, lat + .4].map(n => n.toFixed(2)).join(',')) }
    let r = await fetch('https://photon.komoot.io/api/?' + q); if (!r.ok) throw Error('Photon ' + r.status)
    return (await r.json()).features || []
  }
  // A house number can throw the search off: drop matches that share only the number, and look for the street on its own.
  let number = (input.match(/^\d+[a-z]?(?=\s+\S)/i) || [''])[0], rest = input.slice(number.length).trim(), typed = rest.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []
  let fits = f => { let p = f.properties || {}, own = [p.name, p.street].join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u); return !number || !typed.length || typed.some(w => own.some(o => o.startsWith(w))) }
  let found = near ? (await ask(true)).filter(fits) : []
  if (near && number && rest.length > 2 && !found.length) found = (await ask(true, rest)).filter(fits)
  if (found.length < (number ? 1 : 3)) found = [...found, ...(await ask(false)).filter(fits)]
  let seen = new Set(), rows = []
  for (let f of found) {
    let p = f.properties || {}, [lon, lat] = f.geometry?.coordinates || [], street = p.type === 'street' ? p.name : p.street, town = p.type === 'city' ? '' : p.city || p.locality || p.district || p.county
    let line = [number || !p.name ? p.housenumber : '', street].filter(Boolean).join(' '), guess = number && p.type === 'street' && street
    if (guess) line = number + ' ' + street // the street is mapped but not this number: keep the number, without a pin
    let named = p.type === 'street' ? '' : p.name, main = named || line; if (!main) continue
    let name = [...new Set([main, line, town || p.state].filter(Boolean))].join(', '); if (seen.has(name)) continue; seen.add(name)
    rows.push({ main, sub: [...new Set([named && line, town, p.state, p.countrycode !== 'US' && p.country].filter(Boolean))].join(', '), name, map: '', geo: guess || !Number.isFinite(lat) ? null : { lat: +lat.toFixed(6), lon: +lon.toFixed(6) } })
  }
  return rows.slice(0, 5)
}

// The position saved inside a JPEG photo, if the phone kept it: { lat, lon } or null.
async function photoGeo(f) {
  if (!/jpe?g/i.test(f.type)) return null
  try {
    let v = new DataView(await f.slice(0, 256 * 1024).arrayBuffer()), o = 2
    if (v.getUint16(0) !== 0xFFD8) return null
    while (o + 10 < v.byteLength) {
      let m = v.getUint16(o), len = v.getUint16(o + 2)
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) return null
      if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) { // "Exif"
        let t = o + 10, le = v.getUint16(t) === 0x4949, u16 = p => v.getUint16(t + p, le), u32 = p => v.getUint32(t + p, le)
        let ifd = p => { let out = {}; for (let i = 0, n = u16(p); i < n; i++) out[u16(p + 2 + i * 12)] = p + 2 + i * 12; return out }
        let gp = ifd(u32(4))[0x8825]; if (gp == null) return null
        let g = ifd(u32(gp + 8)), ref = e => e == null ? '' : String.fromCharCode(v.getUint8(t + e + 8))
        let deg = e => { if (e == null) return NaN; let p = u32(e + 8), q = i => u32(p + i * 8) / u32(p + i * 8 + 4); return q(0) + q(1) / 60 + q(2) / 3600 }
        let lat = deg(g[2]) * (ref(g[1]) === 'S' ? -1 : 1), lon = deg(g[4]) * (ref(g[3]) === 'W' ? -1 : 1)
        return Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) ? { lat: +lat.toFixed(6), lon: +lon.toFixed(6) } : null
      }
      o += 2 + len
    }
  } catch { }
  return null
}

function edit(r = { id: crypto.randomUUID(), state: 'Inbox', created: Date.now(), files: [], raw: '', title: '', tags: '', text: '', link: '' }, resumed = false) {
  let files = [...r.files], caps = files.map((f, i) => (r.caps || [])[i] || ''), src = links(r).map(l => ({ url: l.url, label: l.label || '' }))
  let isNew = !all.some(o => o.id === r.id), draftTimer
  // The place: its position (geo), its Google Maps link (map) and where it came from: 'here', 'photo', 'maps' or 'typed'.
  // auto is the name filled in for the position (null while it is looked up); turn drops a lookup that ends after the place changed.
  let geo = r.geo || null, map = r.map || '', from = place(r) ? 'typed' : '', auto = place(r) === 'Google Maps place' ? '' : geo || map ? place(r) : '', unnamed = false, turn = 0
  // Google's suggestions: what is listed, the places near the position, where to search around, and the search session (for billing).
  let options = [], nearby = [], near = geo, session = '', typing
  page(`<article><div class=row><button id=back>Cancel</button><small>${date(r)}</small><button class=dark id=save>Save note</button></div>
<div class=actions><label class=btn>＋ Photos / files<input hidden multiple type=file accept="image/*,audio/*,application/pdf" id=files></label><button id=record>● Record audio</button></div>
<textarea id=raw aria-label="Observation" placeholder="What caught your eye? Use keyboard dictation for text.">${esc(r.raw)}</textarea>
<small>Kept on this device as you go, even if the app closes. Recordings are saved as audio only.</small>
<div class=editmedia id=media></div>
<label for=place>Place</label><div class=row><input id=place value="${esc(place(r))}" placeholder="Start typing a place or address" autocomplete=off><button id=locate>◎ Locate</button></div><small id=placeinfo></small>
<div id=places></div>
<label for=title>Title · optional</label><input id=title value="${esc(r.title)}">
<label for=tags>Tags · comma separated</label><input id=tags value="${esc(r.tags)}" placeholder="lettering, façades"><div id=suggestions class="row left"></div>
<label>Sources</label><div id=sources></div><div class="row left"><button id=addlink>＋ Add link</button><button id=paste>Paste link</button></div>
<label for=text>Edited draft</label><textarea id=text placeholder="Keep the original observation intact above.">${esc(r.text)}</textarea>
<small>Blank line = new paragraph · &gt; pull quote · ## subhead · *italic* · **bold**. The first paragraph opens the piece.</small>
<button id=generate>Tidy from observation</button>
<div class="line row"><small>Private · ${r.state}</small><button class=dark id=done>Save note</button></div></article>`)
  editing = true; editingId = r.id; if (resumed) dirty = true
  const here = () => editing && editingId === r.id
  const info = t => { if (here()) $('#placeinfo').textContent = t }
  const drawMedia = () => {
    let lead = files.findIndex(f => f.type.startsWith('image/'))
    $('#media').innerHTML = files.map((f, i) => {
      let u = url(f), img = f.type.startsWith('image/'), aud = f.type.startsWith('audio/')
      return '<figure class="' + (img ? '' : 'aud') + '">' + (img ? '<img alt="" src="' + u + '">' : '') + '<div>'
        + (aud ? '<audio controls src="' + u + '"></audio>' : img ? '' : '<a class=file download="' + esc(f.name) + '" href="' + u + '">' + esc(f.name) + '</a>')
        + (img || aud ? '<input class=cap data-c=' + i + ' placeholder="Caption" value="' + esc(caps[i]) + '">' : '')
        + '<div class="row left tools"><small>' + (i === lead ? 'Lead photo' : img ? 'Photo' : aud ? 'Audio' : 'File') + '</small>'
        + (i ? '<button class=clean data-up=' + i + ' aria-label="Move up">↑</button>' : '') + (i < files.length - 1 ? '<button class=clean data-down=' + i + ' aria-label="Move down">↓</button>' : '')
        + '<button class=clean data-rm=' + i + '>Remove</button></div></div></figure>'
    }).join('')
  }
  const drawSrc = () => { $('#sources').innerHTML = src.map((l, i) => '<div class=src><input class=url data-s=' + i + ' type=url inputmode=url placeholder="https://…" value="' + esc(l.url) + '"><div class=row><input class=lab data-s=' + i + ' placeholder="' + (isMap(l.url) && !mapName(l.url) ? 'Name of this place' : 'Label · optional') + '" value="' + esc(l.label) + '"><button class=clean data-xs=' + i + '>Remove</button></div></div>').join('') }
  const collect = () => {
    let o = { raw: $('#raw').value.trim(), title: $('#title').value.trim(), tags: $('#tags').value.trim(), text: $('#text').value.trim(), place: $('#place').value.trim() || (unnamed ? 'Google Maps place' : ''), caps: caps.map(c => (c || '').trim()) }
    let keep = o.place && pinned(o.place); o.map = keep ? map : ''; o.geo = keep ? geo : null
    o.links = src.map(l => ({ url: fixUrl(l.url), label: l.label.trim() })).filter(l => l.url); o.link = o.links[0]?.url || ''
    return o
  }
  const saveText = () => { if (!here() || !dirty) return; let d = { kind: 't', id: r.id, created: r.created, state: r.state, fields: collect(), saved: Date.now() }; writeDraft(s => s.put(d, 't:' + r.id)) }
  const queueDraft = () => { clearTimeout(draftTimer); draftTimer = setTimeout(saveText, 700) }
  const saveFiles = () => { let snap = [...files]; queueDraftWrite(async () => { let copies = (await solid({ files: snap })).files; await draftOp(s => s.put({ kind: 'f', id: r.id, files: copies }, 'f:' + r.id)) }) }
  const changed = () => { dirty = true; drawMedia(); saveFiles(); queueDraft() }
  draftFlush = () => { clearTimeout(draftTimer); saveText() }
  // Editing the filled-in name keeps its pin and link. Typing a different place drops them, and the place then opens as a search.
  // The town is left out of the comparison: two places in one city share it.
  const pinned = v => {
    if (auto === null) return false
    if (!auto || v === auto) return true
    let words = s => s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [], own = words(auto.split(',').slice(0, -1).join(' ') || auto)
    return words(v).some(w => own.includes(w))
  }
  const showPlaces = (rows, heading) => {
    options = rows; if (!here()) return
    $('#places').innerHTML = rows.length ? '<small>' + heading + '</small>' + rows.map((x, i) => '<button data-p=' + i + '><span>' + esc(x.main) + '</span>' + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</button>').join('') : ''
  }
  const usePosition = async (g, how, { source = 'here', mark = true, link = '', name = '' } = {}) => {
    let mine = ++turn, found = '', by = '', trouble = ''; geo = near = g; map = link; from = source; auto = name || null; unnamed = false; nearby = []; showPlaces([]); if (mark) dirty = true
    if (name) $('#place').value = name
    info(how + ' · looking up the place…')
    if (!name && mapsKey() && navigator.onLine) {
      try {
        let rows = await googleNear(g); if (!here() || mine !== turn) return
        if (rows.length) { nearby = rows; found = rows[0].name; by = 'Google Maps'; if (!link) map = rows[0].map }
      } catch (e) { trouble = 'Google Maps: ' + e.message }
    }
    if (!found && !name.includes(',')) { found = await placeName(g, name); if (found && found !== name) by = 'place names © OpenStreetMap' }
    if (!here() || mine !== turn) return
    auto = found || name
    if (auto) $('#place').value = auto
    info([how, auto ? 'edit as needed' : 'type the place name', by, trouble].filter(Boolean).join(' · '))
    if (nearby.length && (source === 'here' && mark || document.activeElement === $('#place'))) showPlaces(nearby, 'NEARBY · GOOGLE MAPS')
    queueDraft()
  }
  // Suggestions while typing, a moment after the last letter. A failed search leaves the typed name as it is.
  const suggest = v => {
    clearTimeout(typing); let key = mapsKey(), mine = turn, live = () => here() && mine === turn
    if (v.length < (key ? 2 : 3) || !navigator.onLine || !key && FD.placeLookup === 'off') return showPlaces([])
    typing = setTimeout(async () => {
      if (key) {
        session ||= crypto.randomUUID()
        try { let rows = await googleSuggest(v, near, session); if (live()) showPlaces(rows, 'GOOGLE MAPS'); return }
        catch (e) { if (live()) info('Google Maps: ' + e.message); if (FD.placeLookup === 'off') return live() && showPlaces([]) }
      }
      try { let rows = await freeSuggest(v, near); if (live()) showPlaces(rows, 'SUGGESTIONS · © OPENSTREETMAP') } catch { if (live()) showPlaces([]) }
    }, key ? 250 : 400)
  }
  const choose = async x => {
    let mine = ++turn; clearTimeout(typing); showPlaces([]); from = 'maps'; unnamed = false; dirty = true
    let key = x.id || x.map, set = p => { auto = p.name; geo = p.geo; map = p.map; $('#place').value = p.name; info((key ? 'From Google Maps · ' : '') + 'Edit as needed'); queueDraft() }
    if (!x.id) return set(x)
    let s = session; session = ''
    set({ name: [x.main, x.sub].filter(Boolean).join(', '), geo: null, map: '' })
    try { let p = await googlePlace(x, s); if (here() && mine === turn) set(p) } catch (e) { if (here() && mine === turn) info('Google Maps: ' + e.message) }
  }
  const locate = mark => {
    if (!navigator.geolocation) return info('Location is not available here. Type the place.')
    let mine = ++turn
    info('Finding your location…')
    navigator.geolocation.getCurrentPosition(p => { if (here() && mine === turn) usePosition({ lat: +p.coords.latitude.toFixed(6), lon: +p.coords.longitude.toFixed(6) }, 'From your location', { mark }) },
      e => { if (mine === turn) info(e.code === 1 ? 'Location is off for Field Desk. Type the place, or allow location for it in Settings.' : 'Could not find your location. Type the place.') },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 })
  }
  // A Google Maps link (or copied coordinates) becomes the place. Returns false when the text holds neither.
  const useMap = text => {
    let m = readMap(text); if (!m) return false
    if (m.geo) { usePosition(m.geo, 'Linked to Google Maps', { source: 'maps', link: m.url, name: m.name }); return true }
    turn++; map = m.url; geo = null; auto = m.name; unnamed = false; dirty = true; showPlaces([])
    if (m.name) $('#place').value = m.name
    else if (from !== 'typed') { $('#place').value = ''; unnamed = true }
    info(m.name ? 'Linked to Google Maps · edit as needed' : unnamed ? 'Google Maps link kept. It does not carry the name, so type it above.' : 'Linked to Google Maps · check that the name matches')
    from = 'maps'; queueDraft(); if (unnamed) $('#place').focus()
    return true
  }
  const clip = async otherwise => { try { return (await navigator.clipboard.readText()).trim() } catch { alert('Could not read the clipboard. ' + otherwise); return null } }
  drawMedia(); drawSrc()
  $('article').oninput = e => {
    let t = e.target; dirty = true
    if (t.id === 'place') { let v = t.value.trim(); turn++; from = 'typed'; unnamed = false; info(''); suggest(v) }
    if (t.dataset.c != null) caps[+t.dataset.c] = t.value
    if (t.dataset.s != null) src[+t.dataset.s][t.classList.contains('url') ? 'url' : 'label'] = t.value
    queueDraft()
  }
  $('#media').onclick = e => {
    let b = e.target.closest('button'); if (!b) return
    let i = +(b.dataset.up ?? b.dataset.down ?? b.dataset.rm)
    if (b.dataset.rm != null) { files.splice(i, 1); caps.splice(i, 1) }
    else { let j = b.dataset.up != null ? i - 1 : i + 1;[files[i], files[j]] = [files[j], files[i]];[caps[i], caps[j]] = [caps[j], caps[i]] }
    changed()
  }
  $('#sources').onclick = e => { let b = e.target.closest('[data-xs]'); if (!b) return; src.splice(+b.dataset.xs, 1); dirty = true; drawSrc(); queueDraft() }
  $('#addlink').onclick = () => { src.push({ url: '', label: '' }); drawSrc(); $$('#sources .url').pop().focus() }
  $('#paste').onclick = async () => {
    let t = await clip('Tap ＋ Add link and paste into the box instead.'); if (t == null || !here()) return
    let m = readMap(t), u = m ? m.url : fixUrl((t.match(/https?:\/\/\S+/i) || [t])[0])
    if (!isUrl(u)) return alert('The clipboard does not hold a web link. Copy the link first, then tap Paste link.')
    src.push({ url: u, label: m ? [m.name, m.street].filter(Boolean).join(' · ') : '' }); dirty = true; drawSrc(); queueDraft()
    if (m && !m.name && !m.street) $$('#sources .lab').pop().focus()
  }
  $('#locate').onclick = () => locate(true)
  $('#place').onpaste = e => { if (useMap(e.clipboardData?.getData('text'))) e.preventDefault() }
  $('#places').onclick = e => { let b = e.target.closest('[data-p]'); if (b) choose(options[+b.dataset.p]) }
  $('#place').onfocus = () => { if (nearby.length && $('#place').value === auto && !options.length) showPlaces(nearby, 'NEARBY · GOOGLE MAPS') }
  $('#back').onclick = () => { if (leave()) home() }
  $('#files').onchange = async e => {
    let picked = [...e.target.files]; e.target.value = ''; if (!picked.length) return
    msg('Preparing ' + picked.length + ' file' + (picked.length > 1 ? 's' : '') + '…')
    for (let f of picked) {
      if ((!from || from === 'here') && f.type.startsWith('image/')) { let g = await photoGeo(f); if (g && (!from || from === 'here')) usePosition(g, 'From the photo’s location', { source: 'photo' }) }
      files.push(await shrink(f)); caps.push('')
    }
    msg(''); if (here()) changed()
  }
  $('#generate').onclick = () => { if ($('#text').value.trim() && !confirm('Replace edited draft?')) return; $('#text').value = tidy($('#raw').value); dirty = true; queueDraft() }
  for (let t of [...new Set(all.flatMap(tags))].slice(0, 10)) { let b = document.createElement('button'); b.className = 'clean'; b.textContent = '+ ' + t; b.onclick = () => { let a = tags({ tags: $('#tags').value }); $('#tags').value = [...new Set([...a, t])].join(', '); dirty = true; queueDraft() }; $('#suggestions').append(b) }
  let btn = $('#record')
  btn.onclick = async () => {
    if (rec) { btn.disabled = true; rec.stop(); return }
    let stream
    try {
      if (!window.MediaRecorder) throw Error('Recording unavailable. Attach an audio file instead.')
      btn.disabled = true; stream = await navigator.mediaDevices.getUserMedia({ audio: true }); if (!here() || !btn.isConnected) { stream.getTracks().forEach(t => t.stop()); return }
      let chunks = [], m = new MediaRecorder(stream); m.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      m.onstop = () => {
        stream.getTracks().forEach(t => t.stop()); let type = m.mimeType || chunks[0]?.type || 'audio/webm'; rec = null
        if (chunks.length) { files.push(new File(chunks, 'memo-' + Date.now() + (type.includes('mp4') ? '.m4a' : type.includes('ogg') ? '.ogg' : '.webm'), { type })); caps.push('') } else alert('No audio captured.')
        if (here()) { changed(); btn.disabled = false; btn.textContent = '● Record audio' }
      }
      m.start(); rec = m; dirty = true; btn.textContent = '■ Stop recording'; btn.disabled = false
    } catch (e) { stream?.getTracks().forEach(t => t.stop()); btn.disabled = false; fail(e) }
  }
  $('#done').onclick = $('#save').onclick = async () => {
    if (rec) return alert('Stop recording first.')
    let o = collect(), bad = o.links.find(l => !isUrl(l.url))
    if (!files.length && !(o.title || o.text || o.raw || o.links.length || o.map)) return alert('Add a thought, link or file first.')
    if (bad) return alert('This source needs a full web address: ' + bad.url)
    let obj = { ...r, ...o, files, updated: Date.now() }
    if (r.state === 'Reviewed') obj.state = 'Inbox'
    clearTimeout(draftTimer); draftFlush = null
    await put(obj); await dropDraft(r.id)
  }
  if (!resumed && !isNew) listDrafts().then(ds => { let d = ds.find(x => x.id === r.id); if (!d || !here()) return; if (confirm('You have unsaved changes to this note from ' + when(d.saved) + '. Restore them?')) resume(d); else dropDraft(r.id) })
  if (isNew && !resumed && !place(r)) locate(false)
}
async function put(r) { let cur = all.find(o => o.id === r.id); if (cur) r = { ...r, remote: cur.remote, synced: cur.synced }; r = await solid(r); await run(s => s.put(r)); await reload(); view(r); syncSoon() }

function view(r, back) {
  let related = all.filter(o => o.id !== r.id && tags(o).some(t => tags(r).includes(t))), src = links(r)
  page('<article class=note><div class=row><button id=back>' + (back ? '← Back' : 'Field notes') + '</button><button id=edit>Edit</button></div>'
    + '<div class="meta line">' + date(r) + (place(r) ? ' / <a class=place target=_blank rel=noreferrer href="' + esc(mapUrl(r)) + '">' + esc(place(r)) + '</a>' : '') + ' / ' + r.state + '</div>'
    + '<h1>' + esc(title(r)) + '</h1>'
    + (tags(r).length ? '<div class="tags row left">' + tags(r).map(t => '<button class=tag data-tag="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div>' : '')
    + '<div id=media class=photos></div><div class=prose>' + prose(r.text || r.raw) + '</div>'
    + (src.length ? '<div class=sources><small>SOURCES</small><ol>' + src.map(l => { let n = l.label || mapName(l.url); return '<li><a target=_blank rel=noreferrer href="' + esc(l.url) + '">' + esc(n || host(l.url)) + '</a>' + (n ? ' <small>' + esc(host(l.url)) + '</small>' : '') + '</li>' }).join('') + '</ol></div>' : '')
    + (r.text ? '<details><summary>Original observation</summary><p class=raw>' + esc(r.raw) + '</p></details>' : '')
    + '<div class="line row left"><button class=dark id=approve>' + (r.state === 'Inbox' ? 'Mark reviewed' : 'Move to inbox') + '</button>' + (r.state !== 'Archive' ? '<button id=archive>Archive</button>' : '') + '<button id=export>Export ZIP</button></div><p><small>Review stays private. Export includes raw material.</small></p><div id=related></div></article>')
  screen = 'view'; showMedia(r)
  $('#back').onclick = back || (() => { tab = r.state; query = ''; home() })
  $('#edit').onclick = () => edit(r)
  $('#approve').onclick = () => put({ ...r, state: r.state === 'Inbox' ? 'Reviewed' : 'Inbox', updated: Date.now() })
  if ($('#archive')) $('#archive').onclick = () => put({ ...r, state: 'Archive', updated: Date.now() })
  $('#export').onclick = () => backup([r])
  if (related.length) $('#related').innerHTML = '<h2>Related notes</h2>'
  for (let o of related) { let b = document.createElement('button'); b.textContent = title(o); b.onclick = () => view(o); $('#related').append(b) }
}
function showMedia(r) {
  let imgs = [], lead = r.files.findIndex(f => f.type.startsWith('image/'))
  $('#media').innerHTML = r.files.map((f, i) => {
    let u = url(f), cap = (r.caps || [])[i] || ''
    if (f.type.startsWith('image/')) { imgs.push({ u, cap }); return '<figure' + (i === lead ? ' class=lead' : '') + '><img alt="' + esc(cap) + '" src="' + u + '" data-z=' + (imgs.length - 1) + '>' + (cap ? '<figcaption>' + esc(cap) + '</figcaption>' : '') + '</figure>' }
    if (f.type.startsWith('audio/')) return '<figure class=wide><audio controls src="' + u + '"></audio>' + (cap ? '<figcaption>' + esc(cap) + '</figcaption>' : '') + '</figure>'
    return '<figure class=wide><a class=file download="' + esc(f.name) + '" href="' + u + '">' + esc(f.name) + '</a></figure>'
  }).join('')
  $$('[data-z]').forEach(im => im.onclick = () => lightbox(imgs, +im.dataset.z))
}
// Full-screen photos: tap to open, swipe or arrow keys for the next one, tap or Escape to close.
function lightbox(imgs, i) {
  closeLightbox()
  let box = document.createElement('div'), x0 = null
  box.className = 'lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Photo')
  let show = () => { box.innerHTML = '<img alt="' + esc(imgs[i].cap) + '" src="' + imgs[i].u + '"><div class=lbbar><small>' + (imgs.length > 1 ? (i + 1) + ' / ' + imgs.length + (imgs[i].cap ? ' · ' : '') : '') + esc(imgs[i].cap) + '</small></div><button class=lbx aria-label="Close">✕</button>' + (imgs.length > 1 ? '<button class="lbn prev" aria-label="Previous photo">‹</button><button class="lbn next" aria-label="Next photo">›</button>' : '') }
  let go = d => { i = (i + d + imgs.length) % imgs.length; show() }
  box.onclick = e => e.target.closest('.prev') ? go(-1) : e.target.closest('.next') ? go(1) : closeLightbox()
  box.ontouchstart = e => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null }
  box.ontouchend = e => { if (x0 == null) return; let dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50 && imgs.length > 1) { e.preventDefault(); go(dx < 0 ? 1 : -1) } }
  show(); document.body.append(box); document.body.style.overflow = 'hidden'
}
function closeLightbox() { $('.lightbox')?.remove(); document.body.style.overflow = '' }
addEventListener('keydown', e => { if (!$('.lightbox')) return; if (e.key === 'Escape') closeLightbox(); else if (e.key === 'ArrowRight') $('.lightbox .next')?.click(); else if (e.key === 'ArrowLeft') $('.lightbox .prev')?.click() })

async function backup(rows) {
  let zip = new JSZip(), index = []
  for (let r of rows) {
    let files = r.files.map((f, i) => { let path = r.id + '/' + i + '-' + f.name.replace(/[^a-z0-9._-]/gi, '_'); zip.file(path, f); return { path, type: f.type, name: f.name } })
    index.push({ ...r, files }); zip.file(r.id + '/note.md', noteMd(r, files.map(f => ({ ...f, path: f.path.split('/')[1] }))))
  }
  zip.file('index.json', JSON.stringify(index, null, 2)); let a = document.createElement('a'); a.href = URL.createObjectURL(await zip.generateAsync({ type: 'blob' })); a.download = 'Field-Desk-' + Date.now() + '.zip'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
async function restore(file) {
  if (!file) return; let z = await JSZip.loadAsync(file, { checkCRC32: true }), ix = z.file('index.json'); if (!ix) throw Error('This ZIP has no Field Desk index.'); let rows = JSON.parse(await ix.async('string')), fresh = []
  if (!Array.isArray(rows)) throw Error('This ZIP has no Field Desk index.')
  for (let r of rows) {
    if (!validNote(r)) throw Error('Invalid note in backup: ' + (r && r.id || 'unknown'))
    for (let f of r.files) if (typeof f.path !== 'string' || !z.file(f.path)) throw Error('Backup is missing ' + f.path)
  }
  for (let r of rows) {
    if (all.some(o => o.id === r.id)) continue
    let files = []; for (let f of r.files) files.push(new File([await z.file(f.path).async('blob')], f.name, { type: f.type }))
    let { synced, remote, ...clean } = r; fresh.push({ ...clean, files })
  }
  await run(s => fresh.forEach(r => s.add(r))); await reload(); tab = 'All'; query = ''; home(); msg(fresh.length + ' restored · ' + (rows.length - fresh.length) + ' existing skipped'); syncSoon()
}
$('#tools').onclick = () => {
  if (!leave()) return
  page('<article><button id=back>Field notes</button><h1>Archive & setup</h1><h2>Google Drive</h2><div id=drive>' + driveDetail() + '</div><h2>' + all.length + ' notes on this device</h2><p>' + (driveOn() && linked() ? 'Synced notes are also in your Drive folder. Notes waiting to sync exist only here.' : 'This browser holds your only copy until you export or connect Drive. Clearing site data or removing the app can erase notes.') + ' Back up now and then. ZIP files include original metadata, raw notes and recordings. Keep them private.</p><button class=dark id=backup>Download all (.zip)</button><label class=btn>Restore a Field Desk ZIP<input hidden id=import type=file accept=".zip"></label><small>Existing note IDs are skipped. Import only your own backups.</small><button id=source>Download app source</button>'
    + '<h2>Google Maps places</h2><div id=gmaps></div><h2>Install on iPhone</h2><p>Open this address in Safari. Tap Share, then Add to Home Screen. Choose Open as Web App if offered. Launch from the new icon while online and wait for “Offline ready” before taking notes.</p><p>On desktop use your browser’s install option if available. Each installation keeps its own notes; connect Drive and sync to bring them across.</p>'
    + '<h2>Capture & review</h2><p>Use keyboard dictation in the observation box for text, or record audio while the app stays open. Your keyboard may use its own speech service. A capture is kept on this device as you go: if the app closes, it waits on the home screen to resume.</p>'
    + '<p>New notes ask for your location and fill in the place. Tap Locate to see what else is nearby, or start typing to search. With a Google Maps key the names come from Google Maps, which receives the position and what you type in the Place box; without one, they come from OpenStreetMap: its lookup receives the coordinates, and Photon, a free search, receives what you type in the Place box and your position to about a kilometre. A photo that carries its own location is used instead. Edit the place as you like, or clear it to keep no location. A place opens in Google Maps.</p>'
    + '<p>Tidy from observation copies your observation into the draft with clean spacing and paragraphs. In the draft a blank line starts a paragraph, &gt; makes a pull quote, ## a subhead, *italic* and **bold**. Add as many sources as you need. Tap a tag to see every note with it, and tap a photo to see it full screen. Large photos are saved as 2400 px JPEGs.</p>'
    + '<p>Drive sync sends notes only to your own Drive folder. Apart from the place lookup, no outside service is connected.</p></article>')
  $('#back').onclick = home; drawMapsKey()
  $('#source').onclick = async () => { let z = new JSZip(); for (let path of ['index.html', 'app.js', 'sync.js', 'config.js', 'zip.js', 'sw.js', 'manifest.webmanifest', '180.png', '192.png', '512.png', 'LICENSE.txt', 'SETUP.md']) { let response = await fetch(path); if (!response.ok) throw Error('Missing ' + path); z.file(path, await response.blob()) } let a = document.createElement('a'); a.href = URL.createObjectURL(await z.generateAsync({ type: 'blob' })); a.download = 'Field-Desk-source.zip'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000) }
  $('#backup').disabled = !all.length; $('#backup').onclick = () => backup(all); $('#import').onchange = e => restore(e.target.files[0])
}
function drawMapsKey(note = '') {
  let k = mapsKey()
  $('#gmaps').innerHTML = '<p>' + (k ? 'On. Key ending ' + esc(k.slice(-4)) + ' is saved on this device only.' : 'Optional. Paste a Google Maps key to have Locate and the Place box use Google’s places. It is saved on this device only.') + '</p>'
    + (k ? '<button id=dropkey>Remove key</button>' : '<div class=row><input id=mapskey aria-label="Google Maps key" placeholder="Google Maps key" autocomplete=off autocapitalize=off spellcheck=false><button class=dark id=savekey>Save key</button></div>') + '<p id=keynote><small>' + esc(note) + '</small></p>'
  if (k) return $('#dropkey').onclick = () => { delete localStorage.fdMapsKey; drawMapsKey('Key removed from this device.') }
  $('#savekey').onclick = async () => {
    let v = $('#mapskey').value.trim(); if (!v) return
    $('#savekey').disabled = true
    try { await google('places:autocomplete', '', { input: 'library' }, v); localStorage.fdMapsKey = v; if ($('#gmaps')) drawMapsKey('Google accepted the key.') }
    catch (e) { if ($('#keynote')) { $('#keynote').innerHTML = '<small>Not saved. Google said: ' + esc(e.message) + '</small>'; $('#savekey').disabled = false } }
  }
}
