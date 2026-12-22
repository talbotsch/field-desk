// Field Desk · Google Drive sync
// Scope drive.file: the app can only see files it created, nothing else in your Drive.
// Layout in Drive:  Field Desk/<date title · id>/note.json, note.md, 0-photo.jpg, 1-memo.m4a …
// note.json carries appProperties {fd:'note', noteId, updated, md} so other devices can find it.
const FD = window.FIELD_DESK_CONFIG || {}
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3'
const sync = { busy: false, error: '', last: +localStorage.fdLastSync || 0, timer: 0 }
const driveOn = () => !!FD.googleClientId
const linked = () => localStorage.fdLinked === '1'
const pending = () => all.filter(r => r.updated > (r.synced || 0)).length
const fkey = f => f.name + '|' + f.size + '|' + f.type
const safe = s => String(s).replace(/[^a-z0-9._-]/gi, '_')

function tokenValid() {
  try { let t = JSON.parse(localStorage.fdToken || 'null'); return t && t.exp > Date.now() + 60000 ? t.value : null } catch { return null }
}

// Must be called synchronously from a tap, or browsers block the Google popup.
let tokenClient, tokenWait
function requestToken() {
  if (!window.google?.accounts?.oauth2) return Promise.reject(Error('Google sign-in has not loaded yet. Check the connection and try again.'))
  tokenClient = tokenClient || google.accounts.oauth2.initTokenClient({
    client_id: FD.googleClientId, scope: SCOPE, login_hint: FD.loginHint || undefined,
    callback: r => tokenWait?.(r), error_callback: e => tokenWait?.({ error: e.type || 'popup_closed' })
  })
  let p = new Promise((ok, no) => tokenWait = r => {
    tokenWait = null
    if (r.error) return no(Error(r.error === 'popup_closed' ? 'Sign-in window closed.' : 'Google sign-in: ' + (r.error_description || r.error)))
    if (google.accounts.oauth2.hasGrantedAllScopes && !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return no(Error('Drive access was not granted.'))
    localStorage.fdToken = JSON.stringify({ value: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 })
    localStorage.fdLinked = '1'; ok(r.access_token)
  })
  tokenClient.requestAccessToken({ prompt: linked() ? '' : 'consent', login_hint: FD.loginHint || undefined })
  return p
}

function disconnect() {
  let t = tokenValid()
  if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {})
  for (let k of ['fdToken', 'fdLinked', 'fdRoot', 'fdLastSync']) delete localStorage[k]
  sync.last = 0; sync.error = ''; driveStatus()
}

async function api(url, opt = {}) {
  let t = tokenValid()
  if (!t) throw Object.assign(Error('Tap Sync to reconnect Google Drive.'), { auth: true })
  let r = await fetch(url, { ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + t } })
  if (r.status === 401) { delete localStorage.fdToken; throw Object.assign(Error('Tap Sync to reconnect Google Drive.'), { auth: true }) }
  if (!r.ok) throw Object.assign(Error('Drive ' + r.status + ': ' + (await r.text()).slice(0, 200)), { status: r.status })
  return r
}
const json = async (u, o) => (await api(u, o)).json()
const jsonBody = (method, body) => ({ method, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body) })

async function driveList(q) {
  let out = [], page = ''
  do {
    let p = { q, pageSize: '1000', spaces: 'drive', fields: 'nextPageToken,files(id,name,parents,appProperties)' }
    if (page) p.pageToken = page
    let d = await json(API + '/files?' + new URLSearchParams(p))
    out.push(...d.files); page = d.nextPageToken
  } while (page)
  return out
}

// Create (no id) or replace (id) a file's content. Multipart up to 5 MB, resumable above that.
async function upload(meta, blob, id) {
  let type = blob.type || 'application/octet-stream', base = UP + '/files' + (id ? '/' + id : '')
  if (blob.size <= 5e6) {
    let b = 'fd' + crypto.randomUUID()
    let body = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
      '\r\n--' + b + '\r\nContent-Type: ' + type + '\r\n\r\n', blob, '\r\n--' + b + '--'])
    return (await json(base + '?uploadType=multipart&fields=id', { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body })).id
  }
  let s = await api(base + '?uploadType=resumable&fields=id', { ...jsonBody(id ? 'PATCH' : 'POST', meta), headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(blob.size) } })
  let loc = s.headers.get('Location')
  if (!loc) throw Error('Drive did not return an upload address.')
  let r = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': type }, body: blob })
  if (!r.ok) throw Object.assign(Error('Upload failed (' + r.status + ').'), { status: r.status })
  return (await r.json()).id
}
const folder = async (name, parent, props) => (await json(API + '/files?fields=id', jsonBody('POST', { name, mimeType: 'application/vnd.google-apps.folder', parents: parent ? [parent] : undefined, appProperties: props }))).id
async function trash(id) { try { await api(API + '/files/' + id, jsonBody('PATCH', { trashed: true })) } catch (e) { if (e.status !== 404) throw e } }

async function rootFolder() {
  let id = localStorage.fdRoot
  if (id) {
    try { let f = await json(API + '/files/' + id + '?fields=id,trashed'); if (!f.trashed) return id } catch (e) { if (e.auth) throw e }
  }
  let found = (await driveList("appProperties has { key='fd' and value='root' } and trashed=false"))[0]
  id = found ? found.id : await folder(FD.driveFolderName || 'Field Desk', null, { fd: 'root' })
  localStorage.fdRoot = id
  return id
}

const mdLink = (t, u) => '[' + t.replace(/[[\]]/g, '\\$&') + '](' + u.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')'
const noteMd = (r, files) => ['# ' + title(r), [date(r), place(r) && mdLink(place(r), mapUrl(r)), r.state].filter(Boolean).join(' · '), r.tags, r.text || r.raw,
  ...(links(r).length ? ['## Sources', links(r).map(l => { let n = l.label || mapName(l.url); return '- ' + (n ? mdLink(n, l.url) : l.url) }).join('\n')] : []),
  '## Original', r.raw, ...files.map((f, i) => '[' + ((r.caps || [])[i] || 'Attachment') + '](' + encodeURI(f.path) + ')')].filter(Boolean).join('\n\n')
const folderName = r => new Date(r.created).toLocaleDateString('en-CA') + ' ' + title(r).slice(0, 60).replace(/[\/\\]/g, '-') + ' · ' + r.id.slice(0, 8)

// Upload one note. Attachments already in Drive (same name, size and type) are not sent again.
async function push(r, root) {
  let rem = { ...(r.remote || {}) }; rem.files = { ...(rem.files || {}) }
  if (!rem.folder) { rem = { files: {} }; rem.folder = await folder(folderName(r), root, { fd: 'notefolder', noteId: r.id }) }
  let manifest = [], keep = new Set()
  for (let [i, f] of r.files.entries()) {
    let k = fkey(f), path = i + '-' + safe(f.name); keep.add(k)
    if (!rem.files[k]) rem.files[k] = await upload({ name: path, parents: [rem.folder] }, f)
    manifest.push({ name: f.name, type: f.type, size: f.size, id: rem.files[k], path })
  }
  for (let k of Object.keys(rem.files)) if (!keep.has(k)) { await trash(rem.files[k]); delete rem.files[k] }
  let { files, remote, synced, ...meta } = r
  rem.md = await upload(rem.md ? {} : { name: 'note.md', parents: [rem.folder] }, new Blob([noteMd(r, manifest)], { type: 'text/markdown' }), rem.md)
  let props = { fd: 'note', noteId: r.id, updated: String(r.updated), md: rem.md }
  // note.json goes last: its "updated" property tells other devices the upload is complete.
  rem.json = await upload(rem.json ? { appProperties: props } : { name: 'note.json', parents: [rem.folder], appProperties: props }, new Blob([JSON.stringify({ ...meta, files: manifest }, null, 2)], { type: 'application/json' }), rem.json)
  return rem
}

// Write only if the note has not been edited since we read it. Returns true if written.
async function storeIf(rec, expectUpdated) {
  rec = await solid(rec) // copy attachments first: an await inside the transaction would end it
  return new Promise((ok, no) => {
    let t = db.transaction('notes', 'readwrite'), s = t.objectStore('notes'), g = s.get(rec.id), wrote = false
    g.onsuccess = () => { if (g.result?.updated === expectUpdated) { s.put(rec); wrote = true } }
    t.oncomplete = () => ok(wrote); t.onabort = () => no(t.error)
  })
}

// Bring down notes that are newer in Drive. A note edited on both sides keeps both versions.
async function pull() {
  let changed = 0
  for (let m of await driveList("appProperties has { key='fd' and value='note' } and trashed=false")) {
    let p = m.appProperties || {}, up = +p.updated, local = all.find(r => r.id === p.noteId)
    if (!p.noteId || (local && (up <= (local.synced || 0) || up === local.updated))) {
      if (local && up === local.updated && !local.synced) await storeIf({ ...local, synced: up, remote: { folder: m.parents?.[0], json: m.id, md: p.md, files: local.remote?.files || {} } }, local.updated)
      continue
    }
    let data = await json(API + '/files/' + m.id + '?alt=media')
    if (!validNote(data) || data.id !== p.noteId) { console.warn('Skipped unreadable note in Drive', m.id); continue }
    let files = [], map = {}
    for (let f of data.files) {
      let have = local?.files.find(x => fkey(x) === fkey(f))
      if (have && !(await readable(have))) have = null // the phone lost its copy: take Drive's
      let file = have || new File([await (await api(API + '/files/' + f.id + '?alt=media')).blob()], f.name, { type: f.type })
      files.push(file); map[fkey(file)] = f.id
    }
    let rec = { ...data, files, synced: up, remote: { folder: m.parents?.[0], json: m.id, md: p.md, files: map } }
    if (local && local.updated > (local.synced || 0)) {
      let copy = await solid({ ...local, id: crypto.randomUUID(), title: 'Conflict copy · ' + title(local), state: 'Inbox', synced: 0, remote: undefined })
      await run(s => s.add(copy))
    }
    if (await storeIf(rec, local?.updated)) changed++
  }
  return changed
}

// Attachments this phone can no longer read come back from their copies in Drive.
// The note's "updated" time is left alone, so a repair is not uploaded again.
async function repair() {
  let fixed = 0
  for (let r of all) {
    let ids = { ...(r.remote?.files || {}) }, files = [], hit = false
    for (let f of r.files) {
      if (await readable(f)) { files.push(f); continue }
      // Match on name, size and type; a lost photo may also have lost its size, so fall back to the name alone.
      let k = fkey(f), named = Object.keys(ids).filter(x => x.startsWith(f.name + '|'))
      if (!ids[k] && named.length === 1) k = named[0]
      let id = ids[k]
      if (id) {
        try {
          let file = new File([await (await api(API + '/files/' + id + '?alt=media')).blob()], f.name, { type: f.type || k.split('|')[2], lastModified: f.lastModified })
          delete ids[k]; ids[fkey(file)] = id // keep the Drive link, so the next upload does not send it again
          files.push(file); hit = true; continue
        } catch (e) { if (e.auth) throw e; console.warn('Could not restore ' + f.name + ' from Drive', e) }
      }
      files.push(f)
    }
    if (hit && await storeIf({ ...r, files, remote: { ...r.remote, files: ids } }, r.updated)) fixed++
  }
  return fixed
}

async function syncNow(interactive) {
  if (!driveOn() || sync.busy) return
  let tokenP = null
  if (!tokenValid()) {
    if (!interactive) return driveStatus()
    tokenP = requestToken() // keep this before any await
  }
  sync.busy = true; sync.error = ''; driveStatus()
  try {
    if (tokenP) await tokenP
    if (!navigator.onLine) throw Error('Offline. Notes will sync when you reconnect.')
    let root = await rootFolder()
    await pull(); await reload()
    let fixed = await repair()
    if (fixed) { await reload(); msg(fixed + (fixed === 1 ? ' note' : ' notes') + ' had missing photos restored from Drive.') }
    for (let r of all.filter(r => r.updated > (r.synced || 0))) {
      let rem
      try { rem = await push(r, root) } catch (e) {
        if (e.status === 404 && r.remote) rem = await push({ ...r, remote: undefined }, root) // folder was deleted in Drive
        else throw e
      }
      await storeIf({ ...r, synced: r.updated, remote: rem }, r.updated)
    }
    await reload()
    sync.last = Date.now(); localStorage.fdLastSync = sync.last
  } catch (e) { sync.error = e.message || String(e); console.warn(e) }
  finally { sync.busy = false; driveStatus(); refreshList() }
}
function syncSoon() { clearTimeout(sync.timer); if (driveOn() && linked()) sync.timer = setTimeout(() => syncNow(false), 1200) }

function ago(t) { let s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : new Date(t).toLocaleDateString() }
function driveStatus() {
  let b = document.getElementById('sync'); if (!b) return
  b.hidden = !driveOn(); if (!driveOn()) return
  let n = pending()
  b.className = sync.error || (n && !sync.busy) ? 'hot' : ''
  b.textContent = sync.busy ? 'Syncing…' : !linked() ? 'Connect Drive' : sync.error ? '⚠ Sync' : n ? n + ' to sync' : !tokenValid() ? 'Sync' : 'Synced'
  b.title = sync.error || (!tokenValid() && linked() ? 'Tap to check Drive for changes. ' : '') + (sync.last ? 'Last synced ' + ago(sync.last) : '')
  let d = document.getElementById('drive'); if (d) d.innerHTML = driveDetail()
}
function driveDetail() {
  if (!driveOn()) return '<p>Drive sync is off. Add a Google client ID to config.js to turn it on (see SETUP.md).</p>'
  if (!linked()) return '<p>Not connected. Notes stay on this device until you connect.</p><button class=dark data-drive=connect>Connect Google Drive</button>'
  return '<p>' + (sync.error ? '⚠ ' + esc(sync.error) + '<br>' : '') + (sync.last ? 'Last synced ' + ago(sync.last) : 'Not synced yet') + ' · ' + pending() + ' waiting' +
    (localStorage.fdRoot ? ' · <a target=_blank rel=noreferrer href="https://drive.google.com/drive/folders/' + esc(localStorage.fdRoot) + '">Open folder in Drive</a>' : '') +
    '</p><button class=dark data-drive=sync>Sync now</button> <button data-drive=disconnect>Disconnect this device</button><p><small>Disconnecting leaves notes on this device and in Drive.</small></p>'
}
document.addEventListener('click', e => {
  let a = e.target.closest('[data-drive],#sync'); if (!a) return
  let act = a.id === 'sync' ? 'sync' : a.dataset.drive
  if (act === 'disconnect') { if (confirm('Disconnect Google Drive on this device?')) disconnect() }
  else syncNow(true)
})
addEventListener('online', () => syncSoon())
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon() })
