// Renders the status page from the data Upptime commits to this repository (history/summary.json). The checks, the
// incident issues and the alerts are still Upptime's; this file only draws them in the 6G-DALI shell.
import { initTheme, toggleTheme } from './ui-theme/theme.js'

const REPO = '6G-DALI/status'
const DAYS = 90
const SUN = 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z'
const MOON = 'M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z'

// Same call as main.tsx of the apps: apply the stored or OS-preferred theme before the page renders.
initTheme()

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else node.setAttribute(key, value)
  }
  for (const child of children) node.append(child)
  return node
}

// --- Theme toggle: the markup and behaviour of ThemeToggle in @6g-dali/ui-shell.
function bindThemeToggle() {
  const label = document.getElementById('theme-toggle')
  const input = document.getElementById('theme-toggle-input')
  const path = document.getElementById('theme-toggle-path')
  const show = theme => {
    const dark = theme === 'dark'
    input.checked = dark
    path.setAttribute('d', dark ? MOON : SUN)
    const text = dark ? 'Switch to light theme' : 'Switch to dark theme'
    label.title = text
    input.setAttribute('aria-label', text)
  }
  show(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark')
  input.addEventListener('change', () => show(toggleTheme()))
}

// --- Sidebar toggle: toggleSidebar() of @6g-dali/ui-shell (the classes and breakpoint of AdminLTE's PushMenu).
function bindSidebarToggle() {
  document.getElementById('sidebar-toggle').addEventListener('click', () => {
    const body = document.body
    if (body.classList.contains('sidebar-collapse')) {
      body.classList.remove('sidebar-collapse')
      if (globalThis.innerWidth <= 992) body.classList.add('sidebar-open')
    } else {
      body.classList.remove('sidebar-open')
      body.classList.add('sidebar-collapse')
    }
  })
}

// --- Data
const STATUS = {
  up: { label: 'Operational', badge: 'text-bg-success' },
  degraded: { label: 'Degraded', badge: 'text-bg-warning' },
  down: { label: 'Down', badge: 'text-bg-danger' },
}

const percent = text => Number.parseFloat(String(text).replace('%', ''))

function metric({ label, value, unit, tone, note }) {
  const unavailable = value === null || value === undefined || Number.isNaN(value)
  const body = [
    el('div', { class: 'metric-label', text: label }),
    el('div', { class: `metric-value metric-tone-${unavailable ? 'unavailable' : tone}` },
      unavailable ? '—' : value.toLocaleString(),
      ...(!unavailable && unit ? [el('span', { class: 'metric-unit', text: unit })] : [])),
  ]
  if (unavailable) body.push(el('div', { class: 'metric-caption', text: 'Not reported' }))
  else if (note) body.push(el('div', { class: 'metric-caption', text: note }))
  return el('div', { class: 'col-6 col-sm-3' }, el('div', { class: 'card metric-card h-100' }, el('div', { class: 'card-body' }, ...body)))
}

function historyBar(site) {
  const down = site.dailyMinutesDown ?? {}
  const wrap = el('div', { class: 'status-history', role: 'img', 'aria-label': `Outage minutes per day, last ${DAYS} days` })
  const today = new Date()
  for (let i = DAYS - 1; i >= 0; i--) {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i))
    const key = day.toISOString().slice(0, 10)
    const minutes = down[key] ?? 0
    const tone = minutes === 0 ? '' : minutes < 30 ? ' minor' : ' major'
    wrap.append(el('span', { class: `status-day${tone}`, title: minutes === 0 ? `${key}: no outage` : `${key}: ${minutes} min down` }))
  }
  return wrap
}

function renderServices(sites) {
  const body = document.getElementById('services')
  body.replaceChildren(...sites.map(site => {
    const status = STATUS[site.status] ?? STATUS.degraded
    return el('tr', {},
      el('td', {}, el('span', { class: 'status-name', text: site.name }),
        el('a', { class: 'status-url identifier', href: site.url, text: site.url.replace(/^https?:\/\//, '') })),
      el('td', {}, el('span', { class: `badge ${status.badge}`, text: status.label })),
      el('td', { class: 'text-end', text: site.uptimeMonth }),
      el('td', { class: 'text-end', text: `${site.time} ms` }),
      el('td', { class: 'status-history-col' }, historyBar(site)))
  }))
}

function renderMetrics(sites, openIncidents) {
  const up = sites.filter(s => s.status === 'up').length
  const uptime = sites.map(s => percent(s.uptimeMonth)).filter(n => !Number.isNaN(n))
  const times = sites.map(s => s.time).filter(Number.isFinite)
  const avg = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
  const meanUptime = avg(uptime)
  const meanTime = avg(times)
  document.getElementById('metrics').replaceChildren(
    metric({ label: 'Services up', value: up, unit: `of ${sites.length}`, tone: up === sites.length ? 'positive' : 'critical' }),
    metric({ label: 'Uptime, 30 days', value: meanUptime === null ? null : Math.round(meanUptime * 100) / 100, unit: '%', tone: meanUptime !== null && meanUptime >= 99.9 ? 'positive' : 'warning', note: 'Mean of all services' }),
    metric({ label: 'Response time', value: meanTime === null ? null : Math.round(meanTime), unit: 'ms', tone: 'neutral', note: 'Mean of the last check' }),
    metric({ label: 'Open incidents', value: openIncidents, tone: openIncidents === 0 ? 'positive' : 'critical' }),
  )
}

async function loadIncidents() {
  const box = document.getElementById('incidents')
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/issues?state=all&per_page=15`, { headers: { Accept: 'application/vnd.github+json' } })
    if (!res.ok) throw new Error(String(res.status))
    const issues = (await res.json()).filter(i => !i.pull_request)
    if (issues.length === 0) {
      box.replaceChildren(el('span', { class: 'text-secondary', text: 'No incidents recorded.' }))
    } else {
      const list = el('ul', { class: 'incident-list' })
      for (const issue of issues) {
        list.append(el('li', {},
          el('span', { class: `badge ${issue.state === 'open' ? 'text-bg-danger' : 'text-bg-success'}`, text: issue.state === 'open' ? 'Open' : 'Resolved' }),
          el('a', { href: issue.html_url, text: issue.title.replace(/^\S+\s/, '') }),
          el('span', { class: 'when', text: new Date(issue.created_at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' })))
      }
      box.replaceChildren(list)
    }
    return issues.filter(i => i.state === 'open').length
  } catch {
    box.replaceChildren(el('span', { class: 'text-secondary', text: 'The incident list could not be loaded. See the incident log in the sidebar.' }))
    return null
  }
}

async function main() {
  bindThemeToggle()
  bindSidebarToggle()
  const incidents = loadIncidents()
  try {
    const res = await fetch('history/summary.json', { cache: 'no-cache' })
    if (!res.ok) throw new Error(String(res.status))
    const sites = await res.json()
    renderServices(sites)
    renderMetrics(sites, await incidents)
    const modified = res.headers.get('last-modified')
    if (modified) document.getElementById('checked').textContent = `Last updated ${new Date(modified).toISOString().slice(0, 16).replace('T', ' ')} UTC. Checks run every 5 minutes.`
  } catch {
    document.getElementById('services').replaceChildren(el('tr', {}, el('td', { colspan: '5', class: 'text-secondary', text: 'The status data could not be loaded. Try again in a few minutes.' })))
    document.getElementById('metrics').replaceChildren()
  }
}

main()
