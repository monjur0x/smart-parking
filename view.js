/* Smart Parking Management System — view layer
 * Renders every screen, handles hash routing and delegated UI events.
 * Depends on App (app.js) and Data (data.js). Loaded as a classic script.
 */
(function () {
  'use strict';

  const ROLE_RULES = {
    '/booking': ['driver'],
    '/bookings': ['driver'],
    '/vehicles': ['driver'],
    '/attendant': ['attendant', 'administrator'],
    '/sessions': ['attendant', 'administrator'],
    '/admin': ['administrator'],
  };

  const TITLES = {
    '/': 'Dashboard',
    '/login': 'Sign in',
    '/availability': 'Availability',
    '/booking': 'Book a space',
    '/bookings': 'My bookings',
    '/vehicles': 'My vehicles',
    '/attendant': 'Attendant desk',
    '/sessions': 'Session history',
    '/admin': 'Administration',
    '/receipt': 'Receipt',
  };

  const ROLE_CLASS = { driver: 'driver', attendant: 'attendant', administrator: 'admin' };
  const SLOT_LABEL = { free: 'Free', occupied: 'Occupied', reserved: 'Reserved' };
  const BOOKING_LABEL = { confirmed: 'Confirmed', cancelled: 'Cancelled', completed: 'Completed', expired: 'Expired' };

  const View = {
    root: null,
    toastTimer: null,
    pendingSlot: null,

    // ---------------------------------------------------------- bootstrap
    async init() {
      this.root = document.getElementById('view');
      try {
        await App.init();
      } catch (e) {
        this.bootError(e);
        return;
      }
      this.bind();
      window.addEventListener('hashchange', () => this.route());
      this.route();
    },

    bootError(error) {
      if (!this.root) return;
      this.root.innerHTML = `<div class="card auth-card" style="max-width:620px;margin:40px auto">
        <div class="card-body">
          <span class="eyebrow">Backend unavailable</span>
          <h1 style="font-size:24px">Start the server to use the app</h1>
          <p class="muted mt-8">This build stores data in Neon Postgres through a small Node API, so it must be served by the backend rather than opened directly from disk.</p>
          <div class="fee-box mt-16">
            <p class="font-mono">1. Put your Neon connection string in <code>.env</code></p>
            <p class="font-mono">2. <code>npm install</code></p>
            <p class="font-mono">3. <code>npm start</code> → open <code>http://localhost:3000</code></p>
          </div>
          <p class="hint mt-8">${this.esc(error && error.message ? error.message : 'Could not load application state.')}</p>
        </div>
      </div>`;
    },

    bind() {
      document.addEventListener('click', (e) => this.onClick(e));
      document.addEventListener('submit', (e) => this.onSubmit(e));
      document.addEventListener('change', (e) => this.onChange(e));
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeModal(); });
    },

    // ---------------------------------------------------------- routing
    route() {
      const raw = location.hash.replace(/^#/, '') || '/';
      const split = raw.split('?');
      let path = split[0] || '/';
      const query = split.slice(1).join('?');
      if (path.charAt(0) !== '/') path = '/' + path;
      const params = new URLSearchParams(query);
      this.render(path, params);
    },

    go(path) {
      const target = '#' + path;
      if (location.hash === target) this.route();
      else location.hash = target;
    },

    render(path, params) {
      if (!this.root) return;
      this.updateChrome(path);

      // Receipt is a detail route: #/receipt/<payment-id>
      if (path.indexOf('/receipt/') === 0) {
        this.receipt(path.split('/')[2]);
        return;
      }

      const rule = ROLE_RULES[path];
      if (rule) {
        if (!App.isLoggedIn()) {
          const next = encodeURIComponent(path + (params.toString() ? '?' + params.toString() : ''));
          this.go('/login?next=' + next);
          return;
        }
        if (rule.indexOf(App.currentUser().role) < 0) {
          this.denied();
          return;
        }
      }

      document.title = (TITLES[path] || 'Smart Parking') + ' — Smart Parking';
      switch (path) {
        case '/': this.dashboard(); break;
        case '/login': this.login(params); break;
        case '/availability': this.availability(params); break;
        case '/booking': this.booking(params); break;
        case '/bookings': this.bookings(); break;
        case '/vehicles': this.vehicles(); break;
        case '/attendant': this.attendant(); break;
        case '/sessions': this.sessions(params); break;
        case '/admin': this.admin(params); break;
        default: this.notFound(); break;
      }
      window.scrollTo(0, 0);
    },

    // ---------------------------------------------------------- chrome
    updateChrome(path) {
      const user = App.currentUser();
      const nav = document.getElementById('nav');
      const userArea = document.getElementById('user-area');
      if (!nav || !userArea) return;

      const links = [['/', 'Dashboard'], ['/availability', 'Availability']];
      if (user && user.role === 'driver') {
        links.push(['/booking', 'Book'], ['/bookings', 'My bookings'], ['/vehicles', 'My vehicles']);
      } else if (user && user.role === 'attendant') {
        links.push(['/attendant', 'Entry / exit'], ['/sessions', 'Sessions']);
      } else if (user && user.role === 'administrator') {
        links.push(['/sessions', 'Sessions'], ['/admin', 'Admin']);
      }

      nav.innerHTML = links.map(([href, label]) => {
        const active = path === href || (href !== '/' && path.indexOf(href) === 0);
        return `<a class="nav-link${active ? ' active' : ''}" href="#${href}">${label}</a>`;
      }).join('');

      if (user) {
        const roleClass = ROLE_CLASS[user.role] || 'driver';
        userArea.innerHTML = `
          <button class="role-pill" type="button" data-action="open-profile" title="Edit profile">
            <span class="badge badge-${roleClass}">${Data.ROLE_LABEL[user.role]}</span>
            <span class="role-name">${this.esc(Data.fullName(user))}</span>
          </button>
          <button class="btn btn-ghost btn-sm" type="button" data-action="logout">Sign out</button>`;
      } else {
        userArea.innerHTML = `<a class="btn btn-primary btn-sm" href="#/login">Sign in</a>`;
      }
    },

    // ---------------------------------------------------------- helpers
    esc(value) {
      return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      })[c]);
    },

    money(value) {
      return '৳' + Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },

    fmt(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    },

    fmtFull(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    },

    fmtDate(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    },

    toLocalInput(value) {
      const d = value ? new Date(value) : new Date();
      if (isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
        'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    },

    minutesText(mins) {
      const m = Math.max(0, Math.round(Number(mins) || 0));
      if (m < 60) return m + ' min';
      const h = Math.floor(m / 60);
      const rest = m % 60;
      return h + 'h' + (rest ? ' ' + rest + 'm' : '');
    },

    typeLabel(type) { return Data.TYPE_LABEL[type] || type || '—'; },
    methodLabel(method) { return Data.METHOD_LABEL[method] || method || '—'; },

    statusBadge(status) {
      return `<span class="badge badge-${this.esc(status)}">${this.esc(SLOT_LABEL[status] || BOOKING_LABEL[status] || status)}</span>`;
    },

    roleBadge(role) {
      return `<span class="badge badge-${ROLE_CLASS[role] || 'driver'}">${Data.ROLE_LABEL[role] || role}</span>`;
    },

    pageHeader(title, subtitle, actions) {
      return `<div class="page-header">
        <div><h1>${title}</h1>${subtitle ? `<div class="subtitle">${subtitle}</div>` : ''}</div>
        ${actions ? `<div class="page-actions">${actions}</div>` : ''}
      </div>`;
    },

    stat(value, label, accent) {
      return `<div class="stat-card">
        <div class="stat-value${accent ? ' accent-' + accent : ''}">${value}</div>
        <div class="stat-label">${label}</div>
      </div>`;
    },

    empty(icon, text) {
      return `<div class="empty"><span class="empty-icon">${icon}</span><p>${text}</p></div>`;
    },

    meter(percent) {
      const p = Math.max(0, Math.min(100, Number(percent) || 0));
      return `<div class="meter"><span style="width:${p}%"></span></div>`;
    },

    toast(message, kind) {
      const el = document.getElementById('toast');
      if (!el) return;
      clearTimeout(this.toastTimer);
      el.textContent = message;
      el.className = 'toast toast-' + (kind || 'info') + ' show';
      this.toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
    },

    openModal(html) {
      const modal = document.getElementById('modal');
      const body = document.getElementById('modal-body');
      body.innerHTML = html;
      modal.classList.add('open');
      document.body.classList.add('modal-open');
      const focus = body.querySelector('input:not([type="hidden"]), select, textarea, button');
      if (focus) setTimeout(() => focus.focus(), 30);
    },

    closeModal() {
      const modal = document.getElementById('modal');
      if (!modal) return;
      modal.classList.remove('open');
      document.body.classList.remove('modal-open');
      document.getElementById('modal-body').innerHTML = '';
    },

    downloadCsv(filename, rows) {
      const csv = rows.map((row) => row.map((cell) => {
        const s = String(cell === null || cell === undefined ? '' : cell);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',')).join('\r\n');
      const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 500);
    },

    // ---------------------------------------------------------- dashboard
    dashboard() {
      const stats = App.stats();
      const user = App.currentUser();
      let html = '';

      if (!user) {
        const occupancy = stats.totalSlots ? Math.round(((stats.occupied + stats.reserved) / stats.totalSlots) * 100) : 0;
        html += `<section class="hero">
          <div class="hero-copy">
            <span class="eyebrow">Smart Parking Management System</span>
            <h1>Find a space. Book it. Park it.</h1>
            <p class="lead">One dashboard for live availability, advance reservations, gate check-in and tariff-based payments. Three roles: driver, attendant and administrator.</p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="#/login">Sign in</a>
              <a class="btn btn-ghost" href="#/availability">Browse availability</a>
              <button class="btn btn-ghost" type="button" data-action="demo-login" data-email="alice@example.com">Driver demo</button>
            </div>
            <div class="demo-accounts">
              <span class="muted">Demo accounts — password <code>password</code></span>
              <div class="demo-buttons">
                <button class="btn btn-ghost btn-sm" type="button" data-action="demo-login" data-email="alice@example.com">Alice · Driver</button>
                <button class="btn btn-ghost btn-sm" type="button" data-action="demo-login" data-email="bob@example.com">Bob · Attendant</button>
                <button class="btn btn-ghost btn-sm" type="button" data-action="demo-login" data-email="carol@example.com">Carol · Administrator</button>
              </div>
            </div>
          </div>
          <div class="card hero-panel">
            <header>Live snapshot</header>
            <div class="card-body">
              <div class="hero-metrics">
                <div><span class="hero-metric">${stats.free}</span><span class="muted">free spaces</span></div>
                <div><span class="hero-metric">${stats.activeSessions}</span><span class="muted">vehicles parked</span></div>
                <div><span class="hero-metric">${stats.bookings}</span><span class="muted">bookings held</span></div>
              </div>
              <div class="hero-meter">
                <div class="meter-label"><span>Facility occupancy</span><span>${occupancy}%</span></div>
                ${this.meter(occupancy)}
              </div>
              <div class="mini-lots">
                ${App.availabilitySummary().map((lot) => {
                  const used = lot.total ? Math.round(((lot.occupied + lot.reserved) / lot.total) * 100) : 0;
                  return `<div class="mini-lot"><span>${this.esc(lot.name)}</span><span class="muted">${lot.free} free</span>${this.meter(used)}</div>`;
                }).join('')}
              </div>
            </div>
          </div>
        </section>`;
      } else {
        const actions = [];
        if (user.role === 'driver') {
          actions.push('<a class="btn btn-primary" href="#/booking">Book a space</a>');
          actions.push('<a class="btn btn-ghost" href="#/vehicles">My vehicles</a>');
        } else if (user.role === 'attendant') {
          actions.push('<a class="btn btn-primary" href="#/attendant">Open entry / exit desk</a>');
          actions.push('<a class="btn btn-ghost" href="#/sessions">Session history</a>');
        } else {
          actions.push('<a class="btn btn-primary" href="#/admin">Administration</a>');
          actions.push('<a class="btn btn-ghost" href="#/admin?tab=reports">Reports</a>');
        }
        html += this.pageHeader('Welcome back, ' + this.esc(user.firstName || Data.fullName(user)),
          Data.ROLE_LABEL[user.role] + ' dashboard · ' + new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
          actions.join(''));
      }

      html += `<div class="stat-grid">
        ${this.stat(stats.lots, 'Lots')}
        ${this.stat(stats.totalSlots, 'Total slots')}
        ${this.stat(stats.free, 'Free', 'green')}
        ${this.stat(stats.occupied, 'Occupied', 'red')}
        ${this.stat(stats.reserved, 'Reserved', 'amber')}
        ${this.stat(this.money(stats.revenue), 'Revenue', 'blue')}
      </div>`;

      if (!user) {
        html += `<div class="feature-grid">
          <article class="feature"><div class="feature-icon">🅿️</div><h3>Live availability</h3><p>Browse every lot, zone and slot with colour-coded free, reserved and occupied states.</p></article>
          <article class="feature"><div class="feature-icon">📅</div><h3>Advance booking</h3><p>Reserve a space for a time window with conflict checks so two drivers never get the same slot.</p></article>
          <article class="feature"><div class="feature-icon">🚗</div><h3>Vehicle registry</h3><p>Register cars, SUVs and motorbikes with unique plate enforcement and soft deactivation.</p></article>
          <article class="feature"><div class="feature-icon">🎟️</div><h3>Entry / exit</h3><p>Attendants check vehicles in and out, with sessions, duration and active occupancy tracked.</p></article>
          <article class="feature"><div class="feature-icon">💳</div><h3>Tariff payments</h3><p>Grace-period billing, simulated gateway tokens, printable receipts and revenue reporting.</p></article>
          <article class="feature"><div class="feature-icon">📊</div><h3>Admin reports</h3><p>Occupancy, daily/weekly/monthly revenue, payment methods, usage metrics and CSV export.</p></article>
        </div>`;
      } else if (user.role === 'driver') {
        html += this.driverDashboard();
      } else if (user.role === 'attendant') {
        html += this.attendantDashboard();
      } else {
        html += this.adminDashboard();
      }

      this.root.innerHTML = html;
    },

    driverDashboard() {
      const bookings = App.myBookings().filter((b) => b.status === 'confirmed' && new Date(b.endTime) > new Date()).slice(0, 5);
      const vehicles = App.myVehicles().filter((v) => v.active);
      const bookingsHtml = bookings.length
        ? `<table><thead><tr><th>Slot</th><th>Vehicle</th><th>Window</th><th>Status</th></tr></thead><tbody>
            ${bookings.map((b) => {
              const slot = App.slot(b.slotId);
              const lot = slot ? App.lot(slot.lotId) : null;
              const vehicle = App.vehicle(b.vehicleId);
              return `<tr><td><strong>${this.esc(slot ? slot.number : '—')}</strong><span class="muted block">${this.esc(lot ? lot.name : '')}</span></td>
                <td>${this.esc(vehicle ? vehicle.plate : '—')}</td>
                <td>${this.fmt(b.startTime)}<span class="muted block">to ${this.fmt(b.endTime)}</span></td>
                <td>${this.statusBadge('reserved')}</td></tr>`;
            }).join('')}
          </tbody></table>`
        : this.empty('📅', 'No upcoming bookings. <a href="#/booking">Reserve a space</a>.');

      return `<div class="row mt-16">
        <div class="col-2"><div class="card"><header>Upcoming bookings <a class="btn btn-ghost btn-sm" href="#/bookings">View all</a></header>
          <div class="card-body table-wrap">${bookingsHtml}</div></div></div>
        <div class="col"><div class="card"><header>Your vehicles</header><div class="card-body">
          ${vehicles.length ? `<ul class="plain-list">${vehicles.map((v) => `<li><span><strong>${this.esc(v.plate)}</strong><span class="muted block">${this.typeLabel(v.type)}</span></span><a class="btn btn-ghost btn-sm" href="#/vehicles">Manage</a></li>`).join('')}</ul>` : this.empty('🚗', 'No vehicles yet. <a href="#/vehicles">Register one</a>.')}
        </div></div></div>
      </div>`;
    },

    attendantDashboard() {
      const active = App.activeSessions().slice(0, 6);
      const rows = active.length
        ? active.map((s) => {
            const v = App.vehicle(s.vehicleId);
            const slot = App.slot(s.slotId);
            const fee = App.previewFee(s.id);
            return `<tr><td>${this.esc(v ? v.plate : '—')}</td><td>${this.esc(slot ? slot.number : '—')}</td>
              <td>${this.fmt(s.entryTime)}</td><td>${this.minutesText(fee ? fee.fee.minutes : 0)}</td>
              <td>${this.money(fee ? fee.fee.amount : 0)}</td>
              <td><button class="btn btn-primary btn-sm" type="button" data-action="checkout" data-id="${s.id}">Check out</button></td></tr>`;
          }).join('')
        : `<tr><td colspan="6" class="center muted">No active sessions.</td></tr>`;
      return `<div class="row mt-16">
        <div class="col"><div class="card"><header>Active sessions <a class="btn btn-primary btn-sm" href="#/attendant">Open desk</a></header>
          <div class="card-body table-wrap"><table><thead><tr><th>Vehicle</th><th>Slot</th><th>Entry</th><th>Duration</th><th>Due</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div></div>
      </div>`;
    },

    adminDashboard() {
      const report = App.report();
      const recent = report.recentPayments.slice(0, 6);
      const rows = recent.length
        ? recent.map((p) => {
            const receipt = App.receipt(p.id);
            const v = receipt ? receipt.vehicle : null;
            return `<tr><td>${this.fmt(p.createdAt)}</td><td>${this.esc(v ? v.plate : '—')}</td><td>${this.esc(this.methodLabel(p.method))}</td><td>${this.money(p.amount)}</td><td><a class="btn btn-ghost btn-sm" href="#/receipt/${p.id}">Receipt</a></td></tr>`;
          }).join('')
        : `<tr><td colspan="5" class="center muted">No payments recorded.</td></tr>`;
      return `<div class="row mt-16">
        <div class="col"><div class="card"><header>Revenue <a class="btn btn-ghost btn-sm" href="#/admin?tab=reports">Reports</a></header><div class="card-body">
          <div class="mini-stat-grid">
            <div><span class="mini-stat">${this.money(report.revenue.today)}</span><span class="muted">today</span></div>
            <div><span class="mini-stat">${this.money(report.revenue.week)}</span><span class="muted">last 7 days</span></div>
            <div><span class="mini-stat">${this.money(report.revenue.month)}</span><span class="muted">this month</span></div>
            <div><span class="mini-stat">${this.money(report.revenue.all)}</span><span class="muted">all time</span></div>
          </div>
          <h4 class="section-title">Occupancy by lot</h4>
          ${report.occupancy.map((lot) => {
            const used = lot.total ? Math.round(((lot.occupied + lot.reserved) / lot.total) * 100) : 0;
            return `<div class="meter-row"><span>${this.esc(lot.name)}</span>${this.meter(used)}<span class="muted">${lot.free} free</span></div>`;
          }).join('')}
        </div></div></div>
        <div class="col-2"><div class="card"><header>Recent payments <a class="btn btn-ghost btn-sm" href="#/admin?tab=payments">View all</a></header>
          <div class="card-body table-wrap"><table><thead><tr><th>Date</th><th>Vehicle</th><th>Method</th><th>Amount</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div></div>
      </div>`;
    },

    // ---------------------------------------------------------- login / register
    login(params) {
      const user = App.currentUser();
      if (user) {
        this.root.innerHTML = this.pageHeader('Already signed in', 'You are signed in as ' + this.esc(Data.fullName(user)) + '.', '') +
          `<div class="card auth-card"><div class="card-body">
            <p>Use the navigation above, or sign out to switch accounts.</p>
            <div class="hero-actions"><a class="btn btn-primary" href="#/">Go to dashboard</a><button class="btn btn-ghost" type="button" data-action="logout">Sign out</button></div>
          </div></div>`;
        return;
      }
      const mode = params.get('mode') === 'register' ? 'register' : 'login';
      const next = params.get('next') || '';
      const loginPanel = `
        <form data-form="login" novalidate>
          <input type="hidden" name="next" value="${this.esc(next)}">
          <div class="field"><label for="login-email">Email</label><input id="login-email" name="email" type="email" autocomplete="email" required placeholder="alice@example.com"></div>
          <div class="field"><label for="login-password">Password</label><input id="login-password" name="password" type="password" autocomplete="current-password" required placeholder="password"></div>
          <button class="btn btn-primary btn-block" type="submit">Sign in</button>
        </form>
        <div class="demo-login">
          <span class="muted">Quick demo</span>
          <div class="demo-buttons">
            <button class="btn btn-ghost btn-sm" type="button" data-action="fill-demo" data-email="alice@example.com">Driver</button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="fill-demo" data-email="bob@example.com">Attendant</button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="fill-demo" data-email="carol@example.com">Administrator</button>
          </div>
        </div>`;
      const registerPanel = `
        <form data-form="register" novalidate>
          <div class="form-row">
            <div class="field"><label for="reg-first">First name</label><input id="reg-first" name="firstName" required></div>
            <div class="field"><label for="reg-last">Last name</label><input id="reg-last" name="lastName"></div>
          </div>
          <div class="field"><label for="reg-email">Email</label><input id="reg-email" name="email" type="email" required></div>
          <div class="field"><label for="reg-phone">Phone</label><input id="reg-phone" name="phone" placeholder="+1-555-0100"></div>
          <div class="form-row">
            <div class="field"><label for="reg-password">Password</label><input id="reg-password" name="password" type="password" required placeholder="At least 6 characters"></div>
            <div class="field"><label for="reg-role">Role</label><select id="reg-role" name="role">
              <option value="driver">Driver</option><option value="attendant">Attendant</option><option value="administrator">Administrator</option>
            </select></div>
          </div>
          <p class="hint">Role selection is open in this demo. In production, roles would be assigned by an administrator.</p>
          <button class="btn btn-primary btn-block" type="submit">Create account</button>
        </form>`;

      this.root.innerHTML = `<div class="auth-wrap">
        <div class="auth-side">
          <span class="eyebrow">Smart Parking</span>
          <h1>${mode === 'register' ? 'Create your account' : 'Welcome back'}</h1>
          <p class="lead">${mode === 'register' ? 'Register to reserve spaces, manage vehicles and track your parking activity.' : 'Sign in to manage bookings, vehicles, gate activity and payments.'}</p>
          <ul class="check-list">
            <li>Live slot availability across three lots</li>
            <li>Conflict-checked advance bookings</li>
            <li>Tariff billing with printable receipts</li>
          </ul>
        </div>
        <div class="card auth-card">
          <div class="auth-tabs">
            <a class="auth-tab${mode === 'login' ? ' active' : ''}" href="#/login${next ? '?next=' + encodeURIComponent(next) : ''}">Sign in</a>
            <a class="auth-tab${mode === 'register' ? ' active' : ''}" href="#/login?mode=register${next ? '&next=' + encodeURIComponent(next) : ''}">Register</a>
          </div>
          <div class="card-body">${mode === 'register' ? registerPanel : loginPanel}</div>
        </div>
      </div>`;
    },

    denied() {
      this.root.innerHTML = this.pageHeader('Access denied', 'Your role does not have permission to view this page.', '') +
        `<div class="card"><div class="card-body">${this.empty('🔒', 'Try the dashboard or sign in with a different account.')}
          <div class="center"><a class="btn btn-primary" href="#/">Back to dashboard</a></div></div></div>`;
    },

    notFound() {
      this.root.innerHTML = this.pageHeader('Page not found', 'That route does not exist.', '') +
        `<div class="card"><div class="card-body">${this.empty('🧭', 'Use the navigation to find your way back.')}
          <div class="center"><a class="btn btn-primary" href="#/">Back to dashboard</a></div></div></div>`;
    },

    // ---------------------------------------------------------- availability
    availability(params) {
      const filters = {
        lot: params.get('lot') || '',
        zone: params.get('zone') || '',
        type: params.get('type') || '',
        status: params.get('status') || '',
      };
      const lots = App.lots().filter((l) => l.isActive);
      const summary = App.availabilitySummary();
      const allZones = filters.lot ? App.zones(filters.lot) : App.zones();

      const lotOptions = lots.map((l) => `<option value="${l.id}"${filters.lot === l.id ? ' selected' : ''}>${this.esc(l.name)}</option>`).join('');
      const zoneOptions = `<option value="">All zones</option>` + allZones
        .filter((z) => !filters.lot || z.lotId === filters.lot)
        .map((z) => {
          const lot = App.lot(z.lotId);
          return `<option value="${z.id}"${filters.zone === z.id ? ' selected' : ''}>${this.esc(lot ? lot.name + ' · ' : '')}${this.esc(z.name)}</option>`;
        }).join('');
      const typeOptions = `<option value="">All types</option>` + Data.SLOT_TYPES
        .map((t) => `<option value="${t}"${filters.type === t ? ' selected' : ''}>${this.typeLabel(t)}</option>`).join('');
      const statusOptions = `<option value="">Any status</option>` + Data.SLOT_STATUS
        .map((s) => `<option value="${s}"${filters.status === s ? ' selected' : ''}>${SLOT_LABEL[s]}</option>`).join('');

      const summaryHtml = summary.map((lot) => {
        const used = lot.total ? Math.round(((lot.occupied + lot.reserved) / lot.total) * 100) : 0;
        return `<div class="lot-summary">
          <div class="lot-summary-head"><div><h3>${this.esc(lot.name)}</h3><span class="muted">${this.esc(lot.address || '—')}</span></div>
            <span class="pill">${lot.free} / ${lot.total} free</span></div>
          ${this.meter(used)}
          <div class="lot-summary-stats"><span><b class="text-green">${lot.free}</b> free</span><span><b class="text-red">${lot.occupied}</b> occupied</span><span><b class="text-amber">${lot.reserved}</b> reserved</span></div>
        </div>`;
      }).join('');

      let sections = '';
      const shownLots = lots.filter((l) => !filters.lot || l.id === filters.lot);
      shownLots.forEach((lot) => {
        const zones = App.zones(lot.id).filter((z) => !filters.zone || z.id === filters.zone);
        zones.forEach((zone) => {
          const slots = App.slots({
            lotId: lot.id,
            zoneId: zone.id,
            slotType: filters.type || undefined,
            status: filters.status || undefined,
            activeOnly: true,
          });
          if (!slots.length) return;
          sections += `<section class="slot-section">
            <div class="slot-section-head"><h3>${this.esc(lot.name)} · ${this.esc(zone.name)}</h3><span class="muted">${slots.length} slot${slots.length === 1 ? '' : 's'} shown</span></div>
            <div class="slot-grid">${slots.map((s) => `<button class="slot slot--${s.status}" type="button" data-action="slot" data-id="${s.id}" title="${this.esc(s.number)} · ${this.typeLabel(s.slotType)} · ${SLOT_LABEL[s.status]}">
              <span class="slot-number">${this.esc(s.number)}</span>
              <span class="slot-meta">${this.typeLabel(s.slotType)}</span>
            </button>`).join('')}</div>
          </section>`;
        });
      });
      if (!sections) sections = this.empty('🅿️', 'No slots match these filters.');

      this.root.innerHTML = this.pageHeader('Availability', 'Live status by lot, zone and slot',
        '<a class="btn btn-ghost" href="#/availability">Refresh</a>') +
        `<form class="filter-bar" data-filters="availability">
          <label class="field"><span>Lot</span><select name="lot" data-filter><option value="">All lots</option>${lotOptions}</select></label>
          <label class="field"><span>Zone</span><select name="zone" data-filter>${zoneOptions}</select></label>
          <label class="field"><span>Type</span><select name="type" data-filter>${typeOptions}</select></label>
          <label class="field"><span>Status</span><select name="status" data-filter>${statusOptions}</select></label>
        </form>
        <div class="lot-summary-grid">${summaryHtml}</div>
        <div class="legend">
          <span><i class="dot dot--free"></i>Free</span>
          <span><i class="dot dot--reserved"></i>Reserved</span>
          <span><i class="dot dot--occupied"></i>Occupied</span>
          ${App.is('driver') ? '<span class="muted">Click a slot to reserve it.</span>' : '<span class="muted">Click a slot for details.</span>'}
        </div>
        ${sections}`;
    },

    // ---------------------------------------------------------- booking
    booking(params) {
      const user = App.currentUser();
      const vehicles = App.myVehicles().filter((v) => v.active);
      const lots = App.lots().filter((l) => l.isActive);
      const presetSlotId = params.get('slot') || this.pendingSlot || '';
      const presetSlot = presetSlotId ? App.slot(presetSlotId) : null;

      if (!vehicles.length) {
        this.root.innerHTML = this.pageHeader('Book a space', 'Reserve a slot in advance', '') +
          `<div class="card"><div class="card-body">${this.empty('🚗', 'Register a vehicle before booking a space.')}
          <div class="center"><a class="btn btn-primary" href="#/vehicles">Register a vehicle</a></div></div></div>`;
        return;
      }
      if (!lots.length) {
        this.root.innerHTML = this.pageHeader('Book a space', 'Reserve a slot in advance', '') +
          `<div class="card"><div class="card-body">${this.empty('🅿️', 'No parking lots are configured yet.')}</div></div>`;
        return;
      }

      const initialLot = presetSlot ? presetSlot.lotId : lots[0].id;
      const initialZone = presetSlot ? presetSlot.zoneId : '';
      const start = new Date();
      start.setSeconds(0, 0);
      start.setMinutes(Math.ceil(start.getMinutes() / 30) * 30);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
      const zones = App.zones(initialLot);

      this.root.innerHTML = this.pageHeader('Book a space', 'Reserve a slot in advance · conflict-checked',
        '<a class="btn btn-ghost" href="#/availability">See availability</a>') +
        `<div class="row">
          <div class="col-2"><div class="card"><header>New booking</header><div class="card-body">
            <form data-form="booking" novalidate>
              <input type="hidden" name="presetSlot" value="${this.esc(presetSlotId)}">
              <div class="form-row">
                <div class="field"><label>Lot</label><select name="lotId" required>${lots.map((l) => `<option value="${l.id}"${l.id === initialLot ? ' selected' : ''}>${this.esc(l.name)}</option>`).join('')}</select></div>
                <div class="field"><label>Zone</label><select name="zoneId"><option value="">All zones</option>${zones.map((z) => `<option value="${z.id}"${z.id === initialZone ? ' selected' : ''}>${this.esc(z.name)}</option>`).join('')}</select></div>
              </div>
              <div class="field"><label>Slot</label><select name="slotId" required></select></div>
              <div class="field"><label>Vehicle</label><select name="vehicleId" required>${vehicles.map((v) => `<option value="${v.id}">${this.esc(v.plate)} · ${this.typeLabel(v.type)}</option>`).join('')}</select></div>
              <div class="form-row">
                <div class="field"><label>Start</label><input type="datetime-local" name="startTime" value="${this.toLocalInput(start)}" required></div>
                <div class="field"><label>End</label><input type="datetime-local" name="endTime" value="${this.toLocalInput(end)}" required></div>
              </div>
              <button class="btn btn-primary btn-block" type="submit">Confirm booking</button>
            </form>
            <p class="hint mt-8">A booking holds the slot as reserved. If it is not checked in within the grace period after the start time, it is released automatically.</p>
          </div></div></div>
          <div class="col"><div class="card"><header>How it works</header><div class="card-body">
            <ol class="step-list">
              <li><span>1</span><div><strong>Pick a window</strong><p>Choose a lot, zone and free slot, then set the start and end time.</p></div></li>
              <li><span>2</span><div><strong>Confirm</strong><p>Overlapping confirmed bookings are rejected, so double booking is prevented.</p></div></li>
              <li><span>3</span><div><strong>Check in</strong><p>The attendant checks your plate in at the gate; the slot becomes occupied.</p></div></li>
              <li><span>4</span><div><strong>Check out</strong><p>On exit the fee is calculated from the tariff and grace period, then paid.</p></div></li>
            </ol>
          </div></div></div>
        </div>`;

      this.refreshBookingForm('lot');
    },

    refreshBookingForm(changed) {
      const form = this.root.querySelector('form[data-form="booking"]');
      if (!form) return;
      const lotSel = form.querySelector('[name="lotId"]');
      const zoneSel = form.querySelector('[name="zoneId"]');
      const slotSel = form.querySelector('[name="slotId"]');
      const startEl = form.querySelector('[name="startTime"]');
      const endEl = form.querySelector('[name="endTime"]');
      if (!lotSel || !zoneSel || !slotSel) return;

      if (changed === 'lot') {
        const previous = zoneSel.value;
        const zones = App.zones(lotSel.value);
        zoneSel.innerHTML = '<option value="">All zones</option>' + zones
          .map((z) => `<option value="${z.id}">${this.esc(z.name)}</option>`).join('');
        if (zones.some((z) => z.id === previous)) zoneSel.value = previous;
      }

      const start = startEl ? startEl.value : '';
      const end = endEl ? endEl.value : '';
      const slots = App.availableSlotsForWindow(lotSel.value, zoneSel.value, start, end);
      const previousSlot = slotSel.value;
      const preset = form.querySelector('[name="presetSlot"]');
      slotSel.innerHTML = slots.length
        ? slots.map((s) => {
            const zone = App.zone(s.zoneId);
            return `<option value="${s.id}">${this.esc(s.number)} · ${this.esc(zone ? zone.name : '')} · ${this.typeLabel(s.slotType)} · ${SLOT_LABEL[s.status]}</option>`;
          }).join('')
        : '<option value="">No available slots for this window</option>';
      const wanted = (preset && preset.value) || previousSlot;
      if (wanted && slots.some((s) => s.id === wanted)) slotSel.value = wanted;
    },

    // ---------------------------------------------------------- my bookings
    bookings() {
      const bookings = App.myBookings();
      const rows = bookings.length
        ? bookings.map((b) => {
            const slot = App.slot(b.slotId);
            const lot = slot ? App.lot(slot.lotId) : null;
            const vehicle = App.vehicle(b.vehicleId);
            const confirmed = b.status === 'confirmed';
            return `<tr>
              <td><strong>${this.esc(slot ? slot.number : '—')}</strong><span class="muted block">${this.esc(lot ? lot.name : '')}</span></td>
              <td>${this.esc(vehicle ? vehicle.plate : '—')}<span class="muted block">${vehicle ? this.typeLabel(vehicle.type) : ''}</span></td>
              <td>${this.fmt(b.startTime)}<span class="muted block">to ${this.fmt(b.endTime)}</span></td>
              <td>${this.statusBadge(b.status)}</td>
              <td class="nowrap">${confirmed ? `<button class="btn btn-ghost btn-sm" type="button" data-action="edit-booking" data-id="${b.id}">Modify</button> <button class="btn btn-danger btn-sm" type="button" data-action="cancel-booking" data-id="${b.id}">Cancel</button>` : '—'}</td>
            </tr>`;
          }).join('')
        : `<tr><td colspan="5" class="center muted">No bookings yet. <a href="#/booking">Reserve a space</a>.</td></tr>`;

      this.root.innerHTML = this.pageHeader('My bookings', 'Your reservations and their status',
        '<a class="btn btn-primary" href="#/booking">New booking</a>') +
        `<div class="card"><div class="card-body table-wrap"><table>
          <thead><tr><th>Slot</th><th>Vehicle</th><th>Window</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${rows}</tbody></table></div></div>`;
    },

    // ---------------------------------------------------------- my vehicles
    vehicles() {
      const user = App.currentUser();
      const vehicles = App.myVehicles();
      const rows = vehicles.length
        ? vehicles.map((v) => {
            const activeSession = App.activeSessions().find((s) => s.vehicleId === v.id);
            return `<tr class="${v.active ? '' : 'row-muted'}">
              <td><strong>${this.esc(v.plate)}</strong><span class="muted block">${this.fmtDate(v.createdAt)}</span></td>
              <td>${this.typeLabel(v.type)}</td>
              <td>${this.esc(v.ownerName)}<span class="muted block">${this.esc(v.phone || '—')}</span></td>
              <td>${v.active ? '<span class="badge badge-free">Active</span>' : '<span class="badge badge-inactive">Inactive</span>'}${activeSession ? '<span class="badge badge-occupied block mt-4">Parked</span>' : ''}</td>
              <td class="nowrap">
                <button class="btn btn-ghost btn-sm" type="button" data-action="edit-vehicle" data-id="${v.id}">Edit</button>
                <button class="btn ${v.active ? 'btn-danger' : 'btn-primary'} btn-sm" type="button" data-action="toggle-vehicle" data-id="${v.id}" data-active="${v.active ? 'false' : 'true'}">${v.active ? 'Deactivate' : 'Reactivate'}</button>
              </td></tr>`;
          }).join('')
        : `<tr><td colspan="5" class="center muted">No vehicles registered.</td></tr>`;

      this.root.innerHTML = this.pageHeader('My vehicles', 'Register and manage your vehicles', '') +
        `<div class="row">
          <div class="col-2"><div class="card"><header>Registered vehicles</header><div class="card-body table-wrap"><table>
            <thead><tr><th>Plate</th><th>Type</th><th>Owner</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div></div></div>
          <div class="col"><div class="card"><header>Register vehicle</header><div class="card-body">
            <form data-form="vehicle-add" novalidate>
              <div class="field"><label>Plate number</label><input name="plate" required placeholder="ABC-1234" maxlength="16"></div>
              <div class="field"><label>Type</label><select name="type">${Data.VEHICLE_TYPES.map((t) => `<option value="${t}">${this.typeLabel(t)}</option>`).join('')}</select></div>
              <div class="field"><label>Owner name</label><input name="ownerName" required value="${this.esc(Data.fullName(user))}"></div>
              <div class="field"><label>Phone</label><input name="phone" value="${this.esc(user.phone || '')}"></div>
              <button class="btn btn-primary btn-block" type="submit">Register vehicle</button>
            </form>
            <p class="hint mt-8">Plates are stored in upper case and must be unique among active vehicles.</p>
          </div></div></div>
        </div>`;
    },

    // ---------------------------------------------------------- attendant
    attendant() {
      const active = App.activeSessions();
      const slots = App.slots({ activeOnly: true }).filter((s) => s.status !== 'occupied');
      const vehicles = App.allVehicles().filter((v) => v.active);
      const slotOptions = slots.map((s) => {
        const lot = App.lot(s.lotId);
        const zone = App.zone(s.zoneId);
        return `<option value="${s.id}">${this.esc(s.number)} · ${this.esc(lot ? lot.name : '')}${zone ? ' · ' + this.esc(zone.name) : ''} · ${SLOT_LABEL[s.status]}</option>`;
      }).join('');

      const activeRows = active.length
        ? active.map((s) => {
            const v = App.vehicle(s.vehicleId);
            const slot = App.slot(s.slotId);
            const fee = App.previewFee(s.id);
            const owner = v ? App.state.users.find((u) => u.id === v.userId) : null;
            return `<tr>
              <td><strong>${this.esc(v ? v.plate : '—')}</strong><span class="muted block">${this.esc(owner ? Data.fullName(owner) : '')}</span></td>
              <td>${this.esc(slot ? slot.number : '—')}</td>
              <td>${this.fmt(s.entryTime)}</td>
              <td>${this.minutesText(fee ? fee.fee.minutes : 0)}</td>
              <td>${this.money(fee ? fee.fee.amount : 0)}</td>
              <td><button class="btn btn-primary btn-sm" type="button" data-action="checkout" data-id="${s.id}">Check out</button></td>
            </tr>`;
          }).join('')
        : `<tr><td colspan="6" class="center muted">No active sessions.</td></tr>`;

      const completed = App.sessionHistory({ status: 'completed' }).slice(0, 5);
      const completedRows = completed.length
        ? completed.map((s) => {
            const v = App.vehicle(s.vehicleId);
            const slot = App.slot(s.slotId);
            return `<tr><td>${this.esc(v ? v.plate : '—')}</td><td>${this.esc(slot ? slot.number : '—')}</td><td>${this.fmt(s.entryTime)}</td><td>${this.fmt(s.exitTime)}</td><td>${s.paymentId ? '<span class="badge badge-free">Paid</span>' : '<span class="badge badge-expired">Unpaid</span>'}</td></tr>`;
          }).join('')
        : `<tr><td colspan="5" class="center muted">No completed sessions yet.</td></tr>`;

      this.root.innerHTML = this.pageHeader('Attendant desk', 'Vehicle check-in and check-out',
        '<a class="btn btn-ghost" href="#/sessions">Session history</a>') +
        `<div class="row">
          <div class="col"><div class="card"><header>Check in</header><div class="card-body">
            ${vehicles.length && slots.length ? `<form data-form="checkin" novalidate>
              <div class="field"><label>Plate number</label><input name="plate" required list="active-plates" placeholder="ABC-1234" autocomplete="off">
                <datalist id="active-plates">${vehicles.map((v) => `<option value="${this.esc(v.plate)}">${this.esc(v.ownerName)}</option>`).join('')}</datalist>
              </div>
              <div class="field"><label>Slot</label><select name="slotId" required>${slotOptions}</select></div>
              <button class="btn btn-primary btn-block" type="submit">Check in vehicle</button>
            </form>` : this.empty('🚧', vehicles.length ? 'No free or reserved slots are available.' : 'No active vehicles are registered.')}
            <p class="hint mt-8">Only active vehicles can enter. A slot that is already occupied is rejected.</p>
          </div></div></div>
          <div class="col-2"><div class="card"><header>Active sessions <span class="pill">${active.length}</span></header>
            <div class="card-body table-wrap"><table><thead><tr><th>Vehicle</th><th>Slot</th><th>Entry</th><th>Duration</th><th>Due</th><th></th></tr></thead><tbody>${activeRows}</tbody></table></div></div></div>
        </div>
        <div class="card mt-16"><header>Recent completed sessions</header>
          <div class="card-body table-wrap"><table><thead><tr><th>Vehicle</th><th>Slot</th><th>Entry</th><th>Exit</th><th>Payment</th></tr></thead><tbody>${completedRows}</tbody></table></div></div>`;
    },

    // ---------------------------------------------------------- session history
    sessions(params) {
      const filters = {
        plate: params.get('plate') || '',
        status: params.get('status') || '',
        dateFrom: params.get('dateFrom') || '',
        dateTo: params.get('dateTo') || '',
      };
      const sessions = App.sessionHistory(filters);
      const rows = sessions.length
        ? sessions.map((s) => {
            const v = App.vehicle(s.vehicleId);
            const slot = App.slot(s.slotId);
            const lot = slot ? App.lot(slot.lotId) : null;
            return `<tr>
              <td><strong>${this.esc(v ? v.plate : '—')}</strong><span class="muted block">${this.esc(v ? this.typeLabel(v.type) : '')}</span></td>
              <td>${this.esc(slot ? slot.number : '—')}<span class="muted block">${this.esc(lot ? lot.name : '')}</span></td>
              <td>${this.fmt(s.entryTime)}</td>
              <td>${this.fmt(s.exitTime)}</td>
              <td>${this.minutesText(App.sessionMinutes(s))}</td>
              <td>${s.amount === null ? '—' : this.money(s.amount)}</td>
              <td>${s.exitTime ? (s.paymentId ? '<span class="badge badge-free">Paid</span>' : `<button class="btn btn-ghost btn-sm" type="button" data-action="charge" data-id="${s.id}">Charge</button>`) : '<span class="badge badge-occupied">Active</span>'}</td>
            </tr>`;
          }).join('')
        : `<tr><td colspan="7" class="center muted">No sessions match these filters.</td></tr>`;

      this.root.innerHTML = this.pageHeader('Session history', 'Entry and exit records with filters',
        '<button class="btn btn-ghost" type="button" data-action="export-sessions">Export CSV</button>') +
        `<form class="filter-bar" data-form="filter-sessions">
          <label class="field"><span>Plate</span><input name="plate" value="${this.esc(filters.plate)}" placeholder="ABC"></label>
          <label class="field"><span>Status</span><select name="status">
            <option value="">All</option>
            <option value="active"${filters.status === 'active' ? ' selected' : ''}>Active</option>
            <option value="completed"${filters.status === 'completed' ? ' selected' : ''}>Completed</option>
          </select></label>
          <label class="field"><span>From</span><input type="date" name="dateFrom" value="${this.esc(filters.dateFrom)}"></label>
          <label class="field"><span>To</span><input type="date" name="dateTo" value="${this.esc(filters.dateTo)}"></label>
          <button class="btn btn-primary" type="submit">Apply</button>
          <a class="btn btn-ghost" href="#/sessions">Reset</a>
        </form>
        <div class="card"><div class="card-body table-wrap"><table>
          <thead><tr><th>Vehicle</th><th>Slot</th><th>Entry</th><th>Exit</th><th>Duration</th><th>Amount</th><th>Payment</th></tr></thead>
          <tbody>${rows}</tbody></table></div></div>`;
    },

    // ---------------------------------------------------------- administration
    admin(params) {
      const tab = params.get('tab') || 'users';
      const tabs = [['users', 'Users'], ['facility', 'Facility'], ['tariffs', 'Tariffs'], ['payments', 'Payments'], ['reports', 'Reports']];
      const body = tab === 'facility' ? this.adminFacility()
        : tab === 'tariffs' ? this.adminTariffs()
        : tab === 'payments' ? this.adminPayments()
        : tab === 'reports' ? this.adminReports()
        : this.adminUsers();

      this.root.innerHTML = this.pageHeader('Administration', 'Users, facility, tariffs, payments and reports',
        '<button class="btn btn-ghost" type="button" data-action="reset-demo">Reset demo data</button>') +
        `<div class="tabs">${tabs.map(([key, label]) => `<a class="tab${tab === key ? ' active' : ''}" href="#/admin?tab=${key}">${label}</a>`).join('')}</div>
        ${body}`;
    },

    adminUsers() {
      const users = App.users();
      const me = App.currentUser();
      const rows = users.map((u) => `<tr class="${u.isActive ? '' : 'row-muted'}">
        <td><strong>${this.esc(Data.fullName(u))}</strong><span class="muted block">${this.esc(u.phone || '—')}</span></td>
        <td>${this.esc(u.email)}</td>
        <td>${u.id === me.id ? this.roleBadge(u.role) : `<select class="select-inline" data-user-role data-id="${u.id}">${Data.ROLES.map((r) => `<option value="${r}"${u.role === r ? ' selected' : ''}>${Data.ROLE_LABEL[r]}</option>`).join('')}</select>`}</td>
        <td>${u.id === me.id ? '<span class="badge badge-free">Active</span>' : `<label class="switch"><input type="checkbox" data-user-active data-id="${u.id}"${u.isActive ? ' checked' : ''}><span></span></label>`}</td>
        <td>${this.fmtDate(u.createdAt)}</td>
      </tr>`).join('');

      return `<div class="row">
        <div class="col-2"><div class="card"><header>All users <span class="pill">${users.length}</span></header>
          <div class="card-body table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Active</th><th>Joined</th></tr></thead><tbody>${rows}</tbody></table></div></div></div>
        <div class="col"><div class="card"><header>Add user</header><div class="card-body">
          <form data-form="admin-add-user" novalidate>
            <div class="form-row">
              <div class="field"><label>First name</label><input name="firstName" required></div>
              <div class="field"><label>Last name</label><input name="lastName"></div>
            </div>
            <div class="field"><label>Email</label><input name="email" type="email" required></div>
            <div class="field"><label>Phone</label><input name="phone"></div>
            <div class="field"><label>Role</label><select name="role">${Data.ROLES.map((r) => `<option value="${r}">${Data.ROLE_LABEL[r]}</option>`).join('')}</select></div>
            <div class="field"><label>Password</label><input name="password" type="password" required placeholder="At least 6 characters"></div>
            <button class="btn btn-primary btn-block" type="submit">Add user</button>
          </form>
        </div></div></div>
      </div>`;
    },

    adminFacility() {
      const lots = App.lots();
      const rows = lots.length ? lots.map((lot) => {
        const slots = App.slots({ lotId: lot.id, activeOnly: true });
        const free = slots.filter((s) => s.status === 'free').length;
        const occupied = slots.filter((s) => s.status === 'occupied').length;
        const reserved = slots.filter((s) => s.status === 'reserved').length;
        const zones = App.zones(lot.id);
        return `<tr>
          <td><strong>${this.esc(lot.name)}</strong><span class="muted block">${this.esc(lot.address || '—')}</span></td>
          <td>${zones.length ? zones.map((z) => `<span class="tag-chip">${this.esc(z.name)}</span>`).join('') : '<span class="muted">—</span>'}</td>
          <td>${slots.length}</td>
          <td><span class="text-green">${free}</span> / <span class="text-red">${occupied}</span> / <span class="text-amber">${reserved}</span></td>
          <td class="nowrap">
            <button class="btn btn-ghost btn-sm" type="button" data-action="add-slots" data-id="${lot.id}">Add slots</button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="add-zone" data-id="${lot.id}">Add zone</button>
            <button class="btn btn-danger btn-sm" type="button" data-action="delete-lot" data-id="${lot.id}">Delete</button>
          </td>
        </tr>`;
      }).join('') : `<tr><td colspan="5" class="center muted">No lots configured.</td></tr>`;

      return `<div class="row">
        <div class="col-2"><div class="card"><header>Lots and zones</header>
          <div class="card-body table-wrap"><table><thead><tr><th>Lot</th><th>Zones</th><th>Slots</th><th>Free / occ / res</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div></div></div>
        <div class="col"><div class="card"><header>Add a lot</header><div class="card-body">
          <form data-form="facility-add-lot" novalidate>
            <div class="field"><label>Lot name</label><input name="name" required placeholder="South Lot"></div>
            <div class="field"><label>Address</label><input name="address" placeholder="Library basement"></div>
            <div class="form-row">
              <div class="field"><label>Zone name</label><input name="zoneName" value="Zone D"></div>
              <div class="field"><label>Slot type</label><select name="slotType">${Data.SLOT_TYPES.map((t) => `<option value="${t}">${this.typeLabel(t)}</option>`).join('')}</select></div>
            </div>
            <div class="field"><label>Number of slots</label><input name="slotCount" type="number" min="1" max="400" value="12"></div>
            <button class="btn btn-primary btn-block" type="submit">Create lot</button>
          </form>
          <p class="hint mt-8">Creating a lot also creates one zone and a numbered slot block. Add more zones or slots later from the table.</p>
        </div></div></div>
      </div>`;
    },

    adminTariffs() {
      const rows = App.tariffs().map((t) => `<tr>
        <td><strong>${this.typeLabel(t.vehicleType)}</strong></td>
        <td><input class="input-inline" type="number" min="0" step="0.5" value="${t.ratePerHour}" data-rate="${t.id}" aria-label="Rate for ${t.vehicleType}"></td>
        <td><input class="input-inline" type="number" min="0" step="1" value="${t.graceMinutes}" data-grace="${t.id}" aria-label="Grace minutes for ${t.vehicleType}"></td>
        <td><button class="btn btn-primary btn-sm" type="button" data-action="save-tariff" data-id="${t.id}">Save</button></td>
      </tr>`).join('');
      return `<div class="card"><header>Tariffs</header><div class="card-body">
        <p class="muted">Fees are calculated per started hour after the grace period. Example: 1h 20m with a 15 minute grace and ৳5/hour bills 2 hours.</p>
        <div class="table-wrap"><table><thead><tr><th>Vehicle type</th><th>Rate per hour (৳)</th><th>Grace (minutes)</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>
      </div></div>`;
    },

    adminPayments() {
      const payments = App.payments();
      const unpaid = App.unpaidSessions();
      const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
      const todayTotal = payments.filter((p) => new Date(p.createdAt) >= startOfDay).reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const total = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

      const rows = payments.length ? payments.map((p) => {
        const receipt = App.receipt(p.id);
        const v = receipt ? receipt.vehicle : null;
        const slot = receipt ? receipt.slot : null;
        const lot = receipt ? receipt.lot : null;
        return `<tr>
          <td>${this.fmt(p.createdAt)}</td>
          <td>${this.esc(v ? v.plate : '—')}</td>
          <td>${this.esc(slot ? slot.number : '—')}<span class="muted block">${this.esc(lot ? lot.name : '')}</span></td>
          <td>${this.esc(this.methodLabel(p.method))}</td>
          <td>${this.money(p.amount)}</td>
          <td><span class="badge badge-free">${this.esc(p.status)}</span></td>
          <td><a class="btn btn-ghost btn-sm" href="#/receipt/${p.id}">Receipt</a></td>
        </tr>`;
      }).join('') : `<tr><td colspan="7" class="center muted">No payments recorded.</td></tr>`;

      const unpaidRows = unpaid.length ? unpaid.map((s) => {
        const v = App.vehicle(s.vehicleId);
        const slot = App.slot(s.slotId);
        const fee = App.previewFee(s.id);
        return `<tr><td>${this.esc(v ? v.plate : '—')}</td><td>${this.esc(slot ? slot.number : '—')}</td><td>${this.fmt(s.exitTime)}</td><td>${this.money(fee ? fee.fee.amount : 0)}</td><td><button class="btn btn-primary btn-sm" type="button" data-action="charge" data-id="${s.id}">Charge</button></td></tr>`;
      }).join('') : `<tr><td colspan="5" class="center muted">No unpaid completed sessions.</td></tr>`;

      return `<div class="stat-grid stat-grid--four">
        ${this.stat(this.money(total), 'All-time revenue', 'green')}
        ${this.stat(this.money(todayTotal), 'Today', 'blue')}
        ${this.stat(payments.length, 'Payments')}
        ${this.stat(unpaid.length, 'Unpaid sessions', unpaid.length ? 'amber' : '')}
      </div>
      <div class="card"><header>Payments <button class="btn btn-ghost btn-sm" type="button" data-action="export-payments">Export CSV</button></header>
        <div class="card-body table-wrap"><table><thead><tr><th>Date</th><th>Vehicle</th><th>Slot</th><th>Method</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>
      <div class="card mt-16"><header>Unpaid completed sessions</header>
        <div class="card-body table-wrap"><table><thead><tr><th>Vehicle</th><th>Slot</th><th>Exit</th><th>Amount due</th><th></th></tr></thead><tbody>${unpaidRows}</tbody></table></div></div>`;
    },

    adminReports() {
      const report = App.report();
      const methods = Object.keys(report.methods);
      const methodTotal = methods.reduce((sum, m) => sum + report.methods[m], 0);
      const methodRows = methods.length ? methods.map((m) => {
        const pct = methodTotal ? Math.round((report.methods[m] / methodTotal) * 100) : 0;
        return `<div class="meter-row"><span>${this.esc(this.methodLabel(m))}</span>${this.meter(pct)}<span class="muted">${this.money(report.methods[m])}</span></div>`;
      }).join('') : '<p class="muted">No payments yet.</p>';

      const recent = report.recentPayments.length ? report.recentPayments.map((p) => {
        const receipt = App.receipt(p.id);
        const v = receipt ? receipt.vehicle : null;
        return `<tr><td>${this.fmt(p.createdAt)}</td><td>${this.esc(v ? v.plate : '—')}</td><td>${this.esc(this.methodLabel(p.method))}</td><td>${this.money(p.amount)}</td><td><a class="btn btn-ghost btn-sm" href="#/receipt/${p.id}">Receipt</a></td></tr>`;
      }).join('') : `<tr><td colspan="5" class="center muted">No payments yet.</td></tr>`;

      return `<div class="stat-grid stat-grid--four">
        ${this.stat(this.money(report.revenue.today), 'Revenue today', 'green')}
        ${this.stat(this.money(report.revenue.week), 'Last 7 days', 'blue')}
        ${this.stat(this.money(report.revenue.month), 'This month', 'amber')}
        ${this.stat(this.money(report.revenue.all), 'All time')}
      </div>
      <div class="row">
        <div class="col"><div class="card"><header>Occupancy by lot</header><div class="card-body">
          ${report.occupancy.map((lot) => {
            const used = lot.total ? Math.round(((lot.occupied + lot.reserved) / lot.total) * 100) : 0;
            return `<div class="meter-row"><span>${this.esc(lot.name)}</span>${this.meter(used)}<span class="muted">${lot.occupied + lot.reserved}/${lot.total}</span></div>`;
          }).join('') || '<p class="muted">No lots configured.</p>'}
        </div></div></div>
        <div class="col"><div class="card"><header>Usage</header><div class="card-body">
          <div class="mini-stat-grid">
            <div><span class="mini-stat">${report.usage.totalSessions}</span><span class="muted">sessions</span></div>
            <div><span class="mini-stat">${report.usage.activeSessions}</span><span class="muted">active now</span></div>
            <div><span class="mini-stat">${report.usage.completedSessions}</span><span class="muted">completed</span></div>
            <div><span class="mini-stat">${this.minutesText(report.usage.averageMinutes)}</span><span class="muted">avg. stay</span></div>
            <div><span class="mini-stat">${report.usage.confirmedBookings}</span><span class="muted">confirmed bookings</span></div>
            <div><span class="mini-stat">${report.usage.expiredBookings}</span><span class="muted">expired bookings</span></div>
          </div>
        </div></div></div>
      </div>
      <div class="row mt-16">
        <div class="col"><div class="card"><header>Payment methods</header><div class="card-body">${methodRows}</div></div></div>
        <div class="col-2"><div class="card"><header>Recent payments <button class="btn btn-ghost btn-sm" type="button" data-action="export-payments">Export CSV</button></header>
          <div class="card-body table-wrap"><table><thead><tr><th>Date</th><th>Vehicle</th><th>Method</th><th>Amount</th><th></th></tr></thead><tbody>${recent}</tbody></table></div></div></div>
      </div>`;
    },

    // ---------------------------------------------------------- receipt
    receipt(paymentId) {
      const data = App.receipt(paymentId);
      if (!data) {
        this.root.innerHTML = this.pageHeader('Receipt', 'Payment not found', '') +
          `<div class="card"><div class="card-body">${this.empty('🧾', 'That receipt does not exist.')}
            <div class="center"><a class="btn btn-primary" href="#/admin?tab=payments">Back to payments</a></div></div></div>`;
        return;
      }
      const p = data.payment;
      const s = data.session;
      const fee = data.fee;
      const owner = data.user ? Data.fullName(data.user) : '—';
      document.title = 'Receipt ' + p.id + ' — Smart Parking';
      this.root.innerHTML = `<div class="receipt-actions no-print">
          <button class="btn btn-ghost" type="button" data-action="back">Back</button>
          <button class="btn btn-primary" type="button" data-action="print">Print receipt</button>
        </div>
        <article class="receipt card">
          <header class="receipt-head">
            <div class="brand"><div class="mark">P</div> Smart<span class="text-green">Parking</span></div>
            <div class="receipt-meta"><strong>Payment receipt</strong><span>${this.esc(p.id)}</span><span>${this.fmtFull(p.createdAt)}</span></div>
          </header>
          <div class="receipt-body">
            <div class="receipt-grid">
              <div><span class="label">Billed to</span><strong>${this.esc(owner)}</strong><span class="muted">${this.esc(data.user ? data.user.email : '')}</span></div>
              <div><span class="label">Vehicle</span><strong>${this.esc(data.vehicle ? data.vehicle.plate : '—')}</strong><span class="muted">${data.vehicle ? this.typeLabel(data.vehicle.type) : '—'}</span></div>
              <div><span class="label">Location</span><strong>${this.esc(data.lot ? data.lot.name : '—')}</strong><span class="muted">${this.esc(data.zone ? data.zone.name : '')} · Slot ${this.esc(data.slot ? data.slot.number : '—')}</span></div>
              <div><span class="label">Method</span><strong>${this.esc(this.methodLabel(p.method))}</strong><span class="badge badge-free">${this.esc(p.status)}</span></div>
            </div>
            <table class="receipt-table"><tbody>
              <tr><td>Entry</td><td>${this.fmtFull(s.entryTime)}</td></tr>
              <tr><td>Exit</td><td>${this.fmtFull(s.exitTime)}</td></tr>
              <tr><td>Duration</td><td>${this.minutesText(fee.minutes)} (${fee.hours} billable hour${fee.hours === 1 ? '' : 's'})</td></tr>
              <tr><td>Rate</td><td>${this.money(fee.rate)} / hour</td></tr>
              <tr><td>Grace period</td><td>${fee.graceMinutes} minutes</td></tr>
              <tr><td>Session</td><td class="font-mono">${this.esc(s.id)}</td></tr>
            </tbody></table>
            <div class="receipt-total"><span>Total paid</span><strong>${this.money(p.amount)}</strong></div>
            <p class="receipt-note">Thank you for parking with us. This receipt is generated by the Smart Parking Management System demo.</p>
          </div>
        </article>`;
    },

    // ---------------------------------------------------------- modals
    openProfile() {
      const u = App.currentUser();
      if (!u) return;
      this.openModal(`<div class="modal-head"><div><h2>My profile</h2><p class="muted">${this.esc(Data.ROLE_LABEL[u.role])} account</p></div></div>
        <form data-form="profile" novalidate>
          <div class="form-row">
            <div class="field"><label>First name</label><input name="firstName" value="${this.esc(u.firstName)}" required></div>
            <div class="field"><label>Last name</label><input name="lastName" value="${this.esc(u.lastName)}"></div>
          </div>
          <div class="field"><label>Email</label><input value="${this.esc(u.email)}" disabled></div>
          <div class="field"><label>Phone</label><input name="phone" value="${this.esc(u.phone || '')}"></div>
          <div class="field"><label>New password <span class="muted">(leave blank to keep current)</span></label><input name="password" type="password" autocomplete="new-password" placeholder="At least 6 characters"></div>
          <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save changes</button></div>
        </form>`);
    },

    openSlot(slotId) {
      const slot = App.slot(slotId);
      if (!slot) return;
      const lot = App.lot(slot.lotId);
      const zone = App.zone(slot.zoneId);
      const bookings = App.bookingsForSlot(slotId).filter((b) => b.status === 'confirmed' && new Date(b.endTime) > new Date());
      const activeSession = App.activeSessions().find((s) => s.slotId === slotId);
      const bookingRows = bookings.length ? `<ul class="plain-list compact">${bookings.map((b) => {
        const v = App.vehicle(b.vehicleId);
        return `<li><span>${this.fmt(b.startTime)} → ${this.fmt(b.endTime)}</span><span class="muted">${this.esc(v ? v.plate : '')}</span></li>`;
      }).join('')}</ul>` : '<p class="muted">No upcoming bookings for this slot.</p>';

      let actions = '';
      if (App.is('driver')) {
        actions = slot.status === 'occupied'
          ? '<button class="btn btn-ghost" type="button" disabled>Currently occupied</button>'
          : `<button class="btn btn-primary" type="button" data-action="book-now" data-id="${slot.id}">Book this slot</button>`;
      } else if (App.can(['attendant', 'administrator'])) {
        actions = `<div class="segmented">
          ${Data.SLOT_STATUS.map((st) => `<button class="btn btn-sm ${slot.status === st ? 'btn-primary' : 'btn-ghost'}" type="button" data-action="set-slot" data-id="${slot.id}" data-status="${st}"${activeSession ? ' disabled' : ''}>${SLOT_LABEL[st]}</button>`).join('')}
        </div>${activeSession ? '<p class="hint">Check the vehicle out before changing this slot manually.</p>' : ''}`;
      }

      this.openModal(`<div class="modal-head"><div><h2>Slot ${this.esc(slot.number)}</h2><p class="muted">${this.esc(lot ? lot.name : '')} · ${this.esc(zone ? zone.name : '')} · ${this.typeLabel(slot.slotType)}</p></div>${this.statusBadge(slot.status)}</div>
        <div class="slot-detail">
          <div class="detail-row"><span class="label">Status</span><span>${this.statusBadge(slot.status)}</span></div>
          <div class="detail-row"><span class="label">Type</span><span>${this.typeLabel(slot.slotType)}</span></div>
          <div class="detail-row"><span class="label">Lot</span><span>${this.esc(lot ? lot.name : '—')}</span></div>
          <div class="detail-row"><span class="label">Zone</span><span>${this.esc(zone ? zone.name : '—')}</span></div>
        </div>
        <h4 class="section-title">Upcoming bookings</h4>
        ${bookingRows}
        <div class="modal-actions">${actions}<button class="btn btn-ghost" type="button" data-action="close-modal">Close</button></div>`);
    },

    openEditVehicle(id) {
      const v = App.vehicle(id);
      if (!v) return;
      this.openModal(`<div class="modal-head"><div><h2>Edit vehicle</h2><p class="muted">${this.esc(v.plate)}</p></div></div>
        <form data-form="vehicle-edit" data-id="${v.id}" novalidate>
          <div class="field"><label>Plate number</label><input name="plate" value="${this.esc(v.plate)}" required></div>
          <div class="field"><label>Type</label><select name="type">${Data.VEHICLE_TYPES.map((t) => `<option value="${t}"${v.type === t ? ' selected' : ''}>${this.typeLabel(t)}</option>`).join('')}</select></div>
          <div class="field"><label>Owner name</label><input name="ownerName" value="${this.esc(v.ownerName)}" required></div>
          <div class="field"><label>Phone</label><input name="phone" value="${this.esc(v.phone || '')}"></div>
          <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save changes</button></div>
        </form>`);
    },

    openEditBooking(id) {
      const b = App.booking(id);
      if (!b) return;
      if (b.status !== 'confirmed') { this.toast('Only confirmed bookings can be modified.', 'error'); return; }
      const vehicles = App.allVehicles().filter((v) => v.userId === b.userId && v.active);
      const slot = App.slot(b.slotId);
      this.openModal(`<div class="modal-head"><div><h2>Modify booking</h2><p class="muted">Slot ${this.esc(slot ? slot.number : '')}</p></div></div>
        <form data-form="booking-edit" data-id="${b.id}" novalidate>
          <div class="field"><label>Vehicle</label><select name="vehicleId">${vehicles.map((v) => `<option value="${v.id}"${v.id === b.vehicleId ? ' selected' : ''}>${this.esc(v.plate)} · ${this.typeLabel(v.type)}</option>`).join('')}</select></div>
          <div class="form-row">
            <div class="field"><label>Start</label><input type="datetime-local" name="startTime" value="${this.toLocalInput(b.startTime)}" required></div>
            <div class="field"><label>End</label><input type="datetime-local" name="endTime" value="${this.toLocalInput(b.endTime)}" required></div>
          </div>
          <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save changes</button></div>
        </form>`);
    },

    openCheckout(sessionId) {
      const session = App.session(sessionId);
      if (!session) return;
      if (session.paymentId) { this.toast('That session is already paid.', 'error'); return; }
      const preview = App.previewFee(sessionId);
      const vehicle = App.vehicle(session.vehicleId);
      const slot = App.slot(session.slotId);
      const fee = preview.fee;
      const exitNow = session.exitTime ? this.fmtFull(session.exitTime) : this.fmtFull(new Date().toISOString()) + ' (now)';
      const heading = session.exitTime ? 'Record payment' : 'Check out vehicle';
      const cta = (session.exitTime ? 'Charge ' : 'Check out & pay ') + this.money(fee.amount);

      this.openModal(`<div class="modal-head"><div><h2>${heading}</h2><p class="muted">${this.esc(vehicle ? vehicle.plate : '')} · Slot ${this.esc(slot ? slot.number : '')}</p></div>${this.statusBadge('occupied')}</div>
        <div class="fee-box">
          <div class="detail-row"><span class="label">Entry</span><span>${this.fmtFull(session.entryTime)}</span></div>
          <div class="detail-row"><span class="label">Exit</span><span>${exitNow}</span></div>
          <div class="detail-row"><span class="label">Duration</span><span>${this.minutesText(fee.minutes)}</span></div>
          <div class="detail-row"><span class="label">Grace</span><span>${fee.graceMinutes} min</span></div>
          <div class="detail-row"><span class="label">Billable hours</span><span>${fee.hours} × ${this.money(fee.rate)}</span></div>
          <div class="detail-row total"><span class="label">Amount due</span><strong>${this.money(fee.amount)}</strong></div>
        </div>
        <form data-form="checkout" data-id="${sessionId}" novalidate>
          <div class="field"><label>Payment method</label><select name="method">${Data.PAYMENT_METHODS.map((m) => `<option value="${m}">${this.esc(this.methodLabel(m))}</option>`).join('')}</select></div>
          <div class="field"><label>Gateway token <span class="muted">(optional)</span></label><input name="token" placeholder="tok_ok_demo or tok_decline_demo" autocomplete="off"></div>
          <p class="hint">Demo gateway: any token starting with <code>tok_decline</code> is rejected; everything else succeeds. Cash ignores the token.</p>
          <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">${cta}</button></div>
        </form>`);
    },

    openAddSlots(lotId) {
      const lot = App.lot(lotId);
      if (!lot) return;
      const zones = App.zones(lotId);
      if (!zones.length) { this.toast('Add a zone to this lot first.', 'error'); return; }
      this.openModal(`<div class="modal-head"><div><h2>Add slots</h2><p class="muted">${this.esc(lot.name)}</p></div></div>
        <form data-form="facility-add-slots" data-id="${lot.id}" novalidate>
          <div class="field"><label>Zone</label><select name="zoneId">${zones.map((z) => `<option value="${z.id}">${this.esc(z.name)}</option>`).join('')}</select></div>
          <div class="form-row">
            <div class="field"><label>How many</label><input name="count" type="number" min="1" max="200" value="6"></div>
            <div class="field"><label>Type</label><select name="slotType">${Data.SLOT_TYPES.map((t) => `<option value="${t}">${this.typeLabel(t)}</option>`).join('')}</select></div>
          </div>
          <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Add slots</button></div>
        </form>`);
    },

    openAddZone(lotId) {
      const lot = App.lot(lotId);
      if (!lot) return;
      this.openModal(`<div class="modal-head"><div><h2>Add zone</h2><p class="muted">${this.esc(lot.name)}</p></div></div>
        <form data-form="facility-add-zone" data-id="${lot.id}" novalidate>
          <div class="field"><label>Zone name</label><input name="name" required placeholder="Zone E"></div>
          <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Add zone</button></div>
        </form>`);
    },

    // ---------------------------------------------------------- events: click
    async onClick(e) {
      if (e.target && e.target.id === 'modal') { this.closeModal(); return; }
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const action = el.getAttribute('data-action');
      const id = el.getAttribute('data-id');
      const status = el.getAttribute('data-status');

      switch (action) {
        case 'close-modal': this.closeModal(); break;
        case 'open-profile': this.openProfile(); break;
        case 'logout':
          await App.logout();
          this.toast('Signed out.', 'info');
          this.go('/');
          break;
        case 'demo-login': {
          const res = await App.login(el.getAttribute('data-email'), 'password');
          if (res.ok) {
            this.toast('Signed in as ' + Data.fullName(res.user) + '.', 'success');
            this.go('/');
          } else {
            this.toast(res.error, 'error');
          }
          break;
        }
        case 'fill-demo': {
          const form = document.querySelector('form[data-form="login"]');
          if (form) {
            form.querySelector('[name="email"]').value = el.getAttribute('data-email');
            form.querySelector('[name="password"]').value = 'password';
            form.querySelector('button[type="submit"]').focus();
          }
          break;
        }
        case 'slot': this.openSlot(id); break;
        case 'book-now':
          this.closeModal();
          this.go('/booking?slot=' + encodeURIComponent(id));
          break;
        case 'set-slot': {
          const res = await App.setSlotStatus(id, status);
          if (res.ok) {
            this.toast('Slot set to ' + SLOT_LABEL[status] + '.', 'success');
            this.closeModal();
            this.route();
          } else {
            this.toast(res.error, 'error');
          }
          break;
        }
        case 'edit-vehicle': this.openEditVehicle(id); break;
        case 'toggle-vehicle': {
          const res = await App.setVehicleActive(id, el.getAttribute('data-active') === 'true');
          if (res.ok) {
            this.toast(res.vehicle.active ? 'Vehicle reactivated.' : 'Vehicle deactivated.', 'success');
            this.route();
          } else {
            this.toast(res.error, 'error');
          }
          break;
        }
        case 'edit-booking': this.openEditBooking(id); break;
        case 'cancel-booking': {
          if (!confirm('Cancel this booking?')) break;
          const res = await App.cancelBooking(id);
          if (res.ok) { this.toast('Booking cancelled.', 'success'); this.route(); }
          else this.toast(res.error, 'error');
          break;
        }
        case 'checkout': this.openCheckout(id); break;
        case 'charge': this.openCheckout(id); break;
        case 'add-slots': this.openAddSlots(id); break;
        case 'add-zone': this.openAddZone(id); break;
        case 'delete-lot': {
          if (!confirm('Delete this lot, its zones and slots?')) break;
          const res = await App.deleteLot(id);
          if (res.ok) { this.toast('Lot deleted.', 'success'); this.route(); }
          else this.toast(res.error, 'error');
          break;
        }
        case 'save-tariff': {
          const rate = document.querySelector('[data-rate="' + id + '"]');
          const grace = document.querySelector('[data-grace="' + id + '"]');
          const res = await App.setTariff(id, rate ? rate.value : 0, grace ? grace.value : 0);
          this.toast(res.ok ? 'Tariff updated.' : res.error, res.ok ? 'success' : 'error');
          if (res.ok) this.route();
          break;
        }
        case 'export-payments':
          this.downloadCsv('spms-payments.csv', App.paymentsCsv());
          this.toast('Payment CSV downloaded.', 'success');
          break;
        case 'export-sessions':
          this.downloadCsv('spms-sessions.csv', App.sessionsCsv());
          this.toast('Session CSV downloaded.', 'success');
          break;
        case 'print': window.print(); break;
        case 'back': history.length > 1 ? history.back() : this.go('/'); break;
        case 'reset-demo': {
          if (!confirm('Reset all demo data to the seeded state? This clears every change.')) break;
          const resetRes = await App.resetDemo();
          if (resetRes.ok) {
            this.toast('Demo data reset. Please sign in again.', 'success');
            this.go('/');
          } else {
            this.toast(resetRes.error, 'error');
          }
          break;
        }
        default: break;
      }
    },

    // ---------------------------------------------------------- events: submit
    async onSubmit(e) {
      const form = e.target.closest('form[data-form]');
      if (!form) return;
      e.preventDefault();
      const kind = form.getAttribute('data-form');
      const id = form.getAttribute('data-id');
      const fd = new FormData(form);
      const value = (name) => (fd.get(name) === null ? '' : String(fd.get(name)).trim());

      switch (kind) {
        case 'login': {
          const res = await App.login(value('email'), String(fd.get('password') || ''));
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Welcome back, ' + Data.fullName(res.user) + '.', 'success');
          const next = value('next');
          this.go(next && next.charAt(0) === '/' ? next : '/');
          break;
        }
        case 'register': {
          const res = await App.register({
            firstName: value('firstName'),
            lastName: value('lastName'),
            email: value('email'),
            phone: value('phone'),
            password: String(fd.get('password') || ''),
            role: value('role') || 'driver',
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Account created. Welcome, ' + Data.fullName(res.user) + '.', 'success');
          this.go('/');
          break;
        }
        case 'profile': {
          const patch = { firstName: value('firstName'), lastName: value('lastName'), phone: value('phone') };
          const password = String(fd.get('password') || '');
          if (password) patch.password = password;
          const res = await App.updateProfile(patch);
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Profile updated.', 'success');
          this.closeModal();
          this.route();
          break;
        }
        case 'vehicle-add': {
          const res = await App.addVehicle({
            plate: value('plate'),
            type: value('type'),
            ownerName: value('ownerName'),
            phone: value('phone'),
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Vehicle ' + res.vehicle.plate + ' registered.', 'success');
          this.route();
          break;
        }
        case 'vehicle-edit': {
          const res = await App.updateVehicle(id, {
            plate: value('plate'),
            type: value('type'),
            ownerName: value('ownerName'),
            phone: value('phone'),
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Vehicle updated.', 'success');
          this.closeModal();
          this.route();
          break;
        }
        case 'booking': {
          const res = await App.book({
            slotId: value('slotId'),
            vehicleId: value('vehicleId'),
            startTime: value('startTime'),
            endTime: value('endTime'),
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Booking confirmed.', 'success');
          this.go('/bookings');
          break;
        }
        case 'booking-edit': {
          const res = await App.modifyBooking(id, {
            vehicleId: value('vehicleId'),
            startTime: value('startTime'),
            endTime: value('endTime'),
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Booking updated.', 'success');
          this.closeModal();
          this.route();
          break;
        }
        case 'checkin': {
          const res = await App.checkIn({ plate: value('plate'), slotId: value('slotId') });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Vehicle checked in.', 'success');
          this.route();
          break;
        }
        case 'checkout': {
          const res = await App.paySession(id, value('method'), value('token'));
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Payment recorded: ' + this.money(res.payment.amount) + '.', 'success');
          this.closeModal();
          this.go('/receipt/' + res.payment.id);
          break;
        }
        case 'admin-add-user': {
          const res = await App.addUser({
            firstName: value('firstName'),
            lastName: value('lastName'),
            email: value('email'),
            phone: value('phone'),
            role: value('role'),
            password: String(fd.get('password') || ''),
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('User added.', 'success');
          this.go('/admin?tab=users');
          break;
        }
        case 'facility-add-lot': {
          const res = await App.addLot({
            name: value('name'),
            address: value('address'),
            zoneName: value('zoneName'),
            slotCount: value('slotCount'),
            slotType: value('slotType'),
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Lot created with ' + res.slots.length + ' slots.', 'success');
          this.go('/admin?tab=facility');
          break;
        }
        case 'facility-add-slots': {
          const res = await App.addSlots({
            lotId: id,
            zoneId: value('zoneId'),
            count: value('count'),
            slotType: value('slotType'),
          });
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast(res.slots.length + ' slots added.', 'success');
          this.closeModal();
          this.go('/admin?tab=facility');
          break;
        }
        case 'facility-add-zone': {
          const res = await App.addZone(id, value('name'));
          if (!res.ok) { this.toast(res.error, 'error'); return; }
          this.toast('Zone added.', 'success');
          this.closeModal();
          this.go('/admin?tab=facility');
          break;
        }
        case 'filter-sessions': {
          const query = new URLSearchParams();
          ['plate', 'status', 'dateFrom', 'dateTo'].forEach((key) => {
            const v = value(key);
            if (v) query.set(key, v);
          });
          this.go('/sessions' + (query.toString() ? '?' + query.toString() : ''));
          break;
        }
        default: break;
      }
    },

    // ---------------------------------------------------------- events: change
    async onChange(e) {
      const el = e.target;

      if (el.matches('[data-filter]')) {
        const form = el.closest('form[data-filters]');
        if (form) {
          const data = new FormData(form);
          const query = new URLSearchParams();
          data.forEach((v, k) => { if (String(v).trim()) query.set(k, String(v).trim()); });
          this.go('/availability' + (query.toString() ? '?' + query.toString() : ''));
        }
        return;
      }

      const bookingForm = el.closest('form[data-form="booking"]');
      if (bookingForm) {
        if (el.name === 'lotId') this.refreshBookingForm('lot');
        else if (el.name === 'zoneId' || el.name === 'startTime' || el.name === 'endTime') this.refreshBookingForm();
        return;
      }

      if (el.matches('[data-user-role]')) {
        const res = await App.setUserRole(el.getAttribute('data-id'), el.value);
        this.toast(res.ok ? 'Role updated.' : res.error, res.ok ? 'success' : 'error');
        if (res.ok) this.route();
        return;
      }

      if (el.matches('[data-user-active]')) {
        const res = await App.setUserActive(el.getAttribute('data-id'), el.checked);
        if (res.ok) {
          this.toast(el.checked ? 'User activated.' : 'User deactivated.', 'success');
          this.route();
        } else {
          el.checked = !el.checked;
          this.toast(res.error, 'error');
        }
      }
    },
  };

  window.View = View;
  document.addEventListener('DOMContentLoaded', function () { View.init(); });
})();
